// Pure Domain Layer — Zero I/O, Zero Fabricated Telemetry
import type { DeskTab } from '../types/atlas';
import type { EadiProvenanceTag } from '../components/ProvenanceBadge';

export type TelemetryConnectionStatus = 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
export type TelemetryOperationalState = 'NOMINAL' | 'DEGRADED' | 'GUARDED' | 'HALTED';
export type TelemetryFreshnessState =
  | 'LIVE'
  | 'STALE'
  | 'HISTORICAL'
  | 'SIMULATED'
  | 'UNAVAILABLE';

export interface UnifiedTelemetryMeta {
  sourceLabel: string;
  provenance: EadiProvenanceTag;
  lastUpdatedUtc: string | null;
  lastUpdatedEat: string | null;
  freshnessAgeSec: number | null;
  freshnessState: TelemetryFreshnessState;
  connectionStatus: TelemetryConnectionStatus;
  operationalState: TelemetryOperationalState;
  degradationReason: string | null;
}

export interface DeriveTelemetryMetaInput {
  sourceLabel?: string;
  feedSource?: string | null;
  lastUpdatedIso?: string | null;
  streamStatus: TelemetryConnectionStatus;
  killSwitchActive?: boolean;
  openDriftCount?: number;
  calibrationPassed?: boolean;
  dataHealthy?: boolean;
  loadError?: string | null;
  operatingMode?: 'RESEARCH' | 'REPLAY' | 'SHADOW' | 'PAPER' | 'ASSISTED';
  maxFreshnessSec?: number;
  nowMs?: number;
}

export function formatUtcAndEatCompact(iso: string | null | undefined): {
  utc: string | null;
  eat: string | null;
} {
  if (!iso) return { utc: null, eat: null };
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { utc: null, eat: null };
  const d = new Date(ms);
  const utc = `${d.toISOString().slice(11, 19)} UTC`;
  const eatMs = ms + 3 * 3600 * 1000;
  const eatIso = new Date(eatMs).toISOString();
  const eat = `${eatIso.slice(11, 19)} EAT`;
  return { utc, eat };
}

