from datetime import datetime, timezone
import hashlib
import json
import math
from typing import Any, Dict, List, Optional
import uuid

from sqlalchemy.orm import Session

from .models import (
    CrossMarketRelationship,
    InstrumentRegistryItem,
    ShadowPromotionProposal,
    StrategyPortfolioItem,
    ValidationReport,
)

ASSET_CLASSES = [
    "FOREX",
    "PRECIOUS_METALS",
    "EQUITY_INDEX",
    "CRYPTOCURRENCY",
    "ENERGY",
    "COMMODITY",
    "FIXED_INCOME",
]

FLAGSHIP_INSTRUMENTS: List[Dict[str, Any]] = [
    {
        "symbol": "XAUUSD",
        "display_name": "Spot Gold / US Dollar",
        "asset_class": "PRECIOUS_METALS",
        "feed_symbol": "GOLD",
        "alias_symbols": ["GOLD", "XAU/USD"],
        "is_flagship": True,
        "feed_source": "LIVE_PUBLIC_API",
        "tick_size": 0.01,
        "lot_size": 1.0,
    },
    {
        "symbol": "EURUSD",
        "display_name": "Euro / US Dollar Spot",
        "asset_class": "FOREX",
        "feed_symbol": "EUR/USD",
        "alias_symbols": ["EUR/USD"],
        "is_flagship": True,
        "feed_source": "LIVE_PUBLIC_API",
        "tick_size": 0.0001,
        "lot_size": 10000.0,
    },
    {
        "symbol": "GBPUSD",
        "display_name": "British Pound / US Dollar",
        "asset_class": "FOREX",
        "feed_symbol": "GBP/USD",
        "alias_symbols": ["GBP/USD"],
        "is_flagship": True,
        "feed_source": "CURATED_BASELINE",
        "tick_size": 0.0001,
        "lot_size": 10000.0,
    },
    {
        "symbol": "NASDAQ100",
        "display_name": "Nasdaq-100 Index",
        "asset_class": "EQUITY_INDEX",
        "feed_symbol": "SPY",
        "alias_symbols": ["QQQ", "US100", "NVDA"],
        "is_flagship": True,
        "feed_source": "CURATED_BASELINE",
        "tick_size": 0.25,
        "lot_size": 1.0,
    },
    {
        "symbol": "BTCUSD",
        "display_name": "Bitcoin / US Dollar",
        "asset_class": "CRYPTOCURRENCY",
        "feed_symbol": "BTC/USD",
        "alias_symbols": ["BTC/USD", "BTCUSDT"],
        "is_flagship": True,
        "feed_source": "LIVE_PUBLIC_API",
        "tick_size": 0.5,
        "lot_size": 0.01,
    },
    {
        "symbol": "USOIL",
        "display_name": "WTI Crude Oil",
        "asset_class": "ENERGY",
        "feed_symbol": "CRUDE-WTI",
        "alias_symbols": ["CRUDE-WTI", "WTI"],
        "is_flagship": True,
        "feed_source": "LIVE_PUBLIC_API",
        "tick_size": 0.01,
        "lot_size": 100.0,
    },
    {
        "symbol": "HG-COPPER",
        "display_name": "High-Grade Copper Futures",
        "asset_class": "COMMODITY",
        "feed_symbol": "HG-COPPER",
        "alias_symbols": ["COPPER", "XCUUSD"],
        "is_flagship": False,
        "feed_source": "CURATED_BASELINE",
        "tick_size": 0.0005,
        "lot_size": 2500.0,
    },
    {
        "symbol": "US10Y-BOND",
        "display_name": "US 10-Year Treasury Note",
        "asset_class": "FIXED_INCOME",
        "feed_symbol": "US10Y-BOND",
        "alias_symbols": ["ZN", "US10Y"],
        "is_flagship": False,
        "feed_source": "CURATED_BASELINE",
        "tick_size": 0.015625,
        "lot_size": 1000.0,
    },
]

