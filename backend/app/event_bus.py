from __future__ import annotations

import asyncio
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from fnmatch import fnmatchcase
import hashlib
import inspect
import json
from pathlib import Path
from threading import RLock
import time
from typing import Any, Awaitable, Callable, Deque, Dict, List, Optional, Union
import uuid


GENESIS_EVENT_HASH = "0" * 64


class EventOutcome(str, Enum):
    DELIVERED = "DELIVERED"
    FAILED = "FAILED"
    DUPLICATE_SUPPRESSED = "DUPLICATE_SUPPRESSED"
    DEAD_LETTERED = "DEAD_LETTERED"


class EventSeverity(str, Enum):
    INFO = "INFO"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"


@dataclass(frozen=True)
class EventBusConfig:
    max_history: int = 1000
    max_retries: int = 3
    retry_backoff_ms: int = 150
    dedupe_ttl_sec: int = 300
    state_path: Optional[Path] = None


@dataclass
class EventEnvelope:
    event_id: str
    sequence: int
    event_type: str
    domain: str
    aggregate_type: str
    aggregate_id: str
    correlation_id: str
    causation_id: Optional[str]
    actor_id: str
    idempotency_key: Optional[str]
    severity: str
    occurred_at_iso: str
    payload: Dict[str, Any]
    payload_digest: str
    prev_hash: str
    event_hash: str
    outcome: str = EventOutcome.DELIVERED.value
    delivered_subscribers: List[str] = field(default_factory=list)
    failed_subscribers: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "schemaVersion": "1.0.0",
            "eventId": self.event_id,
            "sequence": self.sequence,
            "eventType": self.event_type,
            "eventDomain": self.domain,
            "aggregateType": self.aggregate_type,
            "aggregateId": self.aggregate_id,
            "correlationId": self.correlation_id,
            "causationId": self.causation_id,
            "actorId": self.actor_id,
            "idempotencyKey": self.idempotency_key,
            "severity": self.severity,
            "occurredAtIso": self.occurred_at_iso,
            "payload": self.payload,
            "payloadDigest": self.payload_digest,
            "previousEventHash": self.prev_hash,
            "eventHash": self.event_hash,
            "outcome": self.outcome,
            "deliveredSubscribers": list(self.delivered_subscribers),
            "failedSubscribers": list(self.failed_subscribers),
        }


@dataclass
class DeadLetterRecord:
    dlq_id: str
    event: EventEnvelope
    subscriber_name: str
    attempts: int
    last_error: str
    dead_lettered_at_iso: str
    replayed: bool = False
    replayed_at_iso: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "dlqId": self.dlq_id,
            "eventId": self.event.event_id,
            "eventType": self.event.event_type,
            "correlationId": self.event.correlation_id,
            "subscriberName": self.subscriber_name,
            "attempts": self.attempts,
            "lastError": self.last_error,
            "deadLetteredAtIso": self.dead_lettered_at_iso,
            "replayed": self.replayed,
            "replayedAtIso": self.replayed_at_iso,
            "event": self.event.to_dict(),
        }


EventHandler = Callable[[EventEnvelope], Union[None, Awaitable[None]]]


@dataclass
class Subscription:
    subscription_id: str
    pattern: str
    name: str
    handler: EventHandler
    max_retries: Optional[int] = None


def _canonical_json(data: Any) -> str:
    return json.dumps(data, sort_keys=True, separators=(",", ":"), default=str)


