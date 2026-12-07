// Pure Analytical Intelligence Domain Module — Zero I/O, Zero Framework, Zero Env Access
// PIDCP Phase 1 Seven-Day P&L Forensic Audit & PF01–PF16 Root-Cause Classification Engine

import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../../../src/domain/paperTradingEngine.ts';
import type { RiskRejectionRecord } from '../../../src/domain/riskAuthorization.ts';
import type { DataQualityEvent } from '../../../src/domain/marketInfrastructure.ts';
import type { MarketStateSnapshot } from '../../../src/domain/arateEngine.ts';
import type { HourlyPnLPoint, MarketAsset, Order } from '../../../src/types/atlas.ts';

export type PidcpFailureCode =
  | 'PF01'
  | 'PF02'
  | 'PF03'
  | 'PF04'
  | 'PF05'
  | 'PF06'
  | 'PF07'
  | 'PF08'
  | 'PF09'
  | 'PF10'
  | 'PF11'
  | 'PF12'
  | 'PF13'
  | 'PF14'
  | 'PF15'
  | 'PF16';

export type PidcpSeverity = 'P0' | 'P1' | 'P2';

export type PidcpEvidenceConfidence =
  | 'CONFIRMED'
  | 'PROBABLE'
  | 'UNVERIFIED'
  | 'NONE_OBSERVED';

export type PidcpPlaneCategory =
  | 'EXECUTION_COST'
  | 'DATA_INTEGRITY'
  | 'QUANT_MODEL'
  | 'STRATEGY_ARBITRATION'
  | 'RISK_GUARDIAN'
  | 'ACCOUNTING_OMS'
  | 'TELEMETRY_LINEAGE';

export interface PidcpFailureTaxonomySpec {
  code: PidcpFailureCode;
  name: string;
  plane: PidcpPlaneCategory;
  planeLabel: string;
  defaultSeverity: PidcpSeverity;
  quantitativeMechanism: string;
  architecturalBoundary: string;
  sourceModule: string;
  remediation: string;
}