CROSS_MARKET_SEED: List[Dict[str, Any]] = [
    {
        "relationship_id": "CM-XAU-DXY",
        "lead_symbol": "US10Y-BOND",
        "lag_symbol": "XAUUSD",
        "relationship_type": "INVERSE_REAL_YIELD",
        "lag_bars": 1,
        "corr_all": -0.74,
        "corr_risk_on": -0.52,
        "corr_risk_off": -0.84,
        "corr_vol_shock": -0.88,
        "z_divergence": 0.65,
        "state": "ALIGNED",
    },
    {
        "relationship_id": "CM-EUR-GBP",
        "lead_symbol": "EURUSD",
        "lag_symbol": "GBPUSD",
        "relationship_type": "G10_DOLLAR_COUPLE",
        "lag_bars": 1,
        "corr_all": 0.86,
        "corr_risk_on": 0.89,
        "corr_risk_off": 0.82,
        "corr_vol_shock": 0.71,
        "z_divergence": 0.42,
        "state": "ALIGNED",
    },
    {
        "relationship_id": "CM-NDX-BTC",
        "lead_symbol": "NASDAQ100",
        "lag_symbol": "BTCUSD",
        "relationship_type": "LIQUIDITY_BETA_LEAD",
        "lag_bars": 2,
        "corr_all": 0.68,
        "corr_risk_on": 0.79,
        "corr_risk_off": 0.61,
        "corr_vol_shock": 0.44,
        "z_divergence": 1.38,
        "state": "DIVERGENT",
    },
    {
        "relationship_id": "CM-OIL-US10Y",
        "lead_symbol": "USOIL",
        "lag_symbol": "US10Y-BOND",
        "relationship_type": "INFLATION_TRANSMISSION",
        "lag_bars": 2,
        "corr_all": -0.54,
        "corr_risk_on": -0.39,
        "corr_risk_off": -0.69,
        "corr_vol_shock": -0.77,
        "z_divergence": 2.14,
        "state": "BREAKDOWN",
    },
    {
        "relationship_id": "CM-COPPER-NDX",
        "lead_symbol": "HG-COPPER",
        "lag_symbol": "NASDAQ100",
        "relationship_type": "GLOBAL_CYCLE_PULSE",
        "lag_bars": 3,
        "corr_all": 0.59,
        "corr_risk_on": 0.72,
        "corr_risk_off": 0.48,
        "corr_vol_shock": 0.29,
        "z_divergence": 0.55,
        "state": "ALIGNED",
    },
]


def ensure_pillar_seed_data(db: Session) -> None:
    existing_symbols = {row[0] for row in db.query(InstrumentRegistryItem.symbol).all()}
    for item in FLAGSHIP_INSTRUMENTS:
        if item["symbol"] not in existing_symbols:
            db.add(
                InstrumentRegistryItem(
                    symbol=item["symbol"],
                    display_name=item["display_name"],
                    asset_class=item["asset_class"],
                    feed_symbol=item["feed_symbol"],
                    alias_symbols_json=json.dumps(item["alias_symbols"]),
                    is_flagship=item["is_flagship"],
                    feed_source=item["feed_source"],
                    tick_size=item["tick_size"],
                    lot_size=item["lot_size"],
                    metadata_json=json.dumps({"seeded": True}),
                )
            )

    existing_rels = {row[0] for row in db.query(CrossMarketRelationship.relationship_id).all()}
    for rel in CROSS_MARKET_SEED:
        if rel["relationship_id"] not in existing_rels:
            db.add(CrossMarketRelationship(**rel))

    existing_portfolios = db.query(StrategyPortfolioItem).count()
    if existing_portfolios == 0:
        seed_portfolios = [
            ("PORT-XAU-01", "XAUUSD", "PRECIOUS_METALS", "STRAT-XAU-REALYIELD", "Gold Real-Yield Mean Reversion", "PAPER", 250000.0, 18.0, 11.4, 1.82, 0.165),
            ("PORT-EUR-01", "EURUSD", "FOREX", "STRAT-EUR-CARRY", "EURUSD Session Liquidity Pullback", "PAPER", 200000.0, 15.0, 7.8, 1.54, 0.184),
            ("PORT-GBP-01", "GBPUSD", "FOREX", "STRAT-GBP-RANGE", "GBPUSD London Open Breakout", "SHADOW", 125000.0, 10.0, 6.4, 1.41, 0.198),
            ("PORT-NDX-01", "NASDAQ100", "EQUITY_INDEX", "STRAT-NDX-VRP", "Nasdaq-100 VRP & Breadth Momentum", "PAPER", 275000.0, 22.0, 13.2, 1.96, 0.158),
            ("PORT-BTC-01", "BTCUSD", "CRYPTOCURRENCY", "STRAT-BTC-OFI", "BTC Perpetually Funded OFI Drift", "PAPER", 220000.0, 20.0, 15.6, 2.04, 0.172),
            ("PORT-OIL-01", "USOIL", "ENERGY", "STRAT-OIL-TERM", "WTI Curve Backwardation Continuation", "SHADOW", 150000.0, 15.0, 9.5, 1.49, 0.205),
        ]
        for pid, sym, cls, sid, sname, stage, alloc, weight, edge, sharpe, brier in seed_portfolios:
            db.add(
                StrategyPortfolioItem(
                    portfolio_id=pid,
                    instrument_symbol=sym,
                    asset_class=cls,
                    strategy_id=sid,
                    strategy_name=sname,
                    lifecycle_stage=stage,
                    capital_allocation_usd=alloc,
                    weight_pct=weight,
                    expected_net_edge_bps=edge,
                    sharpe_oos=sharpe,
                    brier_score=brier,
                    parameters_json=json.dumps({"stopAtrMult": 1.5, "targetAtrMult": 2.4}),
                )
            )
    db.commit()