export function deriveUnifiedTelemetryMeta(input: DeriveTelemetryMetaInput): UnifiedTelemetryMeta {
  const nowMs = input.nowMs ?? Date.now();
  const maxFreshnessSec = input.maxFreshnessSec ?? 45;
  const parsedMs = input.lastUpdatedIso ? Date.parse(input.lastUpdatedIso) : NaN;
  const freshnessAgeSec = Number.isFinite(parsedMs)
    ? Math.max(0, Math.round((nowMs - parsedMs) / 1000))
    : null;

  const { utc, eat } = formatUtcAndEatCompact(input.lastUpdatedIso);
  const feed = (input.feedSource ?? '').toUpperCase();

  let provenance: EadiProvenanceTag = 'PAPER';
  if (input.loadError && !input.lastUpdatedIso) {
    provenance = 'UNAVAILABLE';
  } else if (feed === 'LIVE_PUBLIC_API') {
    provenance = 'LIVE';
  } else if (feed === 'HISTORICAL_DATASET') {
    provenance = 'HISTORICAL';
  } else if (feed.includes('SIMULATED')) {
    provenance = 'SIMULATED';
  } else if (feed === 'PAPER_FILLS_EMPIRICAL') {
    provenance = 'PAPER';
  } else if (input.operatingMode === 'SHADOW') {
    provenance = 'SHADOW';
  } else if (input.operatingMode === 'RESEARCH' || input.operatingMode === 'REPLAY') {
    provenance = 'HISTORICAL';
  }

  let freshnessState: TelemetryFreshnessState = 'LIVE';
  if (provenance === 'UNAVAILABLE' || input.streamStatus === 'OFFLINE') {
    freshnessState = 'UNAVAILABLE';
  } else if (provenance === 'HISTORICAL') {
    freshnessState = 'HISTORICAL';
  } else if (provenance === 'SIMULATED') {
    freshnessState = 'SIMULATED';
  } else if (freshnessAgeSec !== null && freshnessAgeSec > maxFreshnessSec) {
    freshnessState = 'STALE';
    if (provenance === 'LIVE') {
      provenance = 'STALE';
    }
  }

  const reasons: string[] = [];
  if (input.killSwitchActive) reasons.push('Kill switch latched');
  if (input.loadError) reasons.push(input.loadError);
  if (input.streamStatus === 'OFFLINE') reasons.push('Market stream offline');
  else if (input.streamStatus === 'RECONNECTING') reasons.push('Stream reconnecting');
  if (freshnessState === 'STALE') reasons.push(`Projection age ${freshnessAgeSec}s > ${maxFreshnessSec}s`);
  if (input.dataHealthy === false) reasons.push('Feed quality quarantine active');
  if ((input.openDriftCount ?? 0) > 0) reasons.push(`${input.openDriftCount} broker reconciliation drift`);
  if (input.calibrationPassed === false) reasons.push('Calibration gate guarded (ECE/N threshold)');

  let operationalState: TelemetryOperationalState = 'NOMINAL';
  if (input.killSwitchActive || input.streamStatus === 'OFFLINE') {
    operationalState = 'HALTED';
  } else if (
    Boolean(input.loadError) ||
    input.streamStatus === 'RECONNECTING' ||
    freshnessState === 'STALE' ||
    input.dataHealthy === false ||
    (input.openDriftCount ?? 0) > 0
  ) {
    operationalState = 'DEGRADED';
  } else if (input.calibrationPassed === false) {
    operationalState = 'GUARDED';
  }

  const resolvedSourceLabel =
    input.sourceLabel ||
    (feed === 'LIVE_PUBLIC_API'
      ? 'LIVE PUBLIC MARKET FEEDS'
      : feed === 'PAPER_FILLS_EMPIRICAL'
      ? 'EMPIRICAL PAPER FILL LEDGER'
      : feed === 'HISTORICAL_DATASET'
      ? 'HISTORICAL OHLCV STORE'
      : feed.includes('SIMULATED')
      ? 'SYNTHETIC FALLBACK STREAM'
      : 'SERVER TELEMETRY PROJECTION');

  return {
    sourceLabel: resolvedSourceLabel,
    provenance,
    lastUpdatedUtc: utc,
    lastUpdatedEat: eat,
    freshnessAgeSec,
    freshnessState,
    connectionStatus: input.streamStatus,
    operationalState,
    degradationReason: reasons.length > 0 ? reasons.join(' · ') : null,
  };
}

export type IntelligenceConditionCategory =
  | 'MARKET_REGIME_CHANGE'
  | 'VOLATILITY_TRANSITION'
  | 'STRATEGY_DETERIORATION'
  | 'CAPITAL_ALLOCATION_CHANGE'
  | 'MODEL_UNCERTAINTY'
  | 'RISK_GUARDIAN_DECISION'
  | 'DATA_FEED_INTERRUPTION'
  | 'BROKER_CONNECTIVITY'
  | 'CALIBRATION_STATUS'
  | 'SYSTEM_DEGRADATION';

export type ConditionSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'INFO';

export interface OperationalPriorityCondition {
  id: string;
  category: IntelligenceConditionCategory;
  group: 'MARKET_STRATEGY' | 'RISK_INFRA_MODEL';
  severity: ConditionSeverity;
  title: string;
  evidence: string;
  recommendedFocus: string;
  target: {
    tab: DeskTab;
    subViewKey?: string;
    actionLabel: string;
  };
}

