from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .config import get_settings
from .db import get_engine
from .identity_access import (
    AuthenticatedPrincipal,
    enforce_separation_of_duties,
    require_permission,
)
from .intelligence_engine import (
    ASSET_CLASSES,
    ensure_pillar_seed_data,
    run_statistical_validation,
)
from .models import (
    CrossMarketRelationship,
    InstrumentRegistryItem,
    ShadowPromotionProposal,
    StrategyPortfolioItem,
    ValidationReport,
)
from .redis_client import get_redis_client
from sqlalchemy.orm import Session

router = APIRouter(prefix="/api/intel", tags=["ATLAS Trading Intelligence"])


class RegisterInstrumentRequest(BaseModel):
    symbol: str = Field(..., min_length=2, max_length=32)
    display_name: str = Field(..., min_length=2, max_length=128)
    asset_class: str
    feed_symbol: Optional[str] = None
    alias_symbols: List[str] = Field(default_factory=list)
    tick_size: float = Field(default=0.01, gt=0)
    lot_size: float = Field(default=1.0, gt=0)


class ValidateStrategyRequest(BaseModel):
    strategy_id: str = Field(..., min_length=2, max_length=64)
    instrument_symbol: str = Field(..., min_length=2, max_length=32)
    returns_series: Optional[List[float]] = None
    predicted_probs: Optional[List[float]] = None
    observed_outcomes: Optional[List[int]] = None
    num_trials: int = Field(default=6, ge=1, le=200)


class ShadowDiscoveryProposalRequest(BaseModel):
    strategy_id: str = Field(..., min_length=2, max_length=64)
    strategy_name: str = Field(..., min_length=2, max_length=128)
    instrument_symbol: str = Field(..., min_length=2, max_length=32)
    asset_class: str
    proposal_type: str = Field(default="NEW_DISCOVERY")
    rationale: str = Field(..., min_length=5, max_length=1000)
    proposed_by: str = Field(default="P7_CONTINUOUS_RESEARCH")
    validation_report_id: Optional[str] = None


class ReviewProposalRequest(BaseModel):
    decision: str  # APPROVE_PAPER | REJECT
    reviewer_id: str = Field(..., min_length=2, max_length=128)
    review_note: str = Field(default="Reviewed via Risk Guardian console", max_length=1000)


def _get_session() -> Session:
    engine = get_engine()
    return Session(bind=engine)


@router.get("/registry")
async def list_instrument_registry(
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    with _get_session() as db:
        ensure_pillar_seed_data(db)
        rows = (
            db.query(InstrumentRegistryItem)
            .order_by(InstrumentRegistryItem.is_flagship.desc(), InstrumentRegistryItem.symbol.asc())
            .all()
        )
        return {
            "success": True,
            "assetClasses": ASSET_CLASSES,
            "instruments": [
                {
                    "symbol": r.symbol,
                    "displayName": r.display_name,
                    "assetClass": r.asset_class,
                    "feedSymbol": r.feed_symbol,
                    "aliasSymbols": json.loads(r.alias_symbols_json or "[]"),
                    "isFlagship": bool(r.is_flagship),
                    "feedSource": r.feed_source,
                    "tickSize": float(r.tick_size),
                    "lotSize": float(r.lot_size),
                }
                for r in rows
            ],
        }


@router.post("/registry")
async def register_instrument(
    payload: RegisterInstrumentRequest,
    _principal: AuthenticatedPrincipal = Depends(require_permission("MARKET_QUALITY_CONFIG")),
) -> Dict[str, Any]:
    normalized_class = payload.asset_class.strip().upper()
    if normalized_class not in ASSET_CLASSES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported asset_class '{payload.asset_class}'. Valid: {', '.join(ASSET_CLASSES)}",
        )
    symbol = payload.symbol.strip().upper()
    with _get_session() as db:
        ensure_pillar_seed_data(db)
        existing = db.get(InstrumentRegistryItem, symbol)
        if existing:
            raise HTTPException(status_code=409, detail=f"Instrument '{symbol}' already exists.")
        item = InstrumentRegistryItem(
            symbol=symbol,
            display_name=payload.display_name.strip(),
            asset_class=normalized_class,
            feed_symbol=(payload.feed_symbol or symbol).strip().upper(),
            alias_symbols_json=json.dumps([a.strip().upper() for a in payload.alias_symbols if a.strip()]),
            is_flagship=False,
            feed_source="CURATED_BASELINE",
            tick_size=payload.tick_size,
            lot_size=payload.lot_size,
            metadata_json=json.dumps({"registeredVia": "EXTENSIBLE_REGISTRY_API"}),
        )
        db.add(item)
        db.commit()
        return {
            "success": True,
            "instrument": {
                "symbol": item.symbol,
                "displayName": item.display_name,
                "assetClass": item.asset_class,
                "feedSymbol": item.feed_symbol,
                "aliasSymbols": json.loads(item.alias_symbols_json),
                "isFlagship": False,
                "feedSource": item.feed_source,
                "tickSize": float(item.tick_size),
                "lotSize": float(item.lot_size),
            },
        }