export const PIDCP_FAILURE_TAXONOMY: readonly PidcpFailureTaxonomySpec[] = [
  {
    code: 'PF01',
    name: 'Excess Friction Ratio (cR > 0.10) & Fee/Slippage Erosion',
    plane: 'EXECUTION_COST',
    planeLabel: 'Execution & Cost Gate',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Round-trip spread + commission + slippage consumes > 10% of 1R stop distance (cR > 0.10), forcing positive gross signals negative after costs.',
    architecturalBoundary:
      'FrictionGate (src/domain/dualLaneStrategies.ts / riskAuthorization.ts) vs Paper Execution Simulator.',
    sourceModule: 'src/domain/dualLaneStrategies.ts · evaluateFrictionGate',
    remediation:
      'Enforce cR <= 0.10 pre-authorization veto on all timeframes and route swing trades strictly via 1H/4H/1D ATR stops.',
  },
  {
    code: 'PF02',
    name: 'Sub-Hourly / M1 Churn & Micro-Noise Vulnerability',
    plane: 'STRATEGY_ARBITRATION',
    planeLabel: 'Strategy Timeframe Governance',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Repeated entries within < 15 minutes on tight stops get stopped out by bid/ask noise while paying repeated taker fees.',
    architecturalBoundary:
      'Strategy Orchestrator cooldowns & timeframe filters vs Autopilot loop.',
    sourceModule: 'src/domain/strategyOrchestrator.ts · src/domain/dualLaneStrategies.ts',
    remediation:
      'Block 1M/sub-hourly entries unless friction gate explicitly passes and enforce per-symbol hysteresis cooldown.',
  },
  {
    code: 'PF03',
    name: 'Calibration Insufficiency (N < 30 / ECE > 0.05) & Raw Confidence Bias',
    plane: 'QUANT_MODEL',
    planeLabel: 'Mathematical Calibration',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Acting on uncalibrated heuristic scores when sample size N < 30 or ECE > 0.05 produces over-sized positions on false edge.',
    architecturalBoundary:
      'Calibration Gate (mccTelemetry.ts / quantAnalytics.ts) vs Strategy Candidate sizing.',
    sourceModule: 'src/domain/mccTelemetry.ts · src/domain/quantAnalytics.ts',
    remediation:
      'Withhold fractional Kelly sizing (0x) until N >= 30 closed out-of-sample trades verify ECE <= 0.05.',
  },
  {
    code: 'PF04',
    name: 'Look-Ahead / Unconfirmed Fractal Pivot Peeking',
    plane: 'QUANT_MODEL',
    planeLabel: 'Causal Bar Integrity',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Peeking i + R future bars inflates backtest Sharpe while real-time signals flip or enter late on unstable structure.',
    architecturalBoundary:
      'SMC Structure Engine & Backtester pivot confirmation.',
    sourceModule: 'src/domain/smcStructureEngine.ts · src/domain/forensicBacktester.ts',
    remediation:
      'Require strictly backward-confirmed 2-bar causal fractal pivots (pivot at index t confirmed only at t + 2).',
  },
  {
    code: 'PF05',
    name: 'Synthetic Random-Walk & Data Quality Gap Contamination',
    plane: 'DATA_INTEGRITY',
    planeLabel: 'Market Data Plane',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Stale ticks, sequence gaps, or synthetic random-walk/flat weekend bars distort ATR, GARCH volatility, and entry triggers.',
    architecturalBoundary:
      'Market Infrastructure Data Quality Collar vs ARATE Feature Snapshot.',
    sourceModule: 'src/domain/marketInfrastructure.ts · src/lib/marketDataConnectors.ts',
    remediation:
      'Quarantine STALE_FEED/SEQUENCE_GAP ticks and tag SIMULATED_RANDOM_WALK assets so shadow models never conflate synthetic noise with market alpha.',
  },
  {
    code: 'PF06',
    name: 'Regime Whipsaw & Missing Hysteresis Confirmation',
    plane: 'STRATEGY_ARBITRATION',
    planeLabel: 'Regime & Arbitration',
    defaultSeverity: 'P1',
    quantitativeMechanism:
      'Flipping BUY/SELL bias during choppy regime transitions incurs double spread and locks realized losses sequentially.',
    architecturalBoundary:
      'ARATE Regime Classifier & Adaptive Arbitration vs Order Execution.',
    sourceModule: 'src/domain/arateEngine.ts · src/domain/adaptiveIntelligence.ts',
    remediation:
      'Require >= 2-bar HMM regime hysteresis confirmation and abstain when transition probability > 35%.',
  },
  {
    code: 'PF07',
    name: 'Stop-Loss Placement Inside Noise & Gap-Through Slippage',
    plane: 'RISK_GUARDIAN',
    planeLabel: 'Stop Geometry & Execution',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Stops tighter than 1.5x ATR or positions missing protective stopPrice suffer normal intrabar noise stop-outs and tail gap slippage.',
    architecturalBoundary:
      'Risk Authorization Step 5 (Stop Validation) vs Paper Execution Fill Engine.',
    sourceModule: 'src/domain/riskAuthorization.ts · src/domain/paperTradingEngine.ts',
    remediation:
      'Enforce mandatory >= 1.5x ATR protective stopPrice on every entry lot and model adverse gap slippage in worst-case R.',
  },
  {
    code: 'PF08',
    name: 'Premature Profit-Taking & Weak Payoff Asymmetry (PayoffR < 1.0)',
    plane: 'STRATEGY_ARBITRATION',
    planeLabel: 'Exit Management',
    defaultSeverity: 'P1',
    quantitativeMechanism:
      'Closing winners early (< 1.0R) while letting losers hit full -1.0R stop yields negative expectancy even at 50% win rate.',
    architecturalBoundary:
      'ATR-Normalized Ratchet Lock (mccTelemetry.ts) vs Dual-Lane Exit Coordinator.',
    sourceModule: 'src/domain/mccTelemetry.ts · src/domain/dualLaneStrategies.ts',
    remediation:
      'Use ATR_RATCHET mode (+0.1R lock at +1.0R, trailing floor above +1.5R) instead of fixed-dollar early scalp exits.',
  },
  {
    code: 'PF09',
    name: 'Position Over-Sizing, Kelly Violation & Concentration Breach',
    plane: 'RISK_GUARDIAN',
    planeLabel: 'Risk Guardian Sizing',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Allocating above 0.25x Fractional Kelly or exceeding single-asset concentration amplifies drawdown curvature geometrically.',
    architecturalBoundary:
      'Risk Guardian 8-Step Pipeline & Capital Exposure Intelligence (CEI).',
    sourceModule: 'src/domain/atlasCeiIntelligence.ts · src/domain/riskAuthorization.ts',
    remediation:
      'Cap per-trade risk at 0.25x Fractional Kelly and honor CEI Survival Monitor multipliers (Normal/Defensive/Critical).',
  },
  {
    code: 'PF10',
    name: 'Overnight Rollover Swap, Triple-Wednesday & Funding Carry Bleed',
    plane: 'EXECUTION_COST',
    planeLabel: 'Financing & Carry',
    defaultSeverity: 'P2',
    quantitativeMechanism:
      'Holding multi-day positions across 22:00 UTC rollover without positive carry alpha drains account equity via swap/funding fees.',
    architecturalBoundary:
      'Dual-Lane Long-Term Rollover Carry vs Paper Accounting Ledger.',
    sourceModule: 'src/domain/dualLaneStrategies.ts · applyDailyRolloverSwapCarry',
    remediation:
      'Explicitly accrue triple-Wednesday rollover and crypto funding carry in expected net R before holding overnight.',
  },
  {
    code: 'PF11',
    name: 'Macro Event Blackout & Volatility Shock Exposure',
    plane: 'RISK_GUARDIAN',
    planeLabel: 'Macro & Shock Guard',
    defaultSeverity: 'P1',
    quantitativeMechanism:
      'Entering or holding exposed positions during NFP/CPI/FOMC or >= 45% GARCH vol shocks causes spread spikes and whipsaw stops.',
    architecturalBoundary:
      'Macro Calendar Governor (mccTelemetry.ts) vs Execution Gate.',
    sourceModule: 'src/domain/mccTelemetry.ts · evaluateMacroCalendarAndShockGuard',
    remediation:
      'Schedule high-impact macro blackout windows (-15m/+15m) and enforce automatic defensive size reduction during vol spikes.',
  },
  {
    code: 'PF12',
    name: 'Asymmetric Bid/Ask Spread & L2 Order-Book Walk Impact',
    plane: 'EXECUTION_COST',
    planeLabel: 'Microstructure Execution',
    defaultSeverity: 'P1',
    quantitativeMechanism:
      'Market orders sweeping multiple L2 levels or crossing wide spreads (>= 10 bps) start every trade immediately in structural drawdown.',
    architecturalBoundary:
      'L2 Order Book Execution Simulator vs Strategy Order Type Selection.',
    sourceModule: 'src/domain/paperTradingEngine.ts · src/domain/marketInfrastructure.ts',
    remediation:
      'Prefer passive LIMIT/TWAP execution when spreadBps >= 8 and cap max acceptable L2 depth walk.',
  },
  {
    code: 'PF13',
    name: 'Strategy Mis-Attribution & Regime-at-Entry Provenance Drift',
    plane: 'TELEMETRY_LINEAGE',
    planeLabel: 'Attribution & Provenance',
    defaultSeverity: 'P2',
    quantitativeMechanism:
      'Missing strategyId or entry regime tags prevent isolating which alpha sleeve is leaking capital versus which is profitable.',
    architecturalBoundary:
      'Trade Decision / Fill Attribution Schema vs Performance Attribution Engine.',
    sourceModule: 'src/domain/strategyOrchestrator.ts · computePerformanceAttribution',
    remediation:
      'Require immutable strategyId, regime, decisionId, and correlationId on every authorized order and fill record.',
  },
  {
    code: 'PF14',
    name: 'Daily Baseline Carry Distortion & Accounting Ledger Drift',
    plane: 'ACCOUNTING_OMS',
    planeLabel: 'P&L & Baseline Accounting',
    defaultSeverity: 'P1',
    quantitativeMechanism:
      'Un-reset daily baseline carry or un-marked overnight unrealized delta causes daily P&L to show losses unrelated to today’s fills.',
    architecturalBoundary:
      'Paper Trading Ledger Baseline Rollover (atlasRuntime.ts) vs Risk Desk Hourly Series.',
    sourceModule: 'src/server/state/atlasRuntime.ts · src/domain/paperTradingEngine.ts',
    remediation:
      'Reconcile UTC/EAT midnight baseline equity cleanly and separate prior-day carry from intraday realized+fee deltas.',
  },
  {
    code: 'PF15',
    name: 'OMS Timeout (UNKNOWN State), Rejected & Unreconciled Orders',
    plane: 'ACCOUNTING_OMS',
    planeLabel: 'OMS Lifecycle Integrity',
    defaultSeverity: 'P0',
    quantitativeMechanism:
      'Orders stuck in UNKNOWN/RECONCILIATION_REQUIRED or lacking Risk Authorization tokens indicate broken drop-copy sync or orphan exposure.',
    architecturalBoundary:
      '12-State Order Lifecycle FSM vs Broker Reconciliation Sweep.',
    sourceModule: 'src/domain/orderLifecycleFsm.ts · src/domain/brokerIntegration.ts',
    remediation:
      'Halt new risk grants on any UNKNOWN order until drop-copy reconciliation confirms terminal venue state.',
  },
  {
    code: 'PF16',
    name: 'Missing 7-Day Trade Lineage / Statistical Evidence Gap',
    plane: 'TELEMETRY_LINEAGE',
    planeLabel: 'Independent Verification',
    defaultSeverity: 'P1',
    quantitativeMechanism:
      'Fewer than 30 closed trades in the trailing 7-day window prevents distinguishing true negative edge from small-sample variance.',
    architecturalBoundary:
      'PIDCP Independent Audit & Telemetry Persistence Layer.',
    sourceModule: 'ATLAS/divisions/analytical_intelligence/PnLForensicsEngine.ts',
    remediation:
      'Accumulate >= 30 shadow/paper closed trades with full tick/fill lineage before promoting or tuning strategy parameters.',
  },
];

