from __future__ import annotations

import asyncio
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
import inspect
import json
from pathlib import Path
from threading import RLock
import time
from typing import Any, Awaitable, Callable, Deque, Dict, List, Optional, Union
import uuid

from .event_bus import EventSeverity, InternalEventBus, get_event_bus


class SagaStatus(str, Enum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    COMPENSATING = "COMPENSATING"
    COMPENSATED = "COMPENSATED"
    COMPENSATION_FAILED = "COMPENSATION_FAILED"
    TIMED_OUT = "TIMED_OUT"


class SagaStepStatus(str, Enum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    COMPENSATING = "COMPENSATING"
    COMPENSATED = "COMPENSATED"
    COMPENSATION_FAILED = "COMPENSATION_FAILED"
    SKIPPED = "SKIPPED"


@dataclass(frozen=True)
class SagaOrchestratorConfig:
    default_timeout_sec: float = 15.0
    max_history: int = 500
    compensate_on_timeout: bool = True
    state_path: Optional[Path] = None


StepCallable = Callable[[Dict[str, Any]], Union[Dict[str, Any], None, Awaitable[Union[Dict[str, Any], None]]]]


@dataclass(frozen=True)
class SagaStepSpec:
    name: str
    description: str
    action: StepCallable
    compensate: Optional[StepCallable] = None
    timeout_sec: float = 5.0
    max_retries: int = 0
    idempotent: bool = True


@dataclass(frozen=True)
class SagaWorkflowDefinition:
    workflow_name: str
    description: str
    steps: List[SagaStepSpec]

    def to_public_dict(self) -> Dict[str, Any]:
        return {
            "workflowName": self.workflow_name,
            "description": self.description,
            "stepCount": len(self.steps),
            "steps": [
                {
                    "name": step.name,
                    "description": step.description,
                    "hasCompensation": step.compensate is not None,
                    "timeoutSec": step.timeout_sec,
                    "maxRetries": step.max_retries,
                    "idempotent": step.idempotent,
                }
                for step in self.steps
            ],
        }


@dataclass
class SagaStepExecution:
    name: str
    status: str = SagaStepStatus.PENDING.value
    attempts: int = 0
    started_at_iso: Optional[str] = None
    finished_at_iso: Optional[str] = None
    duration_ms: float = 0.0
    output: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
    compensation_status: Optional[str] = None
    compensation_error: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "status": self.status,
            "attempts": self.attempts,
            "startedAtIso": self.started_at_iso,
            "finishedAtIso": self.finished_at_iso,
            "durationMs": round(self.duration_ms, 2),
            "output": self.output,
            "error": self.error,
            "compensationStatus": self.compensation_status,
            "compensationError": self.compensation_error,
        }


@dataclass
class SagaExecutionRecord:
    saga_id: str
    workflow_name: str
    correlation_id: str
    idempotency_key: Optional[str]
    actor_id: str
    status: str
    created_at_iso: str
    started_at_iso: Optional[str] = None
    completed_at_iso: Optional[str] = None
    failure_reason: Optional[str] = None
    failed_step: Optional[str] = None
    compensation_errors: List[str] = field(default_factory=list)
    context: Dict[str, Any] = field(default_factory=dict)
    steps: List[SagaStepExecution] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "sagaId": self.saga_id,
            "workflowName": self.workflow_name,
            "correlationId": self.correlation_id,
            "idempotencyKey": self.idempotency_key,
            "actorId": self.actor_id,
            "status": self.status,
            "createdAtIso": self.created_at_iso,
            "startedAtIso": self.started_at_iso,
            "completedAtIso": self.completed_at_iso,
            "failureReason": self.failure_reason,
            "failedStep": self.failed_step,
            "compensationErrors": list(self.compensation_errors),
            "context": dict(self.context),
            "steps": [s.to_dict() for s in self.steps],
        }


async def _call_step(fn: StepCallable, ctx: Dict[str, Any], timeout_sec: float) -> Optional[Dict[str, Any]]:
    async def _invoke() -> Optional[Dict[str, Any]]:
        result = fn(ctx)
        if inspect.isawaitable(result):
            return await result
        return result

    return await asyncio.wait_for(_invoke(), timeout=max(0.05, timeout_sec))