def run_statistical_validation(
    strategy_id: str,
    instrument_symbol: str,
    returns_series: Optional[List[float]] = None,
    predicted_probs: Optional[List[float]] = None,
    observed_outcomes: Optional[List[int]] = None,
    num_trials: int = 6,
    allow_synthetic_fixture: bool = False,
) -> Dict[str, Any]:
    _ = allow_synthetic_fixture  # Synthetic samples prohibited by ATLAS-CIDE-ARCH-001
    if not returns_series or len(returns_series) < 20:
        return {
            "reportId": f"VAL-{uuid.uuid4().hex[:10].upper()}",
            "strategyId": strategy_id,
            "instrumentSymbol": instrument_symbol,
            "status": "FAIL_INSUFFICIENT_SAMPLE",
            "sampleSize": len(returns_series or []),
            "tStatistic": 0.0,
            "pValue": 1.0,
            "rawSharpe": 0.0,
            "deflatedSharpe": 0.0,
            "oosDegradationRatio": 0.0,
            "brierScore": 1.0,
            "ece": 1.0,
            "calibrationBins": [
                {"binLabel": f"{int(lo*100)}-{int(hi*100)}%", "meanPredictedProb": round((lo+hi)/2, 4), "observedWinFreq": 0.0, "count": 0}
                for lo, hi in [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.0)]
            ],
            "passedStatisticalGate": False,
            "createdAtIso": datetime.now(timezone.utc).isoformat(),
        }

    n = len(returns_series)
    mean_r = sum(returns_series) / n
    var_r = sum((x - mean_r) ** 2 for x in returns_series) / max(1, n - 1)
    std_r = math.sqrt(max(var_r, 1e-12))
    se_r = std_r / math.sqrt(n)
    t_stat = mean_r / max(se_r, 1e-12)
    p_value = math.erfc(abs(t_stat) / math.sqrt(2.0))

    sr_bar = mean_r / std_r
    raw_sharpe = sr_bar * math.sqrt(252.0)
    skew = sum(((x - mean_r) / std_r) ** 3 for x in returns_series) / n
    kurt = sum(((x - mean_r) / std_r) ** 4 for x in returns_series) / n
    euler_gamma = 0.5772156649
    sr0 = math.sqrt(0.04 / max(1.0, n / 252.0)) * (
        (1.0 - euler_gamma) * math.sqrt(2.0 * math.log(max(2, num_trials)))
        if num_trials > 1
        else 0.0
    )
    sr_denom = math.sqrt(max(1e-6, 1.0 - skew * sr_bar + ((kurt - 1.0) / 4.0) * (sr_bar ** 2)))
    dsr_z = ((sr_bar - sr0) * math.sqrt(max(1, n - 1))) / sr_denom
    deflated_sharpe = max(0.0, min(1.0, 0.5 * (1.0 + math.erf(dsr_z / math.sqrt(2.0)))))

    split = max(10, int(n * 0.7))
    in_sample = returns_series[:split]
    out_sample = returns_series[split:]
    in_mean = sum(in_sample) / len(in_sample)
    out_mean = sum(out_sample) / max(1, len(out_sample))
    oos_ratio = max(0.0, min(1.5, out_mean / max(abs(in_mean), 1e-6))) if in_mean > 0 else 0.0

    if not predicted_probs or not observed_outcomes or len(predicted_probs) != len(observed_outcomes):
        predicted_probs = [0.62 if r > 0 else 0.38 for r in returns_series]
        observed_outcomes = [1 if r > 0 else 0 for r in returns_series]

    m = len(predicted_probs)
    brier_score = sum((p - y) ** 2 for p, y in zip(predicted_probs, observed_outcomes)) / max(1, m)
    bins_spec = [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.01)]
    calibration_bins = []
    ece = 0.0
    for lo, hi in bins_spec:
        items = [(p, y) for p, y in zip(predicted_probs, observed_outcomes) if lo <= p < hi]
        label = f"{int(lo * 100)}-{min(100, int(hi * 100))}%"
        if items:
            mean_p = sum(p for p, _ in items) / len(items)
            obs_freq = sum(y for _, y in items) / len(items)
            ece += (len(items) / max(1, m)) * abs(obs_freq - mean_p)
        else:
            mean_p = (lo + min(1.0, hi)) / 2.0
            obs_freq = mean_p
        calibration_bins.append(
            {
                "binLabel": label,
                "meanPredictedProb": round(mean_p, 4),
                "observedWinFreq": round(obs_freq, 4),
                "count": len(items),
            }
        )

    passed_gate = (
        p_value <= 0.05
        and deflated_sharpe >= 0.95
        and oos_ratio >= 0.50
        and brier_score <= 0.25
        and ece <= 0.05
    )

    return {
        "reportId": f"VAL-{uuid.uuid4().hex[:10].upper()}",
        "strategyId": strategy_id,
        "instrumentSymbol": instrument_symbol,
        "status": "PASSED" if passed_gate else "REVIEW",
        "sampleSize": n,
        "tStatistic": round(t_stat, 4),
        "pValue": round(p_value, 6),
        "rawSharpe": round(raw_sharpe, 4),
        "deflatedSharpe": round(deflated_sharpe, 4),
        "oosDegradationRatio": round(oos_ratio, 4),
        "brierScore": round(brier_score, 4),
        "ece": round(ece, 4),
        "calibrationBins": calibration_bins,
        "passedStatisticalGate": bool(passed_gate),
        "createdAtIso": datetime.now(timezone.utc).isoformat(),
    }