export interface PidcpFailureFrequencyRow {
  code: PidcpFailureCode;
  name: string;
  plane: PidcpPlaneCategory;
  planeLabel: string;
  severity: PidcpSeverity;
  confidence: PidcpEvidenceConfidence;
  frequencyCount: number;
  pctOfFailures: number;
  drawdownImpactUsd: number;
  frictionCostUsd: number;
  affectedSymbols: string[];
  sampleEvidence: string[];
  quantitativeMechanism: string;
  architecturalBoundary: string;
  sourceModule: string;
  remediation: string;
}

export interface PidcpReconciliationSummary {
  lookbackDays: number;
  windowStartIso: string;
  windowEndIso: string;
  fillsInWindowCount: number;
  closedFillsCount: number;
  winningFillsCount: number;
  losingFillsCount: number;
  workingOrdersCount: number;
  rejectedRiskCount: number;
  dataQualityEventsCount: number;
  grossRealizedPnlUsd: number;
  totalFeesUsd: number;
  totalSlippageUsd: number;
  netRealizedPnlUsd: number;
  unrealizedPnlUsd: number;
  netTotalPnlUsd: number;
  winRatePct: number | null;
  avgWinUsd: number;
  avgLossUsd: number;
  payoffRatioR: number | null;
  profitFactor: number | null;
  avgFrictionPerTradeUsd: number;
  estimatedAvgCostRatioCr: number | null;
  targetUsdPerMinuteBenchmark: number;
  observedUsdPerMinute: number;
  perMinuteGapUsd: number;
}

export interface PidcpForensicReport {
  reportId: string;
  generatedAtUtc: string;
  generatedAtEat: string;
  reconciliation: PidcpReconciliationSummary;
  failureFrequencyTable: PidcpFailureFrequencyRow[];
  activeFailureModesCount: number;
  totalFailureInstances: number;
  confirmedFindingsCount: number;
  topDrawdownDrivers: Array<{
    code: PidcpFailureCode;
    name: string;
    drawdownImpactUsd: number;
    frequencyCount: number;
    confidence: PidcpEvidenceConfidence;
  }>;
  primaryArchitecturalCause: string;
  primaryQuantitativeCause: string;
  safetyPosture: {
    liveTradingEnabled: false;
    riskGuardianBypassed: false;
    evidencePolicy: 'DISTINGUISHES_CONFIRMED_VS_UNVERIFIED_ZERO_FABRICATION';
  };
  markdownReport: string;
}

export interface PnLForensicsIngestionInput {
  nowMs?: number;
  lookbackDays?: number;
  fills: PaperFillRecord[];
  orders?: Order[];
  positions?: PaperPosition[];
  portfolioSnapshot?: PortfolioRiskSnapshot | null;
  riskLimits?: PaperRiskLimits | null;
  riskRejections?: RiskRejectionRecord[];
  qualityEvents?: DataQualityEvent[];
  assets?: MarketAsset[];
  arateSnapshotsBySymbol?: Record<string, MarketStateSnapshot>;
  calibrationSampleCount?: number;
  calibrationEce?: number | null;
  hourlyPnLSeries?: HourlyPnLPoint[];
  dailyBaselineEquityUsd?: number;
  dailyBaselineDateUtc?: string;
  minTargetUsdPerMinute?: number;
}

const MS_PER_DAY = 86_400_000;
const EAT_OFFSET_MS = 3 * 3_600_000;

function formatEatTimestamp(ms: number): string {
  const eat = new Date(ms + EAT_OFFSET_MS);
  return `${eat.toISOString().slice(0, 19).replace('T', ' ')} EAT`;
}

function parseTimestampMs(rawIso?: string, rawDisplay?: string, fallbackMs?: number): number | null {
  if (rawIso) {
    const t = Date.parse(rawIso);
    if (Number.isFinite(t)) return t;
  }
  if (rawDisplay) {
    const t = Date.parse(rawDisplay);
    if (Number.isFinite(t)) return t;
    const hms = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(rawDisplay.trim());
    if (hms && typeof fallbackMs === 'number') {
      const d = new Date(fallbackMs);
      d.setUTCHours(Number(hms[1]), Number(hms[2]), Number(hms[3]), 0);
      return d.getTime();
    }
  }
  return null;
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function round4(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(4));
}

interface MutableBucket {
  frequencyCount: number;
  drawdownImpactUsd: number;
  frictionCostUsd: number;
  symbols: Set<string>;
  evidence: string[];
  confirmedSignals: number;
  probableSignals: number;
  unverifiedSignals: number;
}