export interface InterfaceIntelligenceInput {
  symbol: string;
  regime: string;
  structuralBreakActive: boolean;
  volBucket?: string | null;
  volatilityShockGuardActive: boolean;
  garchAnnualizedVolPct?: number | null;
  calibrationGatePassed: boolean;
  calibrationSampleSize: number;
  ece: number | null;
  maxFeatureDriftPsi: number;
  entropyBits?: number | null;
  streamStatus: TelemetryConnectionStatus;
  staleFeedsCount: number;
  sequenceContinuity?: string | null;
  disconnectedBrokersCount: number;
  brokerDriftCount: number;
  smsDegradedCount?: number;
  recentVetoesCount: number;
  passedGates: number;
  totalGates: number;
  varUtilizationPct: number;
  survivalState?: string | null;
  killSwitchState: string;
  openIncidentsCount: number;
  auditChainValid: boolean;
}

const SEVERITY_RANK: Record<ConditionSeverity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  INFO: 3,
};

export function evaluateInterfaceIntelligence(
  input: InterfaceIntelligenceInput
): OperationalPriorityCondition[] {
  const out: OperationalPriorityCondition[] = [];

  // 1. System Degradation & Recovery (Kill Switch / Incidents / Audit Integrity)
  if (input.killSwitchState !== 'ARMED' || input.openIncidentsCount > 0 || !input.auditChainValid) {
    const reasons: string[] = [];
    if (input.killSwitchState !== 'ARMED') reasons.push(`KillSwitch=${input.killSwitchState}`);
    if (input.openIncidentsCount > 0) reasons.push(`${input.openIncidentsCount} open incident(s)`);
    if (!input.auditChainValid) reasons.push('Audit hash chain fault');
    out.push({
      id: 'COND-SYS-DEGRADED',
      category: 'SYSTEM_DEGRADATION',
      group: 'RISK_INFRA_MODEL',
      severity: input.killSwitchState !== 'ARMED' || !input.auditChainValid ? 'CRITICAL' : 'HIGH',
      title:
        input.killSwitchState !== 'ARMED'
          ? 'Execution Halted — Recovery Review Required'
          : 'Unresolved System Incidents Active',
      evidence: reasons.join(' · '),
      recommendedFocus: 'Verify kill-switch recovery prechecks and acknowledge active incidents.',
      target: {
        tab: input.openIncidentsCount > 0 ? 'ALERT_CONSOLE' : 'RISK_CAPITAL',
        subViewKey: input.openIncidentsCount > 0 ? undefined : 'KILL_SWITCH',
        actionLabel: input.openIncidentsCount > 0 ? 'Inspect Incidents' : 'Kill Switch Panel',
      },
    });
  }

  // 2. Data-Feed Interruptions & Sequence Quarantines
  if (
    input.streamStatus !== 'CONNECTED' ||
    input.staleFeedsCount > 0 ||
    input.sequenceContinuity === 'QUARANTINED_GAP'
  ) {
    out.push({
      id: 'COND-FEED-INTERRUPT',
      category: 'DATA_FEED_INTERRUPTION',
      group: 'RISK_INFRA_MODEL',
      severity: input.streamStatus === 'OFFLINE' ? 'CRITICAL' : 'HIGH',
      title: 'Market Data Continuity Degraded',
      evidence: `Stream=${input.streamStatus} · Non-live/Stale=${input.staleFeedsCount} · Seq=${input.sequenceContinuity ?? 'CONTINUOUS'}`,
      recommendedFocus: 'Inspect S1-S5 feed freshness gate and reconnect degraded venue feeds.',
      target: {
        tab: 'INSTRUMENT_MASTER',
        subViewKey: 'FEEDS',
        actionLabel: 'Data Plane Feeds',
      },
    });
  }

  // 3. Broker Connectivity & Reconciliation Drift
  if (input.disconnectedBrokersCount > 0 || input.brokerDriftCount > 0) {
    out.push({
      id: 'COND-BROKER-DRIFT',
      category: 'BROKER_CONNECTIVITY',
      group: 'RISK_INFRA_MODEL',
      severity: input.brokerDriftCount > 0 ? 'HIGH' : 'MEDIUM',
      title:
        input.brokerDriftCount > 0
          ? 'Broker Position Reconciliation Drift Detected'
          : 'External Broker Session Disconnected',
      evidence: `Drift=${input.brokerDriftCount} · Disconnected=${input.disconnectedBrokersCount}`,
      recommendedFocus: 'Run broker reconciliation sweep before authorizing further dispatch.',
      target: {
        tab: 'BROKER_DASHBOARD',
        subViewKey: 'RECONCILIATION',
        actionLabel: 'Reconcile Brokers',
      },
    });
  }

  // 4. Risk Guardian Decisions & Gate Vetoes
  if (input.recentVetoesCount > 0 || input.passedGates < input.totalGates) {
    out.push({
      id: 'COND-RISK-DECISION',
      category: 'RISK_GUARDIAN_DECISION',
      group: 'RISK_INFRA_MODEL',
      severity: input.passedGates < input.totalGates ? 'HIGH' : 'MEDIUM',
      title:
        input.passedGates < input.totalGates
          ? `Risk Guardian Gate Restriction (${input.passedGates}/${input.totalGates})`
          : `Recent Order Vetoes (${input.recentVetoesCount})`,
      evidence: `Gates ${input.passedGates}/${input.totalGates} · Vetoes=${input.recentVetoesCount}`,
      recommendedFocus: 'Inspect G1-G5 gate constraints and deterministic authorization rejections.',
      target: {
        tab: 'RISK_CAPITAL',
        subViewKey: 'GRANTS',
        actionLabel: 'Risk Guardian Ledger',
      },
    });
  }

  // 5. Volatility Transitions & Shock Guard
  if (
    input.volatilityShockGuardActive ||
    input.volBucket === 'V3_SHOCK_VOL' ||
    (input.garchAnnualizedVolPct ?? 0) >= 45
  ) {
    out.push({
      id: 'COND-VOL-TRANSITION',
      category: 'VOLATILITY_TRANSITION',
      group: 'MARKET_STRATEGY',
      severity: input.volatilityShockGuardActive ? 'HIGH' : 'MEDIUM',
      title: `${input.symbol} High-Volatility Regime Transition`,
      evidence: `VolBucket=${input.volBucket ?? 'ELEVATED'} · GARCH=${(input.garchAnnualizedVolPct ?? 0).toFixed(1)}%`,
      recommendedFocus: 'Review ATR stop spacing and survival leverage compression rules.',
      target: {
        tab: 'RISK_CAPITAL',
        subViewKey: 'VOL_SHOCK',
        actionLabel: 'Vol Shock Guard',
      },
    });
  }

  // 6. Capital Allocation / Exposure Survival Transitions
  if (
    (input.survivalState && input.survivalState !== 'NORMAL') ||
    input.varUtilizationPct >= 75
  ) {
    out.push({
      id: 'COND-CAPITAL-ALLOC',
      category: 'CAPITAL_ALLOCATION_CHANGE',
      group: 'MARKET_STRATEGY',
      severity: input.varUtilizationPct >= 90 ? 'HIGH' : 'MEDIUM',
      title: 'Capital & Risk Budget Utilization Elevated',
      evidence: `Survival=${input.survivalState ?? 'NORMAL'} · VaR99=${input.varUtilizationPct.toFixed(1)}%`,
      recommendedFocus: 'Inspect Kelly sizing vs allocated risk and hierarchical CEI exposure caps.',
      target: {
        tab: 'RISK_CAPITAL',
        subViewKey: 'CEI_BUCKETS',
        actionLabel: 'CEI Risk Budget',
      },
    });
  }

  // 7. Calibration & Validation Status
  if (!input.calibrationGatePassed || input.calibrationSampleSize < 30 || (input.ece !== null && input.ece > 0.05)) {
    out.push({
      id: 'COND-CALIBRATION-STATUS',
      category: 'CALIBRATION_STATUS',
      group: 'RISK_INFRA_MODEL',
      severity: 'HIGH',
      title: 'Empirical Calibration Gate Guarded — Posteriors Withheld',
      evidence: `N=${input.calibrationSampleSize}/30 · ECE=${input.ece !== null ? input.ece.toFixed(4) : '—'}`,
      recommendedFocus: 'Accumulate N >= 30 calibrated OOS samples with ECE <= 0.05 before promotion.',
      target: {
        tab: 'QUANTITATIVE_RESEARCH',
        subViewKey: 'STAT_VALIDATION',
        actionLabel: 'Stat Validation',
      },
    });
  }

  // 8. Model Uncertainty & PSI Feature Drift
  if (input.maxFeatureDriftPsi > 0.25 || (input.entropyBits !== null && (input.entropyBits ?? 0) >= 2.0)) {
    out.push({
      id: 'COND-MODEL-UNCERTAINTY',
      category: 'MODEL_UNCERTAINTY',
      group: 'MARKET_STRATEGY',
      severity: input.maxFeatureDriftPsi > 0.25 ? 'HIGH' : 'INFO',
      title:
        input.maxFeatureDriftPsi > 0.25
          ? 'Feature Drift PSI Threshold Breached'
          : 'Elevated Posterior Hypothesis Entropy',
      evidence: `MaxPSI=${input.maxFeatureDriftPsi.toFixed(3)} · Entropy=${(input.entropyBits ?? 0).toFixed(2)} bits`,
      recommendedFocus: 'Inspect hypothesis separation and feature drift diagnostics.',
      target: {
        tab: 'AI_INTELLIGENCE',
        subViewKey: 'QUANT_CORE',
        actionLabel: 'Model & Drift Core',
      },
    });
  }

  // 9. Strategy Performance Deterioration (SMS)
  if ((input.smsDegradedCount ?? 0) > 0) {
    out.push({
      id: 'COND-STRATEGY-SMS',
      category: 'STRATEGY_DETERIORATION',
      group: 'MARKET_STRATEGY',
      severity: 'MEDIUM',
      title: 'Strategy Monitoring Service (SMS) Drift / Decay Alert',
      evidence: `${input.smsDegradedCount} strategy(ies) in reduced sizing or paused state`,
      recommendedFocus: 'Inspect rolling expectancy, win-rate divergence, and auto-throttle posture.',
      target: {
        tab: 'SMS_MONITOR',
        actionLabel: 'SMS Monitor',
      },
    });
  }

  // 10. Structural Regime Change
  if (input.structuralBreakActive) {
    out.push({
      id: 'COND-REGIME-BREAK',
      category: 'MARKET_REGIME_CHANGE',
      group: 'MARKET_STRATEGY',
      severity: 'INFO',
      title: `${input.symbol} Structural Break / Regime Shift (${input.regime})`,
      evidence: `Active regime=${input.regime} · Causal BOS/CHoCH detected`,
      recommendedFocus: 'Verify liquidity alignment and dealing range before staging new setups.',
      target: {
        tab: 'ARATE_ENGINE',
        subViewKey: 'SMC_STRUCTURE',
        actionLabel: 'Structure & Regime',
      },
    });
  }

  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

/**
 * Canonical cross-workspace resolution targets for every `subViewKey` across ATLAS-100.
 * Used by both App navigation and the automated 100-dashboard integration audit test.
 */
export const SUPPORTED_SUBVIEWS_BY_TAB: Record<DeskTab, readonly string[]> = {
  COMMAND_CENTRE: [
    'ALL',
    'CAPITAL_TREASURY',
    'MARKET_ANALYTICS',
    'RISK_AUTOPILOT',
    'AACI_EVENTS',
    'DASHBOARDS_100',
    'FINANCIAL_LEDGER',
    'CAPITAL_SURVIVAL_CEI',
    'RISK_AND_GATES',
    'AI_SUPERVISOR',
    'EVENT_STREAM',
    'MATHEMATICAL_INTELLIGENCE',
    'STRATEGY_INTELLIGENCE',
    'MARKET_STRUCTURE_SOI',
  ],
  SYSTEM_ADMIN: ['GOVERNANCE', 'AUTONOMY_MAS', 'READINESS', 'ACCESS_FLAGS', 'AUDIT_SAGA', 'CAPABILITY_REGISTRY'],
  MARKET_HEATMAP: ['ALL', 'SESSION_STATUS'],
  MARKET_OBSERVATORY: ['CHART', 'ORDERBOOK', 'TAPE'],
  ARATE_ENGINE: ['OVERVIEW', 'STRUCTURE', 'SMC_STRUCTURE', 'AUCTION_PROFILE', 'SOI_IBFI'],
  INSTRUMENT_MASTER: ['MASTER', 'FEEDS', 'QUALITY_COLLAR'],
  RISK_CAPITAL: [
    'GUARDRAILS',
    'CAPITAL_TREASURY',
    'SURVIVAL_CEI_GATES',
    'EVENT_CALENDAR',
    'KILL_SWITCH',
    'RG_SUBSYSTEMS',
    'DECISION_TAXONOMY',
    'COMMANDS',
    'GRANTS',
    'VAR_ENVELOPE',
    'HOURLY_PNL',
    'CEI_BUCKETS',
    'KELLY_SIZING',
    'CONCENTRATION',
    'STOP_GEOMETRY',
    'VOL_SHOCK',
    'CONTINUOUS_MONITOR',
  ],
  AI_INTELLIGENCE: [
    'DOCTRINE_DOSSIER',
    'CIEE_DOSSIER',
    'LIQUIDITY_AUCTION',
    'INTEL_PILLARS',
    'PROVENANCE_REGISTRY',
    'QUANT_CORE',
    'MICROSTRUCTURE',
    'MULTI_AGENT',
    'SUPERVISORY_AACI',
    'GEMINI_RESEARCH',
    'COGNITIVE_LINEAGE',
    'MLOPS_REGISTRY',
  ],
  STRATEGY_LAB: [
    'BACKTEST_EQUITY',
    'CANDIDATE_QUEUE',
    'PORTFOLIOS_VALIDATION',
    'DUAL_LANE_ENGINES',
    'DUAL_LANE',
    'FORENSIC_AUDIT',
    'MONTE_CARLO',
    'SENSITIVITY_GRID',
    'EXPERIMENT_LEDGER',
    'ATTRIBUTION',
  ],
  QUANTITATIVE_RESEARCH: [
    'OVERVIEW',
    'MARKET_DATA',
    'MA_LAB',
    'REGIME_INTEL',
    'HEDGING_BASKET',
    'STAT_VALIDATION',
    'MONTE_CARLO',
    'COST_WATERFALL',
    'RISK_RESEARCH',
    'STRATEGY_COMPARE',
    'EXPERIMENT_REGISTRY',
    'RESEARCH_REPORTS',
    'HISTORICAL_FORECAST',
    'ALGORITHMS_CROSSWALK',
  ],
  EXECUTION_DESK: ['POSITIONS', 'WORKING_ORDERS', 'FILL_LEDGER', 'ORDER_FSM', 'LATENCY'],
  BROKER_DASHBOARD: ['ALL', 'VAULT_BOUNDARY', 'RECONCILIATION', 'FXPRO_MT5'],
  PNL_FORENSICS: [
    'PF01', 'PF02', 'PF03', 'PF04', 'PF05', 'PF06', 'PF07', 'PF08',
    'PF09', 'PF10', 'PF11', 'PF12', 'PF13', 'PF14', 'PF15', 'PF16',
  ],
  AUDIT_GOVERNANCE: ['OVERVIEW', 'EVENT_CHAIN'],
  SAGA_SEQUENCE: [],
  URA_LEDGER: [],
  SMS_MONITOR: [],
  CLOUD_AUTONOMY: [],
  CODEBASE_DDD: [],
  ALERT_CONSOLE: [],
  TOPOLOGY: [],
  SHARED_COLLAB: [],
  VERIFICATION_CENTER: [],
};