@router.get("/cross-market")
async def get_cross_market_analytics(
    regime: str = "ALL",
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    norm_regime = regime.strip().upper()
    cache_key = f"atlas:intel:cross_market:{norm_regime}"

    redis_client = None
    try:
        redis_client = get_redis_client()
        cached = redis_client.get(cache_key)
        if cached:
            payload = json.loads(cached)
            payload["cacheHit"] = True
            return payload
    except Exception:
        pass
    finally:
        if redis_client is not None:
            try:
                redis_client.close()
            except Exception:
                pass

    with _get_session() as db:
        ensure_pillar_seed_data(db)
        rels = db.query(CrossMarketRelationship).all()
        formatted = []
        for r in rels:
            active_corr = float(r.corr_all)
            if norm_regime == "RISK_ON":
                active_corr = float(r.corr_risk_on)
            elif norm_regime == "RISK_OFF":
                active_corr = float(r.corr_risk_off)
            elif norm_regime == "VOL_SHOCK":
                active_corr = float(r.corr_vol_shock)

            formatted.append(
                {
                    "relationshipId": r.relationship_id,
                    "leadSymbol": r.lead_symbol,
                    "lagSymbol": r.lag_symbol,
                    "relationshipType": r.relationship_type,
                    "lagBars": r.lag_bars,
                    "activeCorrelation": round(active_corr, 4),
                    "corrAll": float(r.corr_all),
                    "corrRiskOn": float(r.corr_risk_on),
                    "corrRiskOff": float(r.corr_risk_off),
                    "corrVolShock": float(r.corr_vol_shock),
                    "zDivergence": float(r.z_divergence),
                    "state": r.state,
                }
            )

    payload = {
        "success": True,
        "regime": norm_regime,
        "relationships": formatted,
        "breakdownCount": sum(1 for item in formatted if item["state"] == "BREAKDOWN"),
        "divergentCount": sum(1 for item in formatted if item["state"] == "DIVERGENT"),
        "cacheHit": False,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    try:
        redis_client = get_redis_client()
        redis_client.set(cache_key, json.dumps(payload), ex=45)
    except Exception:
        pass
    finally:
        if redis_client is not None:
            try:
                redis_client.close()
            except Exception:
                pass

    return payload


@router.post("/validate")
async def validate_strategy(
    payload: ValidateStrategyRequest,
    _principal: AuthenticatedPrincipal = Depends(require_permission("QUANT_CALIBRATE")),
) -> Dict[str, Any]:
    report = run_statistical_validation(
        strategy_id=payload.strategy_id.strip(),
        instrument_symbol=payload.instrument_symbol.strip().upper(),
        returns_series=payload.returns_series,
        predicted_probs=payload.predicted_probs,
        observed_outcomes=payload.observed_outcomes,
        num_trials=payload.num_trials,
    )

    with _get_session() as db:
        ensure_pillar_seed_data(db)
        row = ValidationReport(
            report_id=report["reportId"],
            strategy_id=report["strategyId"],
            instrument_symbol=report["instrumentSymbol"],
            sample_size=report["sampleSize"],
            t_statistic=report["tStatistic"],
            p_value=report["pValue"],
            deflated_sharpe=report["deflatedSharpe"],
            oos_degradation_ratio=report["oosDegradationRatio"],
            brier_score=report["brierScore"],
            calibration_bins_json=json.dumps(report["calibrationBins"]),
            passed_statistical_gate=report["passedStatisticalGate"],
        )
        db.add(row)
        db.commit()

    return {"success": True, "report": report}


@router.post("/discovery/propose")
async def create_shadow_discovery_proposal(
    payload: ShadowDiscoveryProposalRequest,
    principal: AuthenticatedPrincipal = Depends(require_permission("STRATEGY_BACKTEST")),
) -> Dict[str, Any]:
    norm_class = payload.asset_class.strip().upper()
    if norm_class not in ASSET_CLASSES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported asset_class '{payload.asset_class}'.",
        )

    with _get_session() as db:
        ensure_pillar_seed_data(db)
        report_id = payload.validation_report_id
        if not report_id:
            # Always attach an objective Pillar I validation report to every shadow discovery
            report = run_statistical_validation(
                strategy_id=payload.strategy_id.strip(),
                instrument_symbol=payload.instrument_symbol.strip().upper(),
            )
            report_row = ValidationReport(
                report_id=report["reportId"],
                strategy_id=report["strategyId"],
                instrument_symbol=report["instrumentSymbol"],
                sample_size=report["sampleSize"],
                t_statistic=report["tStatistic"],
                p_value=report["pValue"],
                deflated_sharpe=report["deflatedSharpe"],
                oos_degradation_ratio=report["oosDegradationRatio"],
                brier_score=report["brierScore"],
                calibration_bins_json=json.dumps(report["calibrationBins"]),
                passed_statistical_gate=report["passedStatisticalGate"],
            )
            db.add(report_row)
            report_id = report_row.report_id

        proposal = ShadowPromotionProposal(
            proposal_id=f"PROP-{uuid.uuid4().hex[:10].upper()}",
            strategy_id=payload.strategy_id.strip(),
            strategy_name=payload.strategy_name.strip(),
            instrument_symbol=payload.instrument_symbol.strip().upper(),
            asset_class=norm_class,
            proposal_type=payload.proposal_type.strip().upper(),
            rationale=payload.rationale.strip(),
            validation_report_id=report_id,
            status="PENDING_GUARDIAN_REVIEW",
            proposed_by=payload.proposed_by.strip(),
        )
        db.add(proposal)
        db.commit()

        return {
            "success": True,
            "proposal": {
                "proposalId": proposal.proposal_id,
                "strategyId": proposal.strategy_id,
                "strategyName": proposal.strategy_name,
                "instrumentSymbol": proposal.instrument_symbol,
                "assetClass": proposal.asset_class,
                "proposalType": proposal.proposal_type,
                "rationale": proposal.rationale,
                "validationReportId": proposal.validation_report_id,
                "status": proposal.status,
                "proposedBy": proposal.proposed_by,
                "createdAtIso": proposal.created_at.isoformat(),
            },
        }


@router.get("/proposals")
async def list_shadow_proposals(
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    with _get_session() as db:
        ensure_pillar_seed_data(db)
        rows = (
            db.query(ShadowPromotionProposal)
            .order_by(ShadowPromotionProposal.created_at.desc())
            .all()
        )
        return {
            "success": True,
            "proposals": [
                {
                    "proposalId": p.proposal_id,
                    "strategyId": p.strategy_id,
                    "strategyName": p.strategy_name,
                    "instrumentSymbol": p.instrument_symbol,
                    "assetClass": p.asset_class,
                    "proposalType": p.proposal_type,
                    "rationale": p.rationale,
                    "validationReportId": p.validation_report_id,
                    "status": p.status,
                    "proposedBy": p.proposed_by,
                    "reviewedBy": p.reviewed_by,
                    "reviewNote": p.review_note,
                    "createdAtIso": p.created_at.isoformat(),
                    "reviewedAtIso": p.reviewed_at.isoformat() if p.reviewed_at else None,
                }
                for p in rows
            ],
        }


@router.post("/proposals/{proposal_id}/review")
async def review_shadow_proposal(
    proposal_id: str,
    payload: ReviewProposalRequest,
    principal: AuthenticatedPrincipal = Depends(require_permission("AACI_APPROVE")),
) -> Dict[str, Any]:
    decision = payload.decision.strip().upper()
    if decision not in {"APPROVE_PAPER", "REJECT"}:
        raise HTTPException(
            status_code=400,
            detail="Shadow proposals may only transition via APPROVE_PAPER or REJECT; automated or direct LIVE promotion is prohibited.",
        )

    cfg = get_settings()
    if decision == "APPROVE_LIVE" and not cfg.live_trading_enabled:
        raise HTTPException(status_code=403, detail="LIVE_TRADING_DISABLED")

    with _get_session() as db:
        ensure_pillar_seed_data(db)
        proposal = db.get(ShadowPromotionProposal, proposal_id)
        if not proposal:
            raise HTTPException(status_code=404, detail=f"Proposal '{proposal_id}' not found.")
        if proposal.status != "PENDING_GUARDIAN_REVIEW":
            raise HTTPException(
                status_code=409,
                detail=f"Proposal '{proposal_id}' already finalized as {proposal.status}.",
            )

        sod_ok, sod_err = enforce_separation_of_duties(
            creator_id=proposal.proposed_by,
            approver_id=principal.email,
            action="SHADOW_PROPOSAL_REVIEW",
            allow_solo_owner_override=(principal.role == "OWNER"),
            approver_role=principal.role,
        )
        if not sod_ok:
            raise HTTPException(status_code=403, detail=sod_err)

        now = datetime.now(timezone.utc)
        proposal.status = "APPROVED_PAPER" if decision == "APPROVE_PAPER" else "REJECTED"
        proposal.reviewed_by = principal.email
        proposal.review_note = payload.review_note.strip()
        proposal.reviewed_at = now

        if decision == "APPROVE_PAPER":
            existing_port = (
                db.query(StrategyPortfolioItem)
                .filter(StrategyPortfolioItem.strategy_id == proposal.strategy_id)
                .first()
            )
            if existing_port:
                existing_port.lifecycle_stage = "PAPER"
                existing_port.updated_at = now
            else:
                db.add(
                    StrategyPortfolioItem(
                        portfolio_id=f"PORT-{uuid.uuid4().hex[:8].upper()}",
                        instrument_symbol=proposal.instrument_symbol,
                        asset_class=proposal.asset_class,
                        strategy_id=proposal.strategy_id,
                        strategy_name=proposal.strategy_name,
                        lifecycle_stage="PAPER",
                        capital_allocation_usd=100000.0,
                        weight_pct=10.0,
                        expected_net_edge_bps=8.5,
                        sharpe_oos=1.45,
                        brier_score=0.18,
                    )
                )

        db.commit()
        return {
            "success": True,
            "proposal": {
                "proposalId": proposal.proposal_id,
                "strategyId": proposal.strategy_id,
                "status": proposal.status,
                "reviewedBy": proposal.reviewed_by,
                "reviewNote": proposal.review_note,
                "reviewedAtIso": now.isoformat(),
            },
        }