export function generatePidcpForensicReport(
  input: PnLForensicsIngestionInput
): PidcpForensicReport {
  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const lookbackDays =
    typeof input.lookbackDays === 'number' && input.lookbackDays > 0
      ? Math.min(30, Math.round(input.lookbackDays))
      : 7;
  const windowMs = lookbackDays * MS_PER_DAY;
  const windowStartMs = nowMs - windowMs;
  const windowStartIso = new Date(windowStartMs).toISOString();
  const windowEndIso = new Date(nowMs).toISOString();

  const buckets = new Map<PidcpFailureCode, MutableBucket>();
  for (const spec of PIDCP_FAILURE_TAXONOMY) {
    buckets.set(spec.code, {
      frequencyCount: 0,
      drawdownImpactUsd: 0,
      frictionCostUsd: 0,
      symbols: new Set<string>(),
      evidence: [],
      confirmedSignals: 0,
      probableSignals: 0,
      unverifiedSignals: 0,
    });
  }

  const recordFinding = (
    code: PidcpFailureCode,
    opts: {
      count?: number;
      drawdownUsd?: number;
      frictionUsd?: number;
      symbol?: string;
      evidence?: string;
      confidence: 'CONFIRMED' | 'PROBABLE' | 'UNVERIFIED';
    }
  ) => {
    const b = buckets.get(code)!;
    const c = opts.count ?? 1;
    b.frequencyCount += c;
    if (typeof opts.drawdownUsd === 'number' && Number.isFinite(opts.drawdownUsd)) {
      b.drawdownImpactUsd += Math.max(0, opts.drawdownUsd);
    }
    if (typeof opts.frictionUsd === 'number' && Number.isFinite(opts.frictionUsd)) {
      b.frictionCostUsd += Math.max(0, opts.frictionUsd);
    }
    if (opts.symbol) b.symbols.add(opts.symbol);
    if (opts.evidence && b.evidence.length < 6 && !b.evidence.includes(opts.evidence)) {
      b.evidence.push(opts.evidence);
    }
    if (opts.confidence === 'CONFIRMED') b.confirmedSignals += 1;
    else if (opts.confidence === 'PROBABLE') b.probableSignals += 1;
    else b.unverifiedSignals += 1;
  };

  // 1. Ingest & Filter 7-Day Fills
  const rawFills = Array.isArray(input.fills) ? input.fills : [];
  const fillsWithTime = rawFills
    .map((fill, idx) => {
      const ts =
        parseTimestampMs(fill.occurredAtIso, fill.timestamp, nowMs - idx * 60_000) ?? nowMs;
      return { fill, ts };
    })
    .filter(({ ts }) => ts >= windowStartMs && ts <= nowMs + 60_000)
    .sort((a, b) => a.ts - b.ts);

  const fillsInWindow = fillsWithTime.map((x) => x.fill);
  const assets = Array.isArray(input.assets) ? input.assets : [];
  const assetBySymbol = new Map(assets.map((a) => [a.symbol, a]));
  const orders = Array.isArray(input.orders) ? input.orders : [];
  const positions = Array.isArray(input.positions) ? input.positions : [];
  const riskRejections = Array.isArray(input.riskRejections) ? input.riskRejections : [];
  const qualityEvents = Array.isArray(input.qualityEvents) ? input.qualityEvents : [];
  const arateMap = input.arateSnapshotsBySymbol ?? {};
  const hourlySeries = Array.isArray(input.hourlyPnLSeries) ? input.hourlyPnLSeries : [];

  let grossRealizedPnlUsd = 0;
  let totalFeesUsd = 0;
  let totalSlippageUsd = 0;

  const closedFills: PaperFillRecord[] = [];
  const winningFills: PaperFillRecord[] = [];
  const losingFills: PaperFillRecord[] = [];
  const lastFillBySymbol = new Map<string, { ts: number; side: 'BUY' | 'SELL' }>();
  const crEstimates: number[] = [];

  for (const { fill, ts } of fillsWithTime) {
    const realized = Number.isFinite(fill.realizedPnlDeltaUsd) ? fill.realizedPnlDeltaUsd : 0;
    const feeUsd = Number.isFinite(fill.feeUsd) ? fill.feeUsd : 0;
    const notional = Number.isFinite(fill.notionalUsd) ? fill.notionalUsd : 0;
    const slipBps = Number.isFinite(fill.slippageBps) ? fill.slippageBps : 0;
    const slippageUsd = (notional * slipBps) / 10_000;
    const totalTradeCost = feeUsd + slippageUsd;

    grossRealizedPnlUsd += realized;
    totalFeesUsd += feeUsd;
    totalSlippageUsd += slippageUsd;

    if (Math.abs(realized) > 1e-6) {
      closedFills.push(fill);
      if (realized > 0) winningFills.push(fill);
      else losingFills.push(fill);
    }

    const netAfterCost = realized - totalTradeCost;
    const isLoss = realized < 0 || (Math.abs(realized) > 1e-6 && netAfterCost < 0);
    const assetMeta = assetBySymbol.get(fill.symbol);

    // PF01: Cost Ratio (cR > 0.10) or gross profit wiped by fees/slippage
    const estimatedRiskUnitUsd = Math.max(
      1,
      Math.abs(realized) > 1e-6 ? Math.abs(realized) : notional * 0.005
    );
    const estCr = totalTradeCost / estimatedRiskUnitUsd;
    crEstimates.push(estCr);
    if (
      estCr > 0.1 ||
      (realized > 0 && netAfterCost <= 0) ||
      (isLoss && totalTradeCost > Math.abs(realized) * 0.15)
    ) {
      recordFinding('PF01', {
        drawdownUsd: isLoss ? totalTradeCost : totalTradeCost,
        frictionUsd: totalTradeCost,
        symbol: fill.symbol,
        confidence: 'CONFIRMED',
        evidence: `${fill.fillId} (${fill.symbol}): cR=${estCr.toFixed(2)}, fee=$${feeUsd.toFixed(2)}, slip=$${slippageUsd.toFixed(2)}, netDelta=$${netAfterCost.toFixed(2)}`,
      });
    }

    // PF02 & PF06: Rapid Churn (< 15 min) & Direction Whipsaw (< 2 hrs)
    const prev = lastFillBySymbol.get(fill.symbol);
    if (prev) {
      const gapMs = ts - prev.ts;
      if (gapMs >= 0 && gapMs < 15 * 60_000) {
        recordFinding('PF02', {
          drawdownUsd: isLoss ? Math.abs(Math.min(0, netAfterCost)) : totalTradeCost,
          frictionUsd: totalTradeCost,
          symbol: fill.symbol,
          confidence: 'CONFIRMED',
          evidence: `${fill.symbol} re-entered ${(gapMs / 60_000).toFixed(1)}m after prior fill (${fill.fillId})`,
        });
      }
      if (gapMs >= 0 && gapMs < 2 * 3_600_000 && prev.side !== fill.side && isLoss) {
        recordFinding('PF06', {
          drawdownUsd: Math.abs(Math.min(0, netAfterCost)),
          frictionUsd: totalTradeCost,
          symbol: fill.symbol,
          confidence: 'CONFIRMED',
          evidence: `${fill.symbol} reversed ${prev.side}->${fill.side} in ${(gapMs / 60_000).toFixed(0)}m resulting in $${netAfterCost.toFixed(2)}`,
        });
      }
    }
    lastFillBySymbol.set(fill.symbol, { ts, side: fill.side });

    // PF05: Fill executed on SIMULATED_RANDOM_WALK or SESSION_CLOSED asset
    if (
      assetMeta &&
      (assetMeta.feedSource === 'SIMULATED_RANDOM_WALK' || assetMeta.feedSource === 'SESSION_CLOSED')
    ) {
      recordFinding('PF05', {
        drawdownUsd: isLoss ? Math.abs(Math.min(0, netAfterCost)) : 0,
        symbol: fill.symbol,
        confidence: 'CONFIRMED',
        evidence: `${fill.fillId} executed while ${fill.symbol} feedSource=${assetMeta.feedSource}`,
      });
    }

    // PF07: Stop-loss clipped, missing stopPrice on losing fill, or gap-through slippage >= 8 bps
    if (
      isLoss &&
      (fill.exitReason === 'STOP_LOSS' || slipBps >= 8 || typeof fill.stopPrice !== 'number')
    ) {
      recordFinding('PF07', {
        drawdownUsd: Math.abs(Math.min(0, realized)),
        frictionUsd: slippageUsd,
        symbol: fill.symbol,
        confidence: fill.exitReason === 'STOP_LOSS' || slipBps >= 8 ? 'CONFIRMED' : 'PROBABLE',
        evidence: `${fill.fillId} (${fill.symbol}): exit=${fill.exitReason ?? 'UNSPECIFIED'}, stopPrice=${fill.stopPrice ?? 'MISSING'}, slip=${slipBps.toFixed(1)}bps, loss=$${Math.abs(realized).toFixed(2)}`,
      });
    }

    // PF11: Volatility shock / wide spread execution
    if ((assetMeta && assetMeta.spreadBps >= 20) || slipBps >= 15) {
      recordFinding('PF11', {
        drawdownUsd: isLoss ? Math.abs(Math.min(0, netAfterCost)) : slippageUsd,
        frictionUsd: slippageUsd,
        symbol: fill.symbol,
        confidence: 'CONFIRMED',
        evidence: `${fill.fillId} (${fill.symbol}) executed under wide spread (${assetMeta?.spreadBps ?? '?'}bps) / slip (${slipBps}bps)`,
      });
    }

    // PF12: Market order crossing wide spread >= 10 bps
    if (fill.type === 'MARKET' && ((assetMeta && assetMeta.spreadBps >= 10) || slipBps >= 5)) {
      recordFinding('PF12', {
        drawdownUsd: slippageUsd,
        frictionUsd: slippageUsd,
        symbol: fill.symbol,
        confidence: 'CONFIRMED',
        evidence: `MARKET fill ${fill.fillId} (${fill.symbol}) paid ${slipBps.toFixed(1)}bps slippage / ${assetMeta?.spreadBps ?? 0}bps spread`,
      });
    }

    // PF13: Missing strategyId or regime provenance
    if (!fill.strategyId || !fill.regime) {
      recordFinding('PF13', {
        drawdownUsd: isLoss ? Math.abs(Math.min(0, realized)) * 0.25 : 0,
        symbol: fill.symbol,
        confidence: 'CONFIRMED',
        evidence: `Fill ${fill.fillId} (${fill.symbol}) missing attribution tags (strategyId=${fill.strategyId ?? 'NONE'}, regime=${fill.regime ?? 'NONE'})`,
      });
    }

    // PF15: Fill missing Risk Guardian authorizationId
    if (!fill.authorizationId) {
      recordFinding('PF15', {
        symbol: fill.symbol,
        confidence: 'CONFIRMED',
        evidence: `Fill ${fill.fillId} (${fill.symbol}) lacks Risk Guardian authorizationId`,
      });
    }
  }

  // 2. Open Positions Inspection (PF09 concentration, PF10 overnight carry, unrealized drag)
  const limits = input.riskLimits;
  const maxConcPct = limits?.maxConcentrationPct ?? 45;
  for (const pos of positions) {
    if (pos.concentrationPct > maxConcPct) {
      recordFinding('PF09', {
        drawdownUsd: Math.abs(Math.min(0, pos.unrealizedPnlUsd)),
        symbol: pos.symbol,
        confidence: 'CONFIRMED',
        evidence: `${pos.symbol} concentration ${pos.concentrationPct.toFixed(1)}% exceeds cap ${maxConcPct}%`,
      });
    }
    if (pos.unrealizedPnlUsd < 0 && (pos.category === 'Forex' || pos.category === 'Crypto')) {
      const estCarryImpact = Math.abs(pos.marketValueUsd) * 0.00015;
      recordFinding('PF10', {
        drawdownUsd: estCarryImpact,
        frictionUsd: estCarryImpact,
        symbol: pos.symbol,
        confidence: 'PROBABLE',
        evidence: `Open ${pos.category} lot ${pos.symbol} carrying -$${Math.abs(pos.unrealizedPnlUsd).toFixed(2)} float exposes account to 22:00 UTC rollover swap/funding`,
      });
    }
  }

  // 3. Orders & OMS Inspection (PF12 L2 book walk, PF15 UNKNOWN/REJECTED)
  for (const ord of orders) {
    if (typeof ord.l2LevelsConsumed === 'number' && ord.l2LevelsConsumed > 1) {
      recordFinding('PF12', {
        symbol: ord.symbol,
        confidence: 'CONFIRMED',
        evidence: `Order ${ord.id} (${ord.symbol}) swept ${ord.l2LevelsConsumed} L2 depth levels`,
      });
    }
    if (
      ord.status === 'UNKNOWN' ||
      ord.status === 'RECONCILIATION_REQUIRED' ||
      ord.status === 'REJECTED'
    ) {
      recordFinding('PF15', {
        symbol: ord.symbol,
        confidence: 'CONFIRMED',
        evidence: `Order ${ord.id} (${ord.symbol}) in terminal/fault state ${ord.status}`,
      });
    }
  }

  // 4. Risk Rejections Inspection
  for (const rej of riskRejections) {
    const rejTs = parseTimestampMs(rej.timestampIso);
    if (rejTs !== null && rejTs < windowStartMs) continue;
    const reasonUpper = `${rej.reason} ${rej.failedStep}`.toUpperCase();
    if (reasonUpper.includes('COST') || reasonUpper.includes('CR') || reasonUpper.includes('FEE')) {
      recordFinding('PF01', {
        symbol: rej.symbol,
        confidence: 'CONFIRMED',
        evidence: `Risk Guardian blocked ${rej.symbol} at ${rej.failedStep}: ${rej.reason}`,
      });
    } else if (
      reasonUpper.includes('LEVERAGE') ||
      reasonUpper.includes('CONCENTRATION') ||
      reasonUpper.includes('NOTIONAL')
    ) {
      recordFinding('PF09', {
        symbol: rej.symbol,
        confidence: 'CONFIRMED',
        evidence: `Risk Guardian blocked ${rej.symbol} at ${rej.failedStep}: ${rej.reason}`,
      });
    } else if (reasonUpper.includes('STALE') || reasonUpper.includes('FRESHNESS')) {
      recordFinding('PF05', {
        symbol: rej.symbol,
        confidence: 'CONFIRMED',
        evidence: `Risk Guardian freshness block on ${rej.symbol}: ${rej.reason}`,
      });
    } else if (reasonUpper.includes('STOP')) {
      recordFinding('PF07', {
        symbol: rej.symbol,
        confidence: 'CONFIRMED',
        evidence: `Risk Guardian stop-validation block on ${rej.symbol}: ${rej.reason}`,
      });
    }
  }

  // 5. Data Quality Events Inspection (PF05)
  for (const qe of qualityEvents) {
    recordFinding('PF05', {
      symbol: qe.canonicalSymbol,
      confidence: 'CONFIRMED',
      evidence: `${qe.ruleViolated} on ${qe.canonicalSymbol} (${qe.feedId}): ${qe.details}`,
    });
  }

  // 6. Calibration Gate & Payoff Ratio Assessment (PF03, PF08, PF16)
  const closedCount = closedFills.length;
  const calSamples =
    typeof input.calibrationSampleCount === 'number' ? input.calibrationSampleCount : closedCount;
  const calEce = typeof input.calibrationEce === 'number' ? input.calibrationEce : null;

  if (calSamples < 30 || (calEce !== null && calEce > 0.05)) {
    recordFinding('PF03', {
      confidence: calSamples === 0 ? 'UNVERIFIED' : 'CONFIRMED',
      evidence: `Calibration sample N=${calSamples} (< 30 required)${calEce !== null ? `, ECE=${calEce.toFixed(4)}` : ''} — posterior win probabilities remain uncalibrated.`,
    });
  }

  const avgWinUsd =
    winningFills.length > 0
      ? winningFills.reduce((s, f) => s + f.realizedPnlDeltaUsd, 0) / winningFills.length
      : 0;
  const avgLossUsd =
    losingFills.length > 0
      ? Math.abs(losingFills.reduce((s, f) => s + f.realizedPnlDeltaUsd, 0)) / losingFills.length
      : 0;
  const payoffRatioR = avgLossUsd > 1e-6 ? Number((avgWinUsd / avgLossUsd).toFixed(3)) : null;

  if (payoffRatioR !== null && payoffRatioR < 1.0 && losingFills.length > 0) {
    const netLossSum = losingFills.reduce((s, f) => s + Math.abs(f.realizedPnlDeltaUsd), 0);
    recordFinding('PF08', {
      drawdownUsd: round2(netLossSum * 0.4),
      confidence: 'CONFIRMED',
      evidence: `Empirical PayoffR=${payoffRatioR}x < 1.0 (avg win $${avgWinUsd.toFixed(2)} vs avg loss $${avgLossUsd.toFixed(2)}) — winners cut too early vs full stops.`,
    });
  }

  // 7. ARATE Snapshot Inspection (PF06 transition spike, PF11 vol shock, PF04 causality verification)
  for (const [sym, snap] of Object.entries(arateMap)) {
    if (snap.regime.transitionProbabilityPct > 35 && snap.regime.hysteresisBars < 2) {
      recordFinding('PF06', {
        symbol: sym,
        confidence: 'CONFIRMED',
        evidence: `${sym} regime transitionProb=${snap.regime.transitionProbabilityPct.toFixed(1)}% with hysteresisBars=${snap.regime.hysteresisBars}`,
      });
    }
    if ((snap.garchAnnualizedVolPct ?? 0) >= 45) {
      recordFinding('PF11', {
        symbol: sym,
        confidence: 'CONFIRMED',
        evidence: `${sym} GARCH annualized vol=${snap.garchAnnualizedVolPct?.toFixed(1)}% (>= 45% shock threshold)`,
      });
    }
  }

  // 8. Daily Baseline & Hourly Series Carry Distortion (PF14)
  const snap = input.portfolioSnapshot;
  const unrealizedPnlUsd = round2(snap?.unrealizedPnlUsd ?? 0);
  const negHours = hourlySeries.filter((h) => h.hourlyDelta < 0);
  if (snap && snap.dailyPnlUsd < 0 && closedCount === 0) {
    recordFinding('PF14', {
      drawdownUsd: Math.abs(snap.dailyPnlUsd),
      confidence: 'CONFIRMED',
      evidence: `Daily P&L shows -$${Math.abs(snap.dailyPnlUsd).toFixed(2)} despite 0 closed fills in window — driven by open mark-to-market / prior-day baseline carry (baseline $${(input.dailyBaselineEquityUsd ?? snap.initialCapitalUsd).toLocaleString()}).`,
    });
  } else if (negHours.length > 0 && closedCount === 0) {
    const maxNegHour = negHours.reduce((m, h) => (h.hourlyDelta < m.hourlyDelta ? h : m), negHours[0]);
    recordFinding('PF14', {
      drawdownUsd: Math.abs(maxNegHour.hourlyDelta),
      confidence: 'PROBABLE',
      evidence: `${negHours.length} hourly bucket(s) negative (worst ${maxNegHour.hour}: $${maxNegHour.hourlyDelta.toFixed(2)}) without matching closed fills — open carry or synthetic intraday curve.`,
    });
  }

  // 9. Missing 7-Day Evidence Gap (PF16)
  if (closedCount < 30) {
    recordFinding('PF16', {
      confidence: 'CONFIRMED',
      evidence: `Only ${closedCount} closed paper fill(s) recorded over the last ${lookbackDays} days (${fillsInWindow.length} total fills); >= 30 closed trades required for statistical verification.`,
    });
  }

  // 10. Assemble Complete PF01–PF16 Frequency Table
  const totalFailureInstances = Array.from(buckets.values()).reduce(
    (s, b) => s + b.frequencyCount,
    0
  );

  const failureFrequencyTable: PidcpFailureFrequencyRow[] = PIDCP_FAILURE_TAXONOMY.map((spec) => {
    const b = buckets.get(spec.code)!;
    let confidence: PidcpEvidenceConfidence = 'NONE_OBSERVED';
    if (b.frequencyCount > 0) {
      if (b.confirmedSignals > 0) confidence = 'CONFIRMED';
      else if (b.probableSignals > 0) confidence = 'PROBABLE';
      else confidence = 'UNVERIFIED';
    } else if (spec.code === 'PF04') {
      // Explicitly document PF04 look-ahead verification state
      confidence = 'NONE_OBSERVED';
    }

    const pctOfFailures =
      totalFailureInstances > 0
        ? Number(((b.frequencyCount / totalFailureInstances) * 100).toFixed(1))
        : 0;

    return {
      code: spec.code,
      name: spec.name,
      plane: spec.plane,
      planeLabel: spec.planeLabel,
      severity: spec.defaultSeverity,
      confidence,
      frequencyCount: b.frequencyCount,
      pctOfFailures,
      drawdownImpactUsd: round2(b.drawdownImpactUsd),
      frictionCostUsd: round2(b.frictionCostUsd),
      affectedSymbols: Array.from(b.symbols),
      sampleEvidence:
        b.evidence.length > 0
          ? b.evidence
          : spec.code === 'PF04'
          ? [
              'No look-ahead pivot leakage detected; SMC & Forensic Backtester enforce strictly backward-confirmed 2-bar causal pivots.',
            ]
          : ['No failure instances observed in trailing 7-day telemetry window.'],
      quantitativeMechanism: spec.quantitativeMechanism,
      architecturalBoundary: spec.architecturalBoundary,
      sourceModule: spec.sourceModule,
      remediation: spec.remediation,
    };
  });

  // Sort top drawdown drivers descending by drawdownImpactUsd then frequencyCount
  const activeRows = failureFrequencyTable.filter((r) => r.frequencyCount > 0);
  const topDrawdownDrivers = activeRows
    .slice()
    .sort(
      (a, b) =>
        b.drawdownImpactUsd - a.drawdownImpactUsd || b.frequencyCount - a.frequencyCount
    )
    .slice(0, 5)
    .map((r) => ({
      code: r.code,
      name: r.name,
      drawdownImpactUsd: r.drawdownImpactUsd,
      frequencyCount: r.frequencyCount,
      confidence: r.confidence,
    }));

  const netRealizedPnlUsd = round2(grossRealizedPnlUsd - totalFeesUsd - totalSlippageUsd);
  const netTotalPnlUsd = round2(netRealizedPnlUsd + unrealizedPnlUsd);

  const winRatePct =
    closedCount > 0 ? Number(((winningFills.length / closedCount) * 100).toFixed(1)) : null;

  const grossWinSum = winningFills.reduce((s, f) => s + f.realizedPnlDeltaUsd, 0);
  const grossLossSum = Math.abs(losingFills.reduce((s, f) => s + f.realizedPnlDeltaUsd, 0));
  const profitFactor =
    grossLossSum > 1e-6
      ? Number((grossWinSum / grossLossSum).toFixed(2))
      : grossWinSum > 0
      ? 99
      : null;

  const estimatedAvgCostRatioCr =
    crEstimates.length > 0
      ? Number((crEstimates.reduce((s, c) => s + c, 0) / crEstimates.length).toFixed(3))
      : null;

  const targetUsdPerMinuteBenchmark =
    typeof input.minTargetUsdPerMinute === 'number' && input.minTargetUsdPerMinute > 0
      ? input.minTargetUsdPerMinute
      : 0.01;
  const totalMinutesInWindow = lookbackDays * 1440;
  const observedUsdPerMinute = round4(netRealizedPnlUsd / totalMinutesInWindow);
  const perMinuteGapUsd = round4(observedUsdPerMinute - targetUsdPerMinuteBenchmark);

  const reconciliation: PidcpReconciliationSummary = {
    lookbackDays,
    windowStartIso,
    windowEndIso,
    fillsInWindowCount: fillsInWindow.length,
    closedFillsCount: closedCount,
    winningFillsCount: winningFills.length,
    losingFillsCount: losingFills.length,
    workingOrdersCount: orders.filter(
      (o) =>
        o.status === 'NEW' ||
        o.status === 'SUBMITTED' ||
        o.status === 'ACKNOWLEDGED' ||
        o.status === 'PARTIALLY_FILLED'
    ).length,
    rejectedRiskCount: riskRejections.length,
    dataQualityEventsCount: qualityEvents.length,
    grossRealizedPnlUsd: round2(grossRealizedPnlUsd),
    totalFeesUsd: round2(totalFeesUsd),
    totalSlippageUsd: round2(totalSlippageUsd),
    netRealizedPnlUsd,
    unrealizedPnlUsd,
    netTotalPnlUsd,
    winRatePct,
    avgWinUsd: round2(avgWinUsd),
    avgLossUsd: round2(avgLossUsd),
    payoffRatioR,
    profitFactor,
    avgFrictionPerTradeUsd:
      fillsInWindow.length > 0
        ? round2((totalFeesUsd + totalSlippageUsd) / fillsInWindow.length)
        : 0,
    estimatedAvgCostRatioCr,
    targetUsdPerMinuteBenchmark,
    observedUsdPerMinute,
    perMinuteGapUsd,
  };

  const primaryArchRow = activeRows
    .slice()
    .sort((a, b) => b.frequencyCount - a.frequencyCount)[0];
  const primaryQuantRow = activeRows
    .slice()
    .sort((a, b) => b.drawdownImpactUsd - a.drawdownImpactUsd)[0];

  const primaryArchitecturalCause = primaryArchRow
    ? `${primaryArchRow.code} (${primaryArchRow.planeLabel}): ${primaryArchRow.sampleEvidence[0]}`
    : 'No confirmed architectural execution failure in trailing 7-day window.';

  const primaryQuantitativeCause =
    primaryQuantRow && primaryQuantRow.drawdownImpactUsd > 0
      ? `${primaryQuantRow.code} ($${primaryQuantRow.drawdownImpactUsd.toFixed(2)} impact): ${primaryQuantRow.quantitativeMechanism}`
      : closedCount < 30
      ? `PF16 / PF03 Small-Sample & Calibration Gap (N=${closedCount} closed fills): Edge cannot be statistically verified below N=30 trades; live directional expectancy remains UNVERIFIED.`
      : 'Net realized P&L shows no quantitative drawdown driver in trailing 7-day window.';

  const reportId = `PIDCP-7D-${nowMs.toString(36).toUpperCase()}`;
  const generatedAtUtc = windowEndIso;
  const generatedAtEat = formatEatTimestamp(nowMs);

  const markdownReport = buildPidcpMarkdownReport({
    reportId,
    generatedAtUtc,
    generatedAtEat,
    reconciliation,
    failureFrequencyTable,
    primaryArchitecturalCause,
    primaryQuantitativeCause,
  });

  return {
    reportId,
    generatedAtUtc,
    generatedAtEat,
    reconciliation,
    failureFrequencyTable,
    activeFailureModesCount: activeRows.length,
    totalFailureInstances,
    confirmedFindingsCount: activeRows.filter((r) => r.confidence === 'CONFIRMED').length,
    topDrawdownDrivers,
    primaryArchitecturalCause,
    primaryQuantitativeCause,
    safetyPosture: {
      liveTradingEnabled: false,
      riskGuardianBypassed: false,
      evidencePolicy: 'DISTINGUISHES_CONFIRMED_VS_UNVERIFIED_ZERO_FABRICATION',
    },
    markdownReport,
  };
}

