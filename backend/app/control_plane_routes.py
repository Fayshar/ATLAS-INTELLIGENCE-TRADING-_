from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .event_bus import EventEnvelope, EventSeverity, get_event_bus
from .identity_access import AuthenticatedPrincipal, require_permission
from .saga_orchestrator import get_saga_orchestrator

router = APIRouter(
    prefix="/api/control-plane",
    tags=["ATLAS Control Plane Orchestrator & Event Bus"],
)


class ExecuteSagaRequest(BaseModel):
    workflowName: str = Field(..., min_length=2, max_length=96)
    context: Dict[str, Any] = Field(default_factory=dict)
    correlationId: Optional[str] = Field(default=None, max_length=128)
    idempotencyKey: Optional[str] = Field(default=None, max_length=128)
    timeoutSec: Optional[float] = Field(default=None, gt=0.1, le=120.0)


class PublishEventRequest(BaseModel):
    eventType: str = Field(..., min_length=2, max_length=96)
    domain: str = Field(default="CONTROL_PLANE", min_length=2, max_length=64)
    aggregateType: str = Field(default="SYSTEM", min_length=2, max_length=64)
    aggregateId: str = Field(default="atlas-control-plane", min_length=1, max_length=128)
    correlationId: Optional[str] = Field(default=None, max_length=128)
    causationId: Optional[str] = Field(default=None, max_length=128)
    idempotencyKey: Optional[str] = Field(default=None, max_length=128)
    severity: str = Field(default=EventSeverity.INFO.value)
    payload: Dict[str, Any] = Field(default_factory=dict)


def _control_plane_audit_subscriber(envelope: EventEnvelope) -> None:
    """Default internal subscriber ensuring critical SAGA alerts persist into identity audit trail."""
    if envelope.event_type in {
        "SAGA.COMPENSATION_STARTED",
        "SAGA.COMPENSATION_FAILED",
        "SAGA.COMPENSATED",
    }:
        from .identity_access import get_identity_store

        get_identity_store().append_audit(
            actor=envelope.actor_id,
            action=envelope.event_type.replace(".", "_"),
            details=(
                f"Saga {envelope.aggregate_id} [{envelope.correlation_id}] "
                f"workflow={envelope.payload.get('workflowName', 'unknown')}"
            ),
        )


def bootstrap_control_plane_components() -> None:
    bus = get_event_bus()
    status = bus.get_status()
    existing_names = {s["name"] for s in status.get("subscribers", [])}
    if "control_plane_audit_bridge" not in existing_names:
        bus.subscribe("SAGA.*", _control_plane_audit_subscriber, name="control_plane_audit_bridge")
    get_saga_orchestrator()


@router.get("/status")
async def control_plane_status(
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    bus = get_event_bus()
    orchestrator = get_saga_orchestrator()
    return {
        "success": True,
        "service": "atlas-control-plane",
        "eventBus": bus.get_status(),
        "sagaOrchestrator": orchestrator.get_status(),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/workflows")
async def list_registered_workflows(
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    orchestrator = get_saga_orchestrator()
    return {
        "success": True,
        "workflows": orchestrator.list_workflows(),
    }


@router.post("/sagas/execute")
async def execute_saga_workflow(
    payload: ExecuteSagaRequest,
    principal: AuthenticatedPrincipal = Depends(require_permission("AACI_OPERATE")),
) -> Dict[str, Any]:
    orchestrator = get_saga_orchestrator()
    try:
        record = await orchestrator.execute(
            payload.workflowName.strip(),
            context=payload.context,
            actor_id=f"{principal.role} ({principal.email})",
            correlation_id=payload.correlationId,
            idempotency_key=payload.idempotencyKey,
            timeout_sec=payload.timeoutSec,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"UNKNOWN_SAGA_WORKFLOW: {exc}")

    return {
        "success": record.status == "COMPLETED",
        "saga": record.to_dict(),
    }


@router.get("/sagas")
async def list_saga_executions(
    limit: int = Query(default=50, ge=1, le=200),
    status: Optional[str] = Query(default=None),
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    orchestrator = get_saga_orchestrator()
    return {
        "success": True,
        "sagas": orchestrator.list_sagas(limit=limit, status=status),
    }


@router.get("/sagas/{saga_id}")
async def get_saga_execution(
    saga_id: str,
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    orchestrator = get_saga_orchestrator()
    saga = orchestrator.get_saga(saga_id.strip())
    if not saga:
        raise HTTPException(status_code=404, detail=f"SAGA_NOT_FOUND: '{saga_id}' does not exist.")
    return {"success": True, "saga": saga}


@router.get("/events")
async def list_event_bus_entries(
    limit: int = Query(default=50, ge=1, le=500),
    event_type: Optional[str] = Query(default=None),
    correlation_id: Optional[str] = Query(default=None),
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    bus = get_event_bus()
    return {
        "success": True,
        "hashChain": bus.verify_hash_chain(),
        "events": bus.list_events(
            limit=limit,
            event_type=event_type,
            correlation_id=correlation_id,
        ),
    }


@router.post("/events/publish")
async def publish_control_plane_event(
    payload: PublishEventRequest,
    principal: AuthenticatedPrincipal = Depends(require_permission("AACI_OPERATE")),
) -> Dict[str, Any]:
    severity = payload.severity.strip().upper()
    if severity not in {s.value for s in EventSeverity}:
        raise HTTPException(status_code=400, detail=f"INVALID_SEVERITY: '{payload.severity}'")

    bus = get_event_bus()
    envelope = await bus.publish(
        event_type=payload.eventType.strip(),
        domain=payload.domain.strip().upper(),
        aggregate_type=payload.aggregateType.strip().upper(),
        aggregate_id=payload.aggregateId.strip(),
        payload=payload.payload,
        correlation_id=payload.correlationId,
        causation_id=payload.causationId,
        actor_id=f"{principal.role} ({principal.email})",
        idempotency_key=payload.idempotencyKey,
        severity=severity,
    )
    return {
        "success": envelope.outcome in {"DELIVERED", "DUPLICATE_SUPPRESSED"},
        "event": envelope.to_dict(),
    }


@router.get("/events/dlq")
async def list_event_bus_dlq(
    limit: int = Query(default=50, ge=1, le=200),
    unresolved_only: bool = Query(default=False),
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    bus = get_event_bus()
    return {
        "success": True,
        "deadLetters": bus.list_dead_letters(limit=limit, unresolved_only=unresolved_only),
    }


@router.post("/events/dlq/{dlq_id}/replay")
async def replay_event_bus_dlq(
    dlq_id: str,
    _principal: AuthenticatedPrincipal = Depends(require_permission("AACI_OPERATE")),
) -> Dict[str, Any]:
    bus = get_event_bus()
    try:
        result = await bus.replay_dead_letter(dlq_id.strip())
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"DLQ_NOT_FOUND: {exc}")
    return {"success": bool(result.get("replayed")), "result": result}