def _sha256_hex(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class InternalEventBus:
    """
    Application Control Plane Internal Event Bus.

    Provides:
    - Pattern-based async/sync subscriber dispatch (`exact`, `SAGA.*`, `*`)
    - SHA-256 tamper-evident hash chaining across consecutive envelopes
    - TTL-bounded idempotency deduplication (`idempotency_key`)
    - Bounded exponential backoff retries + Dead-Letter Queue (DLQ) isolation
    - Safe DLQ replay and hash-chain integrity verification
    """

    def __init__(self, config: Optional[EventBusConfig] = None) -> None:
        self._config = config or EventBusConfig()
        self._lock = RLock()
        self._sequence: int = 0
        self._last_hash: str = GENESIS_EVENT_HASH
        self._history: Deque[EventEnvelope] = deque(maxlen=max(50, self._config.max_history))
        self._dlq: Deque[DeadLetterRecord] = deque(maxlen=max(50, self._config.max_history))
        self._subscriptions: List[Subscription] = []
        self._dedupe_cache: Dict[str, tuple[float, EventEnvelope]] = {}
        self._metrics: Dict[str, int] = {
            "publishedTotal": 0,
            "deliveredTotal": 0,
            "duplicateSuppressedTotal": 0,
            "handlerRetriesTotal": 0,
            "deadLetteredTotal": 0,
            "replayedTotal": 0,
        }

    @property
    def config(self) -> EventBusConfig:
        return self._config

    def reset(self) -> None:
        with self._lock:
            self._sequence = 0
            self._last_hash = GENESIS_EVENT_HASH
            self._history.clear()
            self._dlq.clear()
            self._subscriptions.clear()
            self._dedupe_cache.clear()
            for key in self._metrics:
                self._metrics[key] = 0

    def subscribe(
        self,
        pattern: str,
        handler: EventHandler,
        *,
        name: Optional[str] = None,
        max_retries: Optional[int] = None,
    ) -> str:
        sub_id = f"sub-{uuid.uuid4().hex[:10]}"
        sub_name = name or getattr(handler, "__name__", sub_id)
        with self._lock:
            self._subscriptions.append(
                Subscription(
                    subscription_id=sub_id,
                    pattern=pattern.strip(),
                    name=sub_name,
                    handler=handler,
                    max_retries=max_retries,
                )
            )
        return sub_id

    def unsubscribe(self, subscription_id: str) -> bool:
        with self._lock:
            before = len(self._subscriptions)
            self._subscriptions = [s for s in self._subscriptions if s.subscription_id != subscription_id]
            return len(self._subscriptions) < before

    def _prune_dedupe_locked(self, now_mono: float) -> None:
        expired = [k for k, (exp, _) in self._dedupe_cache.items() if exp <= now_mono]
        for k in expired:
            del self._dedupe_cache[k]

    def _matching_subscriptions(self, event_type: str) -> List[Subscription]:
        with self._lock:
            return [
                sub
                for sub in self._subscriptions
                if sub.pattern == "*" or fnmatchcase(event_type, sub.pattern)
            ]

    async def _invoke_handler_with_retry(
        self,
        sub: Subscription,
        envelope: EventEnvelope,
    ) -> tuple[bool, int, Optional[str]]:
        retries = sub.max_retries if sub.max_retries is not None else max(0, self._config.max_retries)
        attempts = 0
        last_error: Optional[str] = None

        for attempt in range(retries + 1):
            attempts = attempt + 1
            try:
                res = sub.handler(envelope)
                if inspect.isawaitable(res):
                    await res
                return True, attempts, None
            except Exception as exc:
                last_error = f"{type(exc).__name__}: {exc}"
                if attempt < retries:
                    with self._lock:
                        self._metrics["handlerRetriesTotal"] += 1
                    backoff_sec = (self._config.retry_backoff_ms / 1000.0) * (2 ** attempt)
                    if backoff_sec > 0:
                        await asyncio.sleep(min(backoff_sec, 1.5))

        return False, attempts, last_error or "Unknown subscriber error"

    async def publish(
        self,
        *,
        event_type: str,
        domain: str = "CONTROL_PLANE",
        aggregate_type: str = "SYSTEM",
        aggregate_id: str = "atlas-control-plane",
        payload: Optional[Dict[str, Any]] = None,
        correlation_id: Optional[str] = None,
        causation_id: Optional[str] = None,
        actor_id: str = "SYSTEM",
        idempotency_key: Optional[str] = None,
        severity: str = EventSeverity.INFO.value,
    ) -> EventEnvelope:
        now_mono = time.monotonic()
        now_iso = datetime.now(timezone.utc).isoformat()
        clean_payload = dict(payload or {})
        norm_idem = idempotency_key.strip() if idempotency_key and idempotency_key.strip() else None

        with self._lock:
            self._prune_dedupe_locked(now_mono)
            if norm_idem and norm_idem in self._dedupe_cache:
                _, original = self._dedupe_cache[norm_idem]
                self._metrics["duplicateSuppressedTotal"] += 1
                return original

            self._sequence += 1
            seq = self._sequence
            event_id = f"EVT-{seq:06d}-{uuid.uuid4().hex[:8].upper()}"
            corr_id = correlation_id.strip() if correlation_id and correlation_id.strip() else f"CORR-{uuid.uuid4().hex[:10].upper()}"
            payload_digest = _sha256_hex(_canonical_json(clean_payload))
            prev_hash = self._last_hash
            chain_material = _canonical_json(
                {
                    "eventId": event_id,
                    "sequence": seq,
                    "eventType": event_type,
                    "domain": domain,
                    "aggregateType": aggregate_type,
                    "aggregateId": aggregate_id,
                    "correlationId": corr_id,
                    "occurredAtIso": now_iso,
                    "payloadDigest": payload_digest,
                    "prevHash": prev_hash,
                }
            )
            event_hash = _sha256_hex(chain_material)
            self._last_hash = event_hash

            envelope = EventEnvelope(
                event_id=event_id,
                sequence=seq,
                event_type=event_type,
                domain=domain,
                aggregate_type=aggregate_type,
                aggregate_id=aggregate_id,
                correlation_id=corr_id,
                causation_id=causation_id,
                actor_id=actor_id,
                idempotency_key=norm_idem,
                severity=severity,
                occurred_at_iso=now_iso,
                payload=clean_payload,
                payload_digest=payload_digest,
                prev_hash=prev_hash,
                event_hash=event_hash,
            )
            self._history.appendleft(envelope)
            self._metrics["publishedTotal"] += 1
            if norm_idem:
                self._dedupe_cache[norm_idem] = (
                    now_mono + max(1, self._config.dedupe_ttl_sec),
                    envelope,
                )

        subs = self._matching_subscriptions(event_type)
        for sub in subs:
            ok, attempts, err_msg = await self._invoke_handler_with_retry(sub, envelope)
            if ok:
                envelope.delivered_subscribers.append(sub.name)
            else:
                envelope.failed_subscribers.append(sub.name)
                dlq_rec = DeadLetterRecord(
                    dlq_id=f"DLQ-{uuid.uuid4().hex[:10].upper()}",
                    event=envelope,
                    subscriber_name=sub.name,
                    attempts=attempts,
                    last_error=err_msg or "Subscriber failure",
                    dead_lettered_at_iso=datetime.now(timezone.utc).isoformat(),
                )
                with self._lock:
                    self._dlq.appendleft(dlq_rec)
                    self._metrics["deadLetteredTotal"] += 1

        if envelope.failed_subscribers:
            envelope.outcome = (
                EventOutcome.DEAD_LETTERED.value
                if not envelope.delivered_subscribers
                else EventOutcome.FAILED.value
            )
        else:
            envelope.outcome = EventOutcome.DELIVERED.value
            with self._lock:
                self._metrics["deliveredTotal"] += 1

        self.persist_snapshot()
        return envelope

    async def replay_dead_letter(self, dlq_id: str) -> Dict[str, Any]:
        with self._lock:
            target = next((rec for rec in self._dlq if rec.dlq_id == dlq_id), None)
            if not target:
                raise KeyError(f"Dead-letter record '{dlq_id}' not found.")
            subs = [s for s in self._subscriptions if s.name == target.subscriber_name]

        if not subs:
            return {
                "replayed": False,
                "dlqId": dlq_id,
                "reason": f"No active subscriber named '{target.subscriber_name}'.",
            }

        ok, attempts, err_msg = await self._invoke_handler_with_retry(subs[0], target.event)
        if ok:
            target.replayed = True
            target.replayed_at_iso = datetime.now(timezone.utc).isoformat()
            if target.subscriber_name in target.event.failed_subscribers:
                target.event.failed_subscribers.remove(target.subscriber_name)
            if target.subscriber_name not in target.event.delivered_subscribers:
                target.event.delivered_subscribers.append(target.subscriber_name)
            if not target.event.failed_subscribers:
                target.event.outcome = EventOutcome.DELIVERED.value
            with self._lock:
                self._metrics["replayedTotal"] += 1
            self.persist_snapshot()
            return {"replayed": True, "dlqId": dlq_id, "attempts": attempts}

        return {
            "replayed": False,
            "dlqId": dlq_id,
            "attempts": attempts,
            "reason": err_msg,
        }

    def list_events(
        self,
        *,
        limit: int = 50,
        event_type: Optional[str] = None,
        correlation_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._history)
        if event_type:
            items = [e for e in items if e.event_type == event_type or fnmatchcase(e.event_type, event_type)]
        if correlation_id:
            items = [e for e in items if e.correlation_id == correlation_id]
        return [e.to_dict() for e in items[: max(1, limit)]]

    def list_dead_letters(self, *, limit: int = 50, unresolved_only: bool = False) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._dlq)
        if unresolved_only:
            items = [r for r in items if not r.replayed]
        return [r.to_dict() for r in items[: max(1, limit)]]

    def verify_hash_chain(self) -> Dict[str, Any]:
        with self._lock:
            chronological = list(reversed(self._history))

        if not chronological:
            return {"valid": True, "checkedCount": 0, "brokenEventId": None}

        expected_prev = chronological[0].prev_hash
        for env in chronological:
            if env.prev_hash != expected_prev:
                return {"valid": False, "checkedCount": len(chronological), "brokenEventId": env.event_id}
            recomputed = _sha256_hex(
                _canonical_json(
                    {
                        "eventId": env.event_id,
                        "sequence": env.sequence,
                        "eventType": env.event_type,
                        "domain": env.domain,
                        "aggregateType": env.aggregate_type,
                        "aggregateId": env.aggregate_id,
                        "correlationId": env.correlation_id,
                        "occurredAtIso": env.occurred_at_iso,
                        "payloadDigest": env.payload_digest,
                        "prevHash": env.prev_hash,
                    }
                )
            )
            if recomputed != env.event_hash:
                return {"valid": False, "checkedCount": len(chronological), "brokenEventId": env.event_id}
            expected_prev = env.event_hash

        return {"valid": True, "checkedCount": len(chronological), "brokenEventId": None}

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            subs = [{"subscriptionId": s.subscription_id, "pattern": s.pattern, "name": s.name} for s in self._subscriptions]
            metrics = dict(self._metrics)
            history_len = len(self._history)
            dlq_unresolved = sum(1 for r in self._dlq if not r.replayed)
        chain = self.verify_hash_chain()
        return {
            "active": True,
            "sequence": self._sequence,
            "retainedEventsCount": history_len,
            "unresolvedDeadLettersCount": dlq_unresolved,
            "subscribersCount": len(subs),
            "subscribers": subs,
            "hashChainValid": chain["valid"],
            "metrics": metrics,
            "config": {
                "maxHistory": self._config.max_history,
                "maxRetries": self._config.max_retries,
                "retryBackoffMs": self._config.retry_backoff_ms,
                "dedupeTtlSec": self._config.dedupe_ttl_sec,
            },
        }

    def persist_snapshot(self) -> None:
        if not self._config.state_path:
            return
        try:
            with self._lock:
                snapshot = {
                    "savedAtIso": datetime.now(timezone.utc).isoformat(),
                    "sequence": self._sequence,
                    "lastHash": self._last_hash,
                    "metrics": dict(self._metrics),
                    "recentEvents": [e.to_dict() for e in list(self._history)[:100]],
                    "deadLetters": [r.to_dict() for r in list(self._dlq)[:100]],
                }
            self._config.state_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self._config.state_path.with_suffix(".events.tmp")
            tmp.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
            tmp.replace(self._config.state_path.with_name("event_bus_snapshot.json"))
        except Exception:
            pass


_BUS_LOCK = RLock()
_EVENT_BUS_SINGLETON: Optional[InternalEventBus] = None


def get_event_bus() -> InternalEventBus:
    global _EVENT_BUS_SINGLETON
    with _BUS_LOCK:
        if _EVENT_BUS_SINGLETON is None:
            cfg = EventBusConfig()
            try:
                from .config import get_settings

                s = get_settings()
                cfg = EventBusConfig(
                    max_history=s.event_bus_max_history,
                    max_retries=s.event_bus_max_retries,
                    retry_backoff_ms=s.event_bus_retry_backoff_ms,
                    dedupe_ttl_sec=s.event_bus_dedupe_ttl_sec,
                    state_path=s.resolved_control_plane_state_path(),
                )
            except Exception:
                pass
            _EVENT_BUS_SINGLETON = InternalEventBus(cfg)
        return _EVENT_BUS_SINGLETON