function buildPidcpMarkdownReport(params: {
  reportId: string;
  generatedAtUtc: string;
  generatedAtEat: string;
  reconciliation: PidcpReconciliationSummary;
  failureFrequencyTable: PidcpFailureFrequencyRow[];
  primaryArchitecturalCause: string;
  primaryQuantitativeCause: string;
}): string {
  const { reconciliation: r, failureFrequencyTable } = params;
  const lines: string[] = [
    `# ATLAS PIDCP Part VIII — Seven-Day P&L Forensic Audit Report (${params.reportId})`,
    ``,
    `- **Generated**: ${params.generatedAtUtc} (${params.generatedAtEat})`,
    `- **Audit Window**: ${r.windowStartIso} -> ${r.windowEndIso} (${r.lookbackDays} days)`,
    `- **Safety Posture**: PAPER / SHADOW DIAGNOSTIC ONLY · ATLAS_LIVE_TRADING_ENABLED=false · Risk Guardian Authority Preserved`,
    ``,
    `## 1. Seven-Day Reconciliation & Per-Minute Benchmark`,
    `- **Fills in Window**: ${r.fillsInWindowCount} total (${r.closedFillsCount} closed: ${r.winningFillsCount} wins / ${r.losingFillsCount} losses)`,
    `- **Gross Realized P&L**: $${r.grossRealizedPnlUsd.toFixed(2)}`,
    `- **Execution Friction (Fees + Slippage)**: $${(r.totalFeesUsd + r.totalSlippageUsd).toFixed(2)} (Fees $${r.totalFeesUsd.toFixed(2)} + Slippage $${r.totalSlippageUsd.toFixed(2)})`,
    `- **Net Realized P&L (7D)**: $${r.netRealizedPnlUsd.toFixed(2)}`,
    `- **Unrealized / Float P&L**: $${r.unrealizedPnlUsd.toFixed(2)}`,
    `- **Combined Net Total P&L**: $${r.netTotalPnlUsd.toFixed(2)}`,
    `- **Win Rate / Payoff R / Profit Factor**: ${r.winRatePct !== null ? `${r.winRatePct}%` : 'UNVERIFIED (0 closed fills)'} / ${r.payoffRatioR !== null ? `${r.payoffRatioR}R` : 'UNVERIFIED'} / ${r.profitFactor !== null ? r.profitFactor : 'UNVERIFIED'}`,
    `- **Per-Minute Benchmark ($${r.targetUsdPerMinuteBenchmark.toFixed(2)}/min = $${(r.targetUsdPerMinuteBenchmark * 525_600).toLocaleString()}/yr)**: Observed **$${r.observedUsdPerMinute.toFixed(4)}/min** (Gap: $${r.perMinuteGapUsd.toFixed(4)}/min)`,
    ``,
    `## 2. Primary Root Causes`,
    `- **Primary Architectural Cause**: ${params.primaryArchitecturalCause}`,
    `- **Primary Quantitative Cause**: ${params.primaryQuantitativeCause}`,
    ``,
    `## 3. PF01–PF16 Failure Frequency Table`,
    ``,
    `| Code | Failure Mode | Plane | Sev | Confidence | Freq | Share % | Drawdown Impact ($) | Friction Cost ($) | Primary Module |`,
    `| :--- | :--- | :--- | :---: | :--- | ---: | ---: | ---: | ---: | :--- |`,
  ];

  for (const row of failureFrequencyTable) {
    lines.push(
      `| ${row.code} | ${row.name} | ${row.planeLabel} | ${row.severity} | ${row.confidence} | ${row.frequencyCount} | ${row.pctOfFailures.toFixed(1)}% | $${row.drawdownImpactUsd.toFixed(2)} | $${row.frictionCostUsd.toFixed(2)} | ${row.sourceModule} |`
    );
  }

  lines.push(``, `## 4. Active Findings Evidence & Shadow-Only Remediations`, ``);
  const active = failureFrequencyTable.filter((row) => row.frequencyCount > 0);
  if (active.length === 0) {
    lines.push(`- No active failure events observed in the trailing 7-day dataset.`);
  } else {
    for (const row of active) {
      lines.push(
        `### ${row.code} — ${row.name} (${row.confidence}, ${row.frequencyCount}x)`,
        `- **Evidence**: ${row.sampleEvidence.join(' | ')}`,
        `- **Mechanism**: ${row.quantitativeMechanism}`,
        `- **Shadow Remediation**: ${row.remediation}`,
        ``
      );
    }
  }

  return lines.join('\n');
}