class SagaOrchestrator:
    """
    Control Plane Saga Workflow Orchestrator.

    Executes multi-step workflows with:
    - Idempotent workflow deduplication (`idempotency_key`)
    - Bounded per-step retries and asyncio timeouts
    - Reverse-order compensating transactions upon failure or timeout
    - Isolated compensation error collection (`COMPENSATION_FAILED` vs `COMPENSATED`)
    - Structured lifecycle event emission on `InternalEventBus`
    """

    def __init__(
        self,
        *,
        event_bus: Optional[InternalEventBus] = None,
        config: Optional[SagaOrchestratorConfig] = None,
    ) -> None:
        self._bus = event_bus or get_event_bus()
        self._config = config or SagaOrchestratorConfig()
        self._lock = RLock()
        self._workflows: Dict[str, SagaWorkflowDefinition] = {}
        self._sagas_by_id: Dict[str, SagaExecutionRecord] = {}
        self._saga_order: Deque[str] = deque(maxlen=max(50, self._config.max_history))
        self._idempotency_index: Dict[str, str] = {}
        self._metrics: Dict[str, int] = {
            "startedTotal": 0,
            "completedTotal": 0,
            "compensatedTotal": 0,
            "compensationFailedTotal": 0,
            "timedOutTotal": 0,
            "idempotentHitsTotal": 0,
        }
        self._register_builtin_workflows()

    def reset(self, *, keep_builtin: bool = True) -> None:
        with self._lock:
            self._sagas_by_id.clear()
            self._saga_order.clear()
            self._idempotency_index.clear()
            for key in self._metrics:
                self._metrics[key] = 0
            if not keep_builtin:
                self._workflows.clear()
            else:
                self._workflows.clear()
                self._register_builtin_workflows()

    def register_workflow(self, definition: SagaWorkflowDefinition) -> None:
        with self._lock:
            self._workflows[definition.workflow_name] = definition

    def list_workflows(self) -> List[Dict[str, Any]]:
        with self._lock:
            return [w.to_public_dict() for w in self._workflows.values()]

    def _register_builtin_workflows(self) -> None:
        async def _maybe_inject_fault(step_name: str, ctx: Dict[str, Any]) -> None:
            if ctx.get("simulateFailureAtStep") == step_name:
                raise RuntimeError(f"Simulated fault injected at step '{step_name}'")

        # 1. Institutional Order Execution Pipeline Saga
        async def reserve_risk_budget(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("RESERVE_RISK_BUDGET", ctx)
            res_id = f"RSV-{uuid.uuid4().hex[:8].upper()}"
            ctx["riskReservationId"] = res_id
            ctx["riskBudgetReserved"] = True
            return {"riskReservationId": res_id, "symbol": ctx.get("symbol", "BTC/USDT")}

        async def release_risk_budget(ctx: Dict[str, Any]) -> Dict[str, Any]:
            ctx["riskBudgetReserved"] = False
            ctx["riskReservationReleased"] = True
            return {"releasedReservationId": ctx.get("riskReservationId")}

        async def issue_risk_auth(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("ISSUE_RISK_AUTH", ctx)
            auth_id = f"AUTH-{uuid.uuid4().hex[:8].upper()}"
            ctx["riskAuthId"] = auth_id
            return {"riskAuthId": auth_id, "gateStatus": "APPROVED"}

        async def revoke_risk_auth(ctx: Dict[str, Any]) -> Dict[str, Any]:
            ctx["riskAuthRevoked"] = True
            return {"revokedAuthId": ctx.get("riskAuthId")}

        async def submit_shadow_oms(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("SUBMIT_SHADOW_OMS", ctx)
            order_id = f"ORD-{uuid.uuid4().hex[:8].upper()}"
            ctx["orderId"] = order_id
            return {"orderId": order_id, "omsState": "FILLED"}

        async def cancel_shadow_oms(ctx: Dict[str, Any]) -> Dict[str, Any]:
            ctx["orderCanceled"] = True
            return {"canceledOrderId": ctx.get("orderId")}

        async def record_ledger_entry(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("RECORD_LEDGER_ENTRY", ctx)
            entry_id = f"LDG-{uuid.uuid4().hex[:8].upper()}"
            ctx["ledgerEntryId"] = entry_id
            return {"ledgerEntryId": entry_id}

        async def void_ledger_entry(ctx: Dict[str, Any]) -> Dict[str, Any]:
            ctx["ledgerEntryVoided"] = True
            return {"voidedLedgerEntryId": ctx.get("ledgerEntryId")}

        async def emit_telemetry_receipt(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("EMIT_TELEMETRY_RECEIPT", ctx)
            return {"receiptEmitted": True, "orderId": ctx.get("orderId")}

        self.register_workflow(
            SagaWorkflowDefinition(
                workflow_name="order_execution_pipeline",
                description="5-step Risk-authorized paper/shadow order lifecycle with automatic rollback compensations.",
                steps=[
                    SagaStepSpec("RESERVE_RISK_BUDGET", "Reserve pre-trade VaR & notional budget", reserve_risk_budget, release_risk_budget),
                    SagaStepSpec("ISSUE_RISK_AUTH", "Mint single-use cryptographic risk grant", issue_risk_auth, revoke_risk_auth),
                    SagaStepSpec("SUBMIT_SHADOW_OMS", "Submit order through Shadow OMS state machine", submit_shadow_oms, cancel_shadow_oms),
                    SagaStepSpec("RECORD_LEDGER_ENTRY", "Commit double-entry ledger fill & fee posting", record_ledger_entry, void_ledger_entry),
                    SagaStepSpec("EMIT_TELEMETRY_RECEIPT", "Publish completion projection receipt", emit_telemetry_receipt, None),
                ],
            )
        )

        # 2. Kill-Switch Cascade Saga
        async def lock_execution_gates(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("LOCK_EXECUTION_GATES", ctx)
            ctx["executionGatesLocked"] = True
            return {"executionGatesLocked": True}

        async def unlock_execution_gates(ctx: Dict[str, Any]) -> Dict[str, Any]:
            ctx["executionGatesLocked"] = False
            return {"executionGatesLocked": False}

        async def cancel_open_orders(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("CANCEL_OPEN_ORDERS", ctx)
            ctx["openOrdersCanceled"] = True
            return {"canceledCount": int(ctx.get("openOrderCount", 0))}

        async def broadcast_incident(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("BROADCAST_INCIDENT_EVENT", ctx)
            return {"incidentBroadcasted": True, "reason": ctx.get("reason", "Risk Guardian Kill Switch")}

        self.register_workflow(
            SagaWorkflowDefinition(
                workflow_name="kill_switch_cascade",
                description="Emergency trading halt workflow locking execution gates and broadcasting control-plane incidents.",
                steps=[
                    SagaStepSpec("LOCK_EXECUTION_GATES", "Lock execution & strategy dispatch gates", lock_execution_gates, unlock_execution_gates),
                    SagaStepSpec("CANCEL_OPEN_ORDERS", "Cancel resting venue & shadow orders", cancel_open_orders, None),
                    SagaStepSpec("BROADCAST_INCIDENT_EVENT", "Broadcast critical incident telemetry", broadcast_incident, None),
                ],
            )
        )

        # 3. Strategy Paper Promotion Saga
        async def verify_oos_validation(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("VERIFY_OOS_VALIDATION", ctx)
            dsr = float(ctx.get("deflatedSharpe", 1.25))
            if dsr < 0.8:
                raise ValueError(f"Deflated Sharpe {dsr:.2f} below minimum gate 0.80")
            ctx["oosVerified"] = True
            return {"deflatedSharpe": dsr, "oosVerified": True}

        async def enforce_sod_approval(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("ENFORCE_SOD_APPROVAL", ctx)
            proposer = str(ctx.get("proposedBy", "researcher"))
            approver = str(ctx.get("approvedBy", "risk_officer"))
            if proposer == approver and not ctx.get("allowOwnerOverride", False):
                raise PermissionError("SEPARATION_OF_DUTIES_VIOLATION: proposer cannot self-approve")
            ctx["sodVerified"] = True
            return {"proposedBy": proposer, "approvedBy": approver}

        async def promote_to_paper(ctx: Dict[str, Any]) -> Dict[str, Any]:
            await _maybe_inject_fault("PROMOTE_TO_PAPER_STAGE", ctx)
            ctx["promotedStage"] = "PAPER"
            return {"strategyId": ctx.get("strategyId", "STRAT-001"), "stage": "PAPER"}

        async def revert_paper_promotion(ctx: Dict[str, Any]) -> Dict[str, Any]:
            ctx["promotedStage"] = "SHADOW"
            return {"revertedTo": "SHADOW"}

        self.register_workflow(
            SagaWorkflowDefinition(
                workflow_name="strategy_promotion_paper",
                description="Audited Shadow -> Paper promotion enforcing OOS statistical gate and maker-checker SoD.",
                steps=[
                    SagaStepSpec("VERIFY_OOS_VALIDATION", "Verify OOS DSR & calibration metrics", verify_oos_validation, None),
                    SagaStepSpec("ENFORCE_SOD_APPROVAL", "Verify independent approver separation of duties", enforce_sod_approval, None),
                    SagaStepSpec("PROMOTE_TO_PAPER_STAGE", "Promote strategy allocation to PAPER stage", promote_to_paper, revert_paper_promotion),
                ],
            )
        )

    async def execute(
        self,
        workflow_name: str,
        *,
        context: Optional[Dict[str, Any]] = None,
        actor_id: str = "SYSTEM",
        correlation_id: Optional[str] = None,
        idempotency_key: Optional[str] = None,
        timeout_sec: Optional[float] = None,
    ) -> SagaExecutionRecord:
        norm_idem = idempotency_key.strip() if idempotency_key and idempotency_key.strip() else None

        with self._lock:
            definition = self._workflows.get(workflow_name)
            if not definition:
                raise KeyError(f"Unknown Saga workflow '{workflow_name}'")
            if norm_idem and norm_idem in self._idempotency_index:
                existing_id = self._idempotency_index[norm_idem]
                existing = self._sagas_by_id.get(existing_id)
                if existing:
                    self._metrics["idempotentHitsTotal"] += 1
                    return existing

            saga_id = f"SAGA-{uuid.uuid4().hex[:10].upper()}"
            corr_id = correlation_id.strip() if correlation_id and correlation_id.strip() else f"CORR-{uuid.uuid4().hex[:10].upper()}"
            now_iso = datetime.now(timezone.utc).isoformat()
            record = SagaExecutionRecord(
                saga_id=saga_id,
                workflow_name=workflow_name,
                correlation_id=corr_id,
                idempotency_key=norm_idem,
                actor_id=actor_id,
                status=SagaStatus.RUNNING.value,
                created_at_iso=now_iso,
                started_at_iso=now_iso,
                context=dict(context or {}),
                steps=[SagaStepExecution(name=s.name) for s in definition.steps],
            )
            self._sagas_by_id[saga_id] = record
            self._saga_order.appendleft(saga_id)
            if norm_idem:
                self._idempotency_index[norm_idem] = saga_id
            self._metrics["startedTotal"] += 1

        await self._bus.publish(
            event_type="SAGA.STARTED",
            domain="CONTROL_PLANE",
            aggregate_type="SAGA",
            aggregate_id=record.saga_id,
            correlation_id=record.correlation_id,
            actor_id=actor_id,
            payload={"workflowName": workflow_name, "stepCount": len(definition.steps)},
        )

        deadline = time.monotonic() + (timeout_sec or self._config.default_timeout_sec)
        completed_indices: List[int] = []
        failed_reason: Optional[str] = None
        failed_step_name: Optional[str] = None
        timed_out = False

        for idx, step_spec in enumerate(definition.steps):
            step_exec = record.steps[idx]
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                timed_out = True
                failed_step_name = step_spec.name
                failed_reason = f"Saga overall deadline exceeded before step '{step_spec.name}'"
                step_exec.status = SagaStepStatus.FAILED.value
                step_exec.error = failed_reason
                break

            step_exec.status = SagaStepStatus.RUNNING.value
            step_exec.started_at_iso = datetime.now(timezone.utc).isoformat()
            step_t0 = time.monotonic()

            step_ok = False
            step_err: Optional[str] = None
            for attempt in range(max(0, step_spec.max_retries) + 1):
                step_exec.attempts = attempt + 1
                try:
                    effective_timeout = min(step_spec.timeout_sec, max(0.05, deadline - time.monotonic()))
                    out = await _call_step(step_spec.action, record.context, effective_timeout)
                    step_exec.output = out
                    step_ok = True
                    break
                except asyncio.TimeoutError:
                    step_err = f"Step '{step_spec.name}' timed out after {step_spec.timeout_sec}s"
                    timed_out = True
                    break
                except Exception as exc:
                    step_err = f"{type(exc).__name__}: {exc}"

            step_exec.duration_ms = (time.monotonic() - step_t0) * 1000.0
            step_exec.finished_at_iso = datetime.now(timezone.utc).isoformat()

            if step_ok:
                step_exec.status = SagaStepStatus.COMPLETED.value
                completed_indices.append(idx)
                await self._bus.publish(
                    event_type="SAGA.STEP_COMPLETED",
                    domain="CONTROL_PLANE",
                    aggregate_type="SAGA",
                    aggregate_id=record.saga_id,
                    correlation_id=record.correlation_id,
                    actor_id=actor_id,
                    payload={"workflowName": workflow_name, "stepName": step_spec.name, "output": step_exec.output},
                )
            else:
                step_exec.status = SagaStepStatus.FAILED.value
                step_exec.error = step_err
                failed_step_name = step_spec.name
                failed_reason = step_err or f"Step '{step_spec.name}' failed"
                await self._bus.publish(
                    event_type="SAGA.STEP_FAILED",
                    domain="CONTROL_PLANE",
                    aggregate_type="SAGA",
                    aggregate_id=record.saga_id,
                    correlation_id=record.correlation_id,
                    actor_id=actor_id,
                    severity=EventSeverity.CRITICAL.value,
                    payload={"workflowName": workflow_name, "stepName": step_spec.name, "error": failed_reason},
                )
                break

        if failed_reason is None:
            record.status = SagaStatus.COMPLETED.value
            record.completed_at_iso = datetime.now(timezone.utc).isoformat()
            with self._lock:
                self._metrics["completedTotal"] += 1
            await self._bus.publish(
                event_type="SAGA.COMPLETED",
                domain="CONTROL_PLANE",
                aggregate_type="SAGA",
                aggregate_id=record.saga_id,
                correlation_id=record.correlation_id,
                actor_id=actor_id,
                payload={"workflowName": workflow_name, "context": record.context},
            )
            self._persist_snapshot()
            return record

        # Mark untouched downstream steps as SKIPPED
        for rem_idx in range(len(definition.steps)):
            if record.steps[rem_idx].status == SagaStepStatus.PENDING.value:
                record.steps[rem_idx].status = SagaStepStatus.SKIPPED.value

        record.failure_reason = failed_reason
        record.failed_step = failed_step_name

        if timed_out and not self._config.compensate_on_timeout:
            record.status = SagaStatus.TIMED_OUT.value
            record.completed_at_iso = datetime.now(timezone.utc).isoformat()
            with self._lock:
                self._metrics["timedOutTotal"] += 1
            self._persist_snapshot()
            return record

        if timed_out:
            with self._lock:
                self._metrics["timedOutTotal"] += 1

        # Execute compensating handlers in strict reverse order
        record.status = SagaStatus.COMPENSATING.value
        await self._bus.publish(
            event_type="SAGA.COMPENSATION_STARTED",
            domain="CONTROL_PLANE",
            aggregate_type="SAGA",
            aggregate_id=record.saga_id,
            correlation_id=record.correlation_id,
            actor_id=actor_id,
            severity=EventSeverity.WARNING.value,
            payload={"workflowName": workflow_name, "failedStep": failed_step_name, "reason": failed_reason},
        )

        comp_failed = False
        for rev_idx in reversed(completed_indices):
            step_spec = definition.steps[rev_idx]
            step_exec = record.steps[rev_idx]
            if step_spec.compensate is None:
                step_exec.compensation_status = SagaStepStatus.SKIPPED.value
                continue

            step_exec.compensation_status = SagaStepStatus.COMPENSATING.value
            try:
                await _call_step(step_spec.compensate, record.context, step_spec.timeout_sec)
                step_exec.compensation_status = SagaStepStatus.COMPENSATED.value
                step_exec.status = SagaStepStatus.COMPENSATED.value
                await self._bus.publish(
                    event_type="SAGA.STEP_COMPENSATED",
                    domain="CONTROL_PLANE",
                    aggregate_type="SAGA",
                    aggregate_id=record.saga_id,
                    correlation_id=record.correlation_id,
                    actor_id=actor_id,
                    payload={"workflowName": workflow_name, "stepName": step_spec.name},
                )
            except Exception as exc:
                comp_failed = True
                err_txt = f"{step_spec.name}: {type(exc).__name__}: {exc}"
                step_exec.compensation_status = SagaStepStatus.COMPENSATION_FAILED.value
                step_exec.compensation_error = err_txt
                step_exec.status = SagaStepStatus.COMPENSATION_FAILED.value
                record.compensation_errors.append(err_txt)

        record.completed_at_iso = datetime.now(timezone.utc).isoformat()
        if comp_failed:
            record.status = SagaStatus.COMPENSATION_FAILED.value
            with self._lock:
                self._metrics["compensationFailedTotal"] += 1
            await self._bus.publish(
                event_type="SAGA.COMPENSATION_FAILED",
                domain="CONTROL_PLANE",
                aggregate_type="SAGA",
                aggregate_id=record.saga_id,
                correlation_id=record.correlation_id,
                actor_id=actor_id,
                severity=EventSeverity.CRITICAL.value,
                payload={"workflowName": workflow_name, "errors": record.compensation_errors},
            )
        else:
            record.status = SagaStatus.COMPENSATED.value
            with self._lock:
                self._metrics["compensatedTotal"] += 1
            await self._bus.publish(
                event_type="SAGA.COMPENSATED",
                domain="CONTROL_PLANE",
                aggregate_type="SAGA",
                aggregate_id=record.saga_id,
                correlation_id=record.correlation_id,
                actor_id=actor_id,
                severity=EventSeverity.WARNING.value,
                payload={"workflowName": workflow_name, "failedStep": failed_step_name},
            )

        self._persist_snapshot()
        return record

    def get_saga(self, saga_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            rec = self._sagas_by_id.get(saga_id)
            return rec.to_dict() if rec else None

    def list_sagas(self, *, limit: int = 50, status: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._lock:
            records = [self._sagas_by_id[sid] for sid in self._saga_order if sid in self._sagas_by_id]
        if status:
            norm = status.strip().upper()
            records = [r for r in records if r.status == norm]
        return [r.to_dict() for r in records[: max(1, limit)]]

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "active": True,
                "registeredWorkflows": [w.workflow_name for w in self._workflows.values()],
                "retainedSagasCount": len(self._sagas_by_id),
                "metrics": dict(self._metrics),
                "config": {
                    "defaultTimeoutSec": self._config.default_timeout_sec,
                    "maxHistory": self._config.max_history,
                    "compensateOnTimeout": self._config.compensate_on_timeout,
                },
            }

    def _persist_snapshot(self) -> None:
        if not self._config.state_path:
            return
        try:
            with self._lock:
                snapshot = {
                    "savedAtIso": datetime.now(timezone.utc).isoformat(),
                    "metrics": dict(self._metrics),
                    "recentSagas": [
                        self._sagas_by_id[sid].to_dict()
                        for sid in list(self._saga_order)[:50]
                        if sid in self._sagas_by_id
                    ],
                }
            self._config.state_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self._config.state_path.with_suffix(".sagas.tmp")
            tmp.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
            tmp.replace(self._config.state_path.with_name("saga_orchestrator_snapshot.json"))
        except Exception:
            pass


_ORCH_LOCK = RLock()
_ORCHESTRATOR_SINGLETON: Optional[SagaOrchestrator] = None


def get_saga_orchestrator() -> SagaOrchestrator:
    global _ORCHESTRATOR_SINGLETON
    with _ORCH_LOCK:
        if _ORCHESTRATOR_SINGLETON is None:
            cfg = SagaOrchestratorConfig()
            try:
                from .config import get_settings

                s = get_settings()
                cfg = SagaOrchestratorConfig(
                    default_timeout_sec=s.saga_default_timeout_sec,
                    max_history=s.saga_max_history,
                    compensate_on_timeout=s.saga_compensate_on_timeout,
                    state_path=s.resolved_control_plane_state_path(),
                )
            except Exception:
                pass
            _ORCHESTRATOR_SINGLETON = SagaOrchestrator(event_bus=get_event_bus(), config=cfg)
        return _ORCHESTRATOR_SINGLETON
