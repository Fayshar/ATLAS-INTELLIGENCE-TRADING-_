# ATLAS QRL v1.0 Architecture

## Overview
ATLAS Quantitative Research Laboratory (`QRL v1.0`) extends ATLAS as an isolated, read-only quantitative research, simulation, and statistical validation division under `ATLAS/divisions/research_discovery/` and `src/domain/qrlResearchEngine.ts`.

## Execution Isolation Invariants
- `ATLAS_LIVE_TRADING_ENABLED="false"` is strictly preserved across all QRL endpoints and domain engines.
- QRL modules do not hold broker credentials, order-signing keys, or live order-routing paths.
- Experiment lifecycle promotions terminate at `APPROVED_FOR_SIMULATION` and require manual operator review.

## Core Modules
1. **Pure Domain Layer (`src/domain/qrlResearchEngine.ts`)**:
   - Engine 1: Market Data Intelligence (`auditMarketDataQuality`, contract specification lookup, missing-gap/duplicate/outlier checks).
   - Engine 2: Trend & Moving Average Research (`SMA`, `EMA`, `WMA`, `HMA` strictly over closed candles; `MA44 / MA332` crossover & ATR separation).
   - QRL-001: Market Regime Intelligence (strict separation of Directional Bias vs. Confirmed Entry Signal vs. 8 Market Condition Classifications).
   - QRL-002: Adaptive Hedging & Basket Risk Simulator (Models A–F with bounded exposure & explicit martingale prohibition).
   - QRL-003: Randomized Directional Benchmark ($N = 10,000$ default simulations) + 20-metric statistical profile + Bootstrap Monte Carlo.
   - Sequential 6-Stage Cost Attribution Waterfall (Gross → Commission → Spread → Slippage → Swap incl. Wed 3× → All-In Net in USD & UGX).
   - Test Spec 2: `XAUUSD` `08:20` NY Breakout Hypothesis with DST-aware `America/New_York` → `UTC` → `Africa/Kampala` (`EAT UTC+3`) alignment.
2. **Execution Structure & Pre-Trade Gates (`src/domain/executionStructureFramework.ts`)**:
   - Friction calibration ($c_R$, $p_{BE}$, $E_{net}[R]$), Microprice ($P_{micro}$), Dealing Range Theory (DRT) Quadrants, FVG Consequent Encroachment (50% CE), Wick vs. Candle-Body Acceptance, Three Binary Pre-Trade Gates, and Outcome-Independent Process Grading.
3. **API & Persistence (`src/server/routes/qrl.routes.ts`, `src/lib/durableServerStore.ts`)**:
   - Exposes `/api/qrl/*` and `/api/v1/qrl/*` behind `PORTFOLIO_READ` / `STRATEGY_BACKTEST` RBAC permissions.
   - Persists reports and experiment registry records to durable disk state with SHA-256 experiment manifests.
4. **Workspace UI (`src/components/QuantitativeResearchLab.tsx`)**:
   - Dedicated `Quantitative Research` screen in the `Intelligence` navigation group with all 12 QRL subsections.
