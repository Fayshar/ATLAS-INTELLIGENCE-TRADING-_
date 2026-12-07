// Pure Domain Layer — Strategy Monitoring System (SMS)
// 5 SMS Layers, 9 Monitoring Dimensions, 5 Health Assessment Dimensions, 7 Drift Detectors.
// Strictly separates 5 independent axes:
//   1. LifecycleStatus | 2. HealthStatus | 3. EvidenceStatus | 4. RiskEligibility | 5. ExecutionAuthority
// Zero silent zero-substitution on PSI or missing ValidationReports.

import { sha256Hex } from './auditChain.ts';
import { evaluateGmosSessionWindow } from './gmosCalendar.ts';
import { computePsi, type StatisticalValidationReport } from './tradingIntelligence.ts';
import type { HmmVolRegimeBucket } from './quantAnalytics.ts';

export type SmsLayerId =
  | 'SIGNAL_QUALITY'
  | 'EXECUTION_COST'
  | 'STATISTICAL_STABILITY'
  | 'CONCEPT_REGIME'
  | 'DATA_OPERATIONAL';

export type MonitoringDimensionName =
  | 'Strategy performance'
  | 'Market compatibility'
  | 'Signal quality'
  | 'Risk behaviour'
  | 'Execution quality'
  | 'Statistical stability'
  | 'Concept health'
  | 'Data integrity'
  | 'Operational health';

export type HealthAssessmentDimension =
  | 'EDGE_PERSISTENCE'
  | 'REGIME_ALIGNMENT'
  | 'COST_DRAG_CONTROL'
  | 'STATISTICAL_CALIBRATION'
  | 'INFRASTRUCTURE_LIVENESS';

export type DriftDetectorId =
  | 'CONCEPT'
  | 'MARKET_REGIME'
  | 'STATISTICAL'
  | 'PARAMETER'
  | 'EXECUTION'
  | 'DATA'
  | 'OPERATIONAL';

export type StrategyLifecycleStatus =
  | 'DRAFT'
  | 'RESEARCH'
  | 'BACKTESTING'
  | 'VALIDATION'
  | 'PAPER_TRADING'
  | 'APPROVED'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'RETIRED';

export type StrategyHealthStatus =
  | 'HEALTHY_VERIFIED'
  | 'HEALTHY_PROVISIONAL'
  | 'HEALTHY'
  | 'DEGRADED'
  | 'WARNING'
  | 'CRITICAL'
  | 'HALTED'
  | 'INSUFFICIENT_DATA'
  | 'UNVERIFIED'
  | 'UNAVAILABLE';

export type StrategyEvidenceStatus =
  | 'VERIFIED_EVIDENCE'
  | 'PROVISIONAL_EVIDENCE'
  | 'INSUFFICIENT_EVIDENCE'
  | 'UNVERIFIED_EVIDENCE'
  | 'CORRUPTED_INPUT';

export type StrategyRiskEligibility =
  | 'ELIGIBLE'
  | 'PAPER_ONLY'
  | 'RESTRICTED'
  | 'BLOCKED';

export type StrategyExecutionAuthority =
  | 'SHADOW_PAPER_ONLY'
  | 'REVALIDATION_REQUIRED'
  | 'SUSPENDED_HALT';

export type PsiComputationState =
  | 'COMPUTED_VALID'
  | 'NOT_COMPUTED'
  | 'INSUFFICIENT_SAMPLE'
  | 'INVALID_INPUT'
  | 'REFERENCE_MISSING';

export type DriftComputationState =
  | 'NO_DRIFT_DETECTED'
  | 'DRIFT_DETECTED'
  | 'DRIFT_NOT_COMPUTED'
  | 'INSUFFICIENT_SAMPLE'
  | 'INVALID_INPUT';

export type MonitoringRecommendation =
  | 'CONTINUE'
  | 'INCREASE_MONITORING'
  | 'REVIEW'
  | 'RESTRICT'
  | 'SUSPEND'
  | 'REVALIDATE'
  | 'INSUFFICIENT_EVIDENCE'
  | 'RETIRE';

export interface SmsDimensionReading {
  dimension: MonitoringDimensionName;
  layer: SmsLayerId;
  score: number; // 0..100
  status: StrategyHealthStatus;
  detail: string;
}

export interface SmsDriftDetectorResult {
  detector: DriftDetectorId;
  layer: SmsLayerId;
  severity: 'NOMINAL' | 'ELEVATED' | 'BREACHED' | 'NOT_COMPUTED';
  computationState: DriftComputationState;
  metricValue: number | null;
  thresholdValue: number;
  triggered: boolean;
  explanation: string;
}

export interface StrategyMonitoringReport {
  reportId: string;
  evaluatedAtIso: string;
  strategyId: string;
  strategyName: string;
  symbol: string;
  assetClass: string;
  lifecycleStatus: StrategyLifecycleStatus;
  healthStatus: StrategyHealthStatus;
  evidenceStatus: StrategyEvidenceStatus;
  riskEligibility: StrategyRiskEligibility;
  executionAuthority: StrategyExecutionAuthority;
  psi: number | null;
  psiState: PsiComputationState;
  recommendation: MonitoringRecommendation;
  overallHealthScore: number;
  dimensions: SmsDimensionReading[];
  healthAssessment5D: Array<{
    dimension: HealthAssessmentDimension;
    score: number;
    passed: boolean;
  }>;
  driftDetectors: SmsDriftDetectorResult[];
  triggeredDriftCount: number;
  summaryReason: string;
}

export interface EvaluateSmsInput {
  strategyId: string;
  strategyName: string;
  symbol: string;
  assetClass: string;
  lifecycleStatus: StrategyLifecycleStatus;
  realizedSharpe?: number | null;
  expectedSharpe?: number | null;
  maxDrawdownPct?: number | null;
  drawdownLimitPct?: number;
  recentSlippageBps?: number | null;
  modeledSlippageBps?: number;
  recentCostRatio?: number | null;
  winRatePct?: number | null;
  tradeSampleCount?: number;
  volBucket?: HmmVolRegimeBucket;
  dataStaleMs?: number | null;
  feedConnected?: boolean;
  quarantinedTicks?: number;
  validationReport?: StatisticalValidationReport | null;
  baselineReturns?: number[];
  liveReturns?: number[];
  liveTradingUnlocked?: boolean;
  utcMs?: number;
}

export function evaluateStrategyMonitoringReport(
  input: EvaluateSmsInput
): StrategyMonitoringReport {
  const nowMs = input.utcMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tradeCount =
    typeof input.tradeSampleCount === 'number' && Number.isFinite(input.tradeSampleCount)
      ? Math.max(0, Math.floor(input.tradeSampleCount))
      : 0;
  const gmos = evaluateGmosSessionWindow({
    utcMs: nowMs,
    assetClass: input.assetClass,
    symbol: input.symbol,
  });

  // 1. Concept / Sharpe Drift (fail closed on NaN; honest null on missing sample)
  const expectedSharpe =
    typeof input.expectedSharpe === 'number' && Number.isFinite(input.expectedSharpe)
      ? input.expectedSharpe
      : 1.4;
  const sharpeInvalid =
    (input.expectedSharpe !== undefined &&
      input.expectedSharpe !== null &&
      !Number.isFinite(input.expectedSharpe)) ||
    (input.realizedSharpe !== undefined &&
      input.realizedSharpe !== null &&
      !Number.isFinite(input.realizedSharpe));
  const realizedSharpe =
    typeof input.realizedSharpe === 'number' && Number.isFinite(input.realizedSharpe)
      ? input.realizedSharpe
      : null;
  const sharpeDelta = realizedSharpe !== null ? expectedSharpe - realizedSharpe : null;
  const conceptTriggered =
    sharpeInvalid || (sharpeDelta !== null && sharpeDelta > 0.75);
  const conceptState: DriftComputationState = sharpeInvalid
    ? 'INVALID_INPUT'
    : realizedSharpe === null
    ? 'INSUFFICIENT_SAMPLE'
    : conceptTriggered
    ? 'DRIFT_DETECTED'
    : 'NO_DRIFT_DETECTED';

  // 2. Market Regime Drift
  const regimeTriggered = input.volBucket === 'V3_SHOCK_VOL' || !gmos.tradeableNow;

  // 3. Statistical Drift (PSI — NEVER substitute 0.000 when missing!)
  let psi: number | null = null;
  let psiState: PsiComputationState = 'REFERENCE_MISSING';
  let statInvalid = false;

  const hasBaseline = Array.isArray(input.baselineReturns);
  const hasLive = Array.isArray(input.liveReturns);
  if (hasBaseline || hasLive) {
    if (!hasBaseline || !hasLive) {
      psiState = 'REFERENCE_MISSING';
    } else if (
      input.baselineReturns!.some((v) => !Number.isFinite(v)) ||
      input.liveReturns!.some((v) => !Number.isFinite(v))
    ) {
      psiState = 'INVALID_INPUT';
      statInvalid = true;
    } else if (input.baselineReturns!.length < 10 || input.liveReturns!.length < 10) {
      psiState = 'INSUFFICIENT_SAMPLE';
    } else {
      const computedPsi = computePsi(input.baselineReturns!, input.liveReturns!).psi;
      if (!Number.isFinite(computedPsi)) {
        psiState = 'INVALID_INPUT';
        statInvalid = true;
      } else {
        psi = Number(computedPsi.toFixed(4));
        psiState = 'COMPUTED_VALID';
      }
    }
  }

  const valEce =
    input.validationReport && Number.isFinite(input.validationReport.ece)
      ? input.validationReport.ece
      : null;
  if (input.validationReport != null && valEce === null) {
    statInvalid = true;
    psiState = 'INVALID_INPUT';
  }
  const statTriggered =
    statInvalid || (psi !== null && psi > 0.25) || (valEce !== null && valEce > 0.05);
  const statComputationState: DriftComputationState = statInvalid
    ? 'INVALID_INPUT'
    : psi === null && valEce === null
    ? psiState === 'INSUFFICIENT_SAMPLE'
      ? 'INSUFFICIENT_SAMPLE'
      : 'DRIFT_NOT_COMPUTED'
    : statTriggered
    ? 'DRIFT_DETECTED'
    : 'NO_DRIFT_DETECTED';

  // 4. Parameter & Drawdown Drift
  const ddInvalid =
    (input.maxDrawdownPct !== undefined &&
      input.maxDrawdownPct !== null &&
      !Number.isFinite(input.maxDrawdownPct)) ||
    (input.drawdownLimitPct !== undefined &&
      (!Number.isFinite(input.drawdownLimitPct) || input.drawdownLimitPct <= 0));
  const ddHasMeasurement =
    typeof input.maxDrawdownPct === 'number' && Number.isFinite(input.maxDrawdownPct);
  const ddPct = ddHasMeasurement ? Math.max(0, input.maxDrawdownPct!) : 0;
  const ddLimit =
    typeof input.drawdownLimitPct === 'number' &&
    Number.isFinite(input.drawdownLimitPct) &&
    input.drawdownLimitPct > 0
      ? input.drawdownLimitPct
      : 12.0;

  const costRatioInvalid =
    input.recentCostRatio !== undefined &&
    input.recentCostRatio !== null &&
    !Number.isFinite(input.recentCostRatio);
  const costRatioMeasured =
    typeof input.recentCostRatio === 'number' && Number.isFinite(input.recentCostRatio);
  const costRatio = costRatioMeasured ? input.recentCostRatio! : 0;

  const ddBreached = ddInvalid || ddPct > ddLimit;
  const paramTriggered =
    ddInvalid || costRatioInvalid || ddPct > ddLimit * 0.75 || costRatio > 0.1;

  // 5. Execution Slippage Drift (do NOT fabricate 1.00x if no fills & no slippage supplied)
  const slipInvalid =
    (input.modeledSlippageBps !== undefined && !Number.isFinite(input.modeledSlippageBps)) ||
    (input.recentSlippageBps !== undefined &&
      input.recentSlippageBps !== null &&
      !Number.isFinite(input.recentSlippageBps));
  const modeledSlip = Math.max(
    0.5,
    typeof input.modeledSlippageBps === 'number' && Number.isFinite(input.modeledSlippageBps)
      ? input.modeledSlippageBps
      : 2.0
  );
  const recentSlipSupplied =
    typeof input.recentSlippageBps === 'number' && Number.isFinite(input.recentSlippageBps);
  const slipRatio: number | null = slipInvalid
    ? 9.99
    : recentSlipSupplied
    ? Number((input.recentSlippageBps! / modeledSlip).toFixed(2))
    : null;
  const execTriggered = slipInvalid || (slipRatio !== null && slipRatio > 1.75);
  const execComputationState: DriftComputationState = slipInvalid
    ? 'INVALID_INPUT'
    : slipRatio === null
    ? 'DRIFT_NOT_COMPUTED'
    : execTriggered
    ? 'DRIFT_DETECTED'
    : 'NO_DRIFT_DETECTED';

  // 6. Data Integrity
  const dataInvalid =
    (input.dataStaleMs !== undefined &&
      input.dataStaleMs !== null &&
      !Number.isFinite(input.dataStaleMs)) ||
    (input.quarantinedTicks !== undefined && !Number.isFinite(input.quarantinedTicks));
  const dataStaleMeasured =
    typeof input.dataStaleMs === 'number' && Number.isFinite(input.dataStaleMs);
  const dataStaleMs = dataStaleMeasured ? Math.max(0, input.dataStaleMs!) : null;
  const quarantined =
    typeof input.quarantinedTicks === 'number' && Number.isFinite(input.quarantinedTicks)
      ? Math.max(0, input.quarantinedTicks)
      : 0;
  const dataTriggered =
    dataInvalid || (dataStaleMs !== null && dataStaleMs > 5000) || quarantined > 25;

  // 7. Operational Health
  const feedConnected = input.feedConnected !== false;
  const opTriggered = !feedConnected;

  const driftDetectors: SmsDriftDetectorResult[] = [
    {
      detector: 'CONCEPT',
      layer: 'CONCEPT_REGIME',
      severity: sharpeInvalid
        ? 'BREACHED'
        : realizedSharpe === null
        ? 'NOT_COMPUTED'
        : conceptTriggered
        ? 'BREACHED'
        : sharpeDelta !== null && sharpeDelta > 0.35
        ? 'ELEVATED'
        : 'NOMINAL',
      computationState: conceptState,
      metricValue: sharpeDelta !== null ? Number(sharpeDelta.toFixed(2)) : null,
      thresholdValue: 0.75,
      triggered: conceptTriggered,
      explanation: sharpeInvalid
        ? 'Non-finite Sharpe telemetry detected (fail-closed)'
        : sharpeDelta === null
        ? `Concept drift not computed (realized Sharpe requires live/paper window; N=${tradeCount})`
        : conceptTriggered
        ? `Sharpe decay Δ=${sharpeDelta.toFixed(2)} exceeds 0.75 threshold`
        : `Alpha decay within tolerance (Δ=${sharpeDelta.toFixed(2)})`,
    },
    {
      detector: 'MARKET_REGIME',
      layer: 'CONCEPT_REGIME',
      severity:
        input.volBucket === 'V3_SHOCK_VOL'
          ? 'BREACHED'
          : !gmos.tradeableNow
          ? 'ELEVATED'
          : 'NOMINAL',
      computationState: regimeTriggered ? 'DRIFT_DETECTED' : 'NO_DRIFT_DETECTED',
      metricValue: input.volBucket === 'V3_SHOCK_VOL' ? 3 : gmos.tradeableNow ? 1 : 2,
      thresholdValue: 2,
      triggered: regimeTriggered,
      explanation:
        input.volBucket === 'V3_SHOCK_VOL'
          ? 'HMM Shock Vol (V3) detected'
          : gmos.reasons[0] ?? 'GMOS UMSA session nominal',
    },
    {
      detector: 'STATISTICAL',
      layer: 'STATISTICAL_STABILITY',
      severity: statTriggered
        ? 'BREACHED'
        : psi === null && valEce === null
        ? 'NOT_COMPUTED'
        : psi !== null && psi > 0.1
        ? 'ELEVATED'
        : 'NOMINAL',
      computationState: statComputationState,
      metricValue: psi !== null ? Number(psi.toFixed(3)) : null,
      thresholdValue: 0.25,
      triggered: statTriggered,
      explanation:
        psiState === 'INVALID_INPUT'
          ? 'Statistical drift input invalid (non-finite distribution or ECE)'
          : psi !== null
          ? `PSI=${psi.toFixed(3)}${valEce !== null ? `, ECE=${valEce.toFixed(3)}` : ''}`
          : `${psiState === 'INSUFFICIENT_SAMPLE' ? 'PSI insufficient sample (<10)' : 'PSI reference distribution missing'}${
              valEce !== null ? ` · ECE=${valEce.toFixed(3)}` : ' · No ValidationReport'
            }`,
    },
    {
      detector: 'PARAMETER',
      layer: 'SIGNAL_QUALITY',
      severity: paramTriggered
        ? 'BREACHED'
        : !ddHasMeasurement && tradeCount === 0
        ? 'NOT_COMPUTED'
        : ddPct > ddLimit * 0.5
        ? 'ELEVATED'
        : 'NOMINAL',
      computationState: ddInvalid || costRatioInvalid
        ? 'INVALID_INPUT'
        : !ddHasMeasurement && tradeCount === 0
        ? 'INSUFFICIENT_SAMPLE'
        : paramTriggered
        ? 'DRIFT_DETECTED'
        : 'NO_DRIFT_DETECTED',
      metricValue: ddHasMeasurement || tradeCount > 0 ? Number(ddPct.toFixed(2)) : null,
      thresholdValue: Number((ddLimit * 0.75).toFixed(2)),
      triggered: paramTriggered,
      explanation:
        !ddHasMeasurement && tradeCount === 0
          ? 'Realized drawdown pending first paper/shadow trades'
          : `Drawdown ${ddPct.toFixed(2)}% vs ${(ddLimit * 0.75).toFixed(1)}% caution band`,
    },
    {
      detector: 'EXECUTION',
      layer: 'EXECUTION_COST',
      severity: execTriggered
        ? 'BREACHED'
        : slipRatio === null
        ? 'NOT_COMPUTED'
        : slipRatio > 1.3
        ? 'ELEVATED'
        : 'NOMINAL',
      computationState: execComputationState,
      metricValue: slipRatio,
      thresholdValue: 1.75,
      triggered: execTriggered,
      explanation: slipInvalid
        ? 'Invalid slippage metric detected (fail-closed)'
        : slipRatio === null
        ? `Slippage ratio not computed (no observed fills yet vs ${modeledSlip.toFixed(1)} bps model)`
        : `Realized/modeled slippage ratio ${slipRatio.toFixed(2)}x (${input.recentSlippageBps!.toFixed(1)} bps)`,
    },
    {
      detector: 'DATA',
      layer: 'DATA_OPERATIONAL',
      severity: dataTriggered
        ? 'BREACHED'
        : dataStaleMs === null
        ? 'NOT_COMPUTED'
        : dataStaleMs > 1500
        ? 'ELEVATED'
        : 'NOMINAL',
      computationState: dataInvalid
        ? 'INVALID_INPUT'
        : dataStaleMs === null
        ? 'DRIFT_NOT_COMPUTED'
        : dataTriggered
        ? 'DRIFT_DETECTED'
        : 'NO_DRIFT_DETECTED',
      metricValue: dataStaleMs,
      thresholdValue: 5000,
      triggered: dataTriggered,
      explanation:
        dataStaleMs === null
          ? `Feed quote timestamp unavailable · Quarantined ticks ${quarantined}`
          : `Quote age ${dataStaleMs}ms · Quarantined ticks ${quarantined}`,
    },
    {
      detector: 'OPERATIONAL',
      layer: 'DATA_OPERATIONAL',
      severity: opTriggered ? 'BREACHED' : 'NOMINAL',
      computationState: opTriggered ? 'DRIFT_DETECTED' : 'NO_DRIFT_DETECTED',
      metricValue: opTriggered ? 0 : 1,
      thresholdValue: 1,
      triggered: opTriggered,
      explanation: feedConnected ? 'Venue stream & risk pipeline UP' : 'Primary feed disconnected',
    },
  ];

  const triggeredDriftCount = driftDetectors.filter((d) => d.triggered).length;

  const scoreFrom = (bad: boolean, warn: boolean, nominalScore: number) =>
    bad ? 32 : warn ? 66 : nominalScore;

  const insufficientSample = tradeCount < 20 && realizedSharpe === null;
  const unverifiedStats =
    !input.validationReport || !input.validationReport.passedStatisticalGate;
  const winRateMeasured =
    typeof input.winRatePct === 'number' && Number.isFinite(input.winRatePct);
  const invalidWinRate =
    input.winRatePct !== undefined &&
    input.winRatePct !== null &&
    !Number.isFinite(input.winRatePct);
  const anyCorruptedInput =
    sharpeInvalid || statInvalid || ddInvalid || costRatioInvalid || slipInvalid || dataInvalid || invalidWinRate;

  const dimensions: SmsDimensionReading[] = [
    {
      dimension: 'Strategy performance',
      layer: 'SIGNAL_QUALITY',
      score: sharpeInvalid
        ? 25
        : insufficientSample
        ? 50
        : scoreFrom(conceptTriggered, sharpeDelta !== null && sharpeDelta > 0.35, 88),
      status: sharpeInvalid
        ? 'CRITICAL'
        : insufficientSample
        ? 'INSUFFICIENT_DATA'
        : conceptTriggered
        ? 'DEGRADED'
        : sharpeDelta !== null && sharpeDelta > 0.35
        ? 'WARNING'
        : 'HEALTHY_VERIFIED',
      detail:
        realizedSharpe !== null
          ? `Realized Sharpe ${realizedSharpe.toFixed(2)} vs expected ${expectedSharpe.toFixed(2)}`
          : `Sample=${tradeCount} trades (awaiting 20-trade observed window)`,
    },
    {
      dimension: 'Market compatibility',
      layer: 'CONCEPT_REGIME',
      score: !gmos.tradeableNow ? 45 : gmos.overlapPrimeWindow ? 94 : 78,
      status:
        input.volBucket === 'V3_SHOCK_VOL'
          ? 'WARNING'
          : !gmos.tradeableNow
          ? 'DEGRADED'
          : 'HEALTHY_VERIFIED',
      detail: `UMSA EAT ${gmos.eat.eatTimeStr} · ${gmos.statusLabel}`,
    },
    {
      dimension: 'Signal quality',
      layer: 'SIGNAL_QUALITY',
      score: winRateMeasured
        ? Math.min(96, Math.max(35, Math.round(input.winRatePct! * 1.4)))
        : 50,
      status: invalidWinRate
        ? 'CRITICAL'
        : !winRateMeasured
        ? 'INSUFFICIENT_DATA'
        : input.winRatePct! >= 48
        ? 'HEALTHY_VERIFIED'
        : 'WARNING',
      detail: winRateMeasured
        ? `Hit rate ${input.winRatePct!.toFixed(1)}% · cR ${
            costRatioMeasured ? costRatio.toFixed(3) : 'N/A'
          }`
        : `Hit rate unverified (N=${tradeCount} trades) · cR ${
            costRatioMeasured ? costRatio.toFixed(3) : 'N/A'
          }`,
    },
    {
      dimension: 'Risk behaviour',
      layer: 'SIGNAL_QUALITY',
      score:
        !ddHasMeasurement && tradeCount === 0
          ? 60
          : scoreFrom(ddBreached, paramTriggered, 90),
      status: ddBreached
        ? 'CRITICAL'
        : paramTriggered
        ? 'WARNING'
        : !ddHasMeasurement && tradeCount === 0
        ? 'INSUFFICIENT_DATA'
        : 'HEALTHY_VERIFIED',
      detail: ddInvalid
        ? 'Invalid drawdown metric (non-finite)'
        : !ddHasMeasurement && tradeCount === 0
        ? `No realized fills yet (DD Limit ${ddLimit.toFixed(1)}%)`
        : `Max DD ${ddPct.toFixed(2)}% / Limit ${ddLimit.toFixed(1)}%`,
    },
    {
      dimension: 'Execution quality',
      layer: 'EXECUTION_COST',
      score:
        slipRatio === null
          ? 55
          : scoreFrom(execTriggered, slipRatio > 1.3, 91),
      status: execTriggered
        ? 'DEGRADED'
        : slipRatio === null
        ? 'INSUFFICIENT_DATA'
        : slipRatio > 1.3
        ? 'WARNING'
        : 'HEALTHY_VERIFIED',
      detail:
        slipRatio === null
          ? `Awaiting observed fills (model baseline ${modeledSlip.toFixed(1)} bps)`
          : `Slippage ${input.recentSlippageBps!.toFixed(1)} bps (${slipRatio.toFixed(2)}x model)`,
    },
    {
      dimension: 'Statistical stability',
      layer: 'STATISTICAL_STABILITY',
      score: statInvalid
        ? 25
        : unverifiedStats
        ? 45
        : psi === null
        ? 68
        : scoreFrom(statTriggered, psi > 0.1, 90),
      status: statInvalid
        ? 'CRITICAL'
        : unverifiedStats
        ? 'UNVERIFIED'
        : statTriggered
        ? 'DEGRADED'
        : psi === null
        ? 'HEALTHY_PROVISIONAL'
        : 'HEALTHY_VERIFIED',
      detail: input.validationReport
        ? `DSR=${input.validationReport.deflatedSharpe.toFixed(3)}, ECE=${input.validationReport.ece.toFixed(3)}, PSI=${
            psi !== null ? psi.toFixed(3) : psiState
          }`
        : `No ValidationReport attached · PSI=${psi !== null ? psi.toFixed(3) : psiState}`,
    },
    {
      dimension: 'Concept health',
      layer: 'CONCEPT_REGIME',
      score: sharpeInvalid
        ? 25
        : insufficientSample
        ? 50
        : scoreFrom(conceptTriggered, input.volBucket === 'V3_SHOCK_VOL', 86),
      status: sharpeInvalid
        ? 'CRITICAL'
        : conceptTriggered
        ? 'DEGRADED'
        : insufficientSample
        ? 'INSUFFICIENT_DATA'
        : input.volBucket === 'V3_SHOCK_VOL'
        ? 'WARNING'
        : 'HEALTHY_VERIFIED',
      detail: `Regime=${input.volBucket ?? 'V2_NORMAL_VOL'} · Decay Δ=${
        sharpeDelta !== null ? sharpeDelta.toFixed(2) : 'NOT_COMPUTED'
      }`,
    },
    {
      dimension: 'Data integrity',
      layer: 'DATA_OPERATIONAL',
      score:
        dataStaleMs === null
          ? 60
          : scoreFrom(dataTriggered, dataStaleMs > 1500, 95),
      status: dataTriggered
        ? 'CRITICAL'
        : dataStaleMs === null
        ? 'UNVERIFIED'
        : dataStaleMs > 1500
        ? 'WARNING'
        : 'HEALTHY_VERIFIED',
      detail:
        dataStaleMs === null
          ? `Quote age unknown · Quarantined ${quarantined}`
          : `Feed lag ${dataStaleMs}ms · Quarantined ${quarantined}`,
    },
    {
      dimension: 'Operational health',
      layer: 'DATA_OPERATIONAL',
      score: opTriggered ? 15 : 96,
      status: opTriggered ? 'UNAVAILABLE' : 'HEALTHY_VERIFIED',
      detail: feedConnected ? 'Runtime & OMS responsive' : 'Feed connection lost',
    },
  ];

  const overallHealthScore = Number(
    (dimensions.reduce((s, d) => s + d.score, 0) / dimensions.length).toFixed(1)
  );

  // Determine StrategyHealthStatus STRICTLY independently of LifecycleStatus.
  // Never emit HEALTHY_VERIFIED or CONTINUE when ValidationReport is absent, PSI uncomputed, or sample < 20.
  let healthStatus: StrategyHealthStatus;
  if (opTriggered) {
    healthStatus = 'UNAVAILABLE';
  } else if (dataTriggered || ddBreached || anyCorruptedInput) {
    healthStatus = 'CRITICAL';
  } else if (input.lifecycleStatus === 'SUSPENDED') {
    healthStatus = 'HALTED';
  } else if (triggeredDriftCount >= 2 || conceptTriggered || execTriggered || statTriggered) {
    healthStatus = 'DEGRADED';
  } else if (triggeredDriftCount === 1 || (psi !== null && psi > 0.1) || !gmos.tradeableNow) {
    healthStatus = 'WARNING';
  } else if (unverifiedStats) {
    healthStatus = 'UNVERIFIED';
  } else if (insufficientSample) {
    healthStatus = 'INSUFFICIENT_DATA';
  } else if (psiState !== 'COMPUTED_VALID' || tradeCount < 30) {
    healthStatus = 'HEALTHY_PROVISIONAL';
  } else {
    healthStatus = 'HEALTHY_VERIFIED';
  }

  let evidenceStatus: StrategyEvidenceStatus;
  if (anyCorruptedInput) {
    evidenceStatus = 'CORRUPTED_INPUT';
  } else if (unverifiedStats) {
    evidenceStatus = 'UNVERIFIED_EVIDENCE';
  } else if (insufficientSample || tradeCount < 30) {
    evidenceStatus = 'INSUFFICIENT_EVIDENCE';
  } else if (psiState !== 'COMPUTED_VALID' || slipRatio === null) {
    evidenceStatus = 'PROVISIONAL_EVIDENCE';
  } else {
    evidenceStatus = 'VERIFIED_EVIDENCE';
  }

  let recommendation: MonitoringRecommendation = 'CONTINUE';
  if (healthStatus === 'CRITICAL' || healthStatus === 'UNAVAILABLE' || healthStatus === 'HALTED') {
    recommendation = 'SUSPEND';
  } else if (input.lifecycleStatus === 'RETIRED') {
    recommendation = 'RETIRE';
  } else if (statTriggered || healthStatus === 'UNVERIFIED') {
    recommendation = 'REVALIDATE';
  } else if (healthStatus === 'INSUFFICIENT_DATA') {
    recommendation = 'INSUFFICIENT_EVIDENCE';
  } else if (healthStatus === 'DEGRADED') {
    recommendation = 'RESTRICT';
  } else if (healthStatus === 'WARNING' || healthStatus === 'HEALTHY_PROVISIONAL') {
    recommendation = 'INCREASE_MONITORING';
  }

  const riskEligibility: StrategyRiskEligibility =
    healthStatus === 'CRITICAL' || healthStatus === 'UNAVAILABLE' || healthStatus === 'HALTED'
      ? 'BLOCKED'
      : healthStatus === 'DEGRADED' ||
        healthStatus === 'WARNING' ||
        healthStatus === 'UNVERIFIED' ||
        healthStatus === 'INSUFFICIENT_DATA'
      ? 'RESTRICTED'
      : input.liveTradingUnlocked
      ? healthStatus === 'HEALTHY_VERIFIED'
        ? 'ELIGIBLE'
        : 'PAPER_ONLY'
      : 'PAPER_ONLY';

  const executionAuthority: StrategyExecutionAuthority =
    healthStatus === 'CRITICAL' ||
    healthStatus === 'UNAVAILABLE' ||
    healthStatus === 'HALTED' ||
    input.lifecycleStatus === 'SUSPENDED' ||
    input.lifecycleStatus === 'RETIRED'
      ? 'SUSPENDED_HALT'
      : healthStatus === 'UNVERIFIED' ||
        healthStatus === 'INSUFFICIENT_DATA' ||
        statTriggered
      ? 'REVALIDATION_REQUIRED'
      : 'SHADOW_PAPER_ONLY';

  const healthAssessment5D: StrategyMonitoringReport['healthAssessment5D'] = [
    {
      dimension: 'EDGE_PERSISTENCE',
      score: dimensions[0].score,
      passed: !conceptTriggered && !insufficientSample && !sharpeInvalid,
    },
    {
      dimension: 'REGIME_ALIGNMENT',
      score: dimensions[1].score,
      passed: input.volBucket !== 'V3_SHOCK_VOL' && gmos.tradeableNow,
    },
    {
      dimension: 'COST_DRAG_CONTROL',
      score: dimensions[4].score,
      passed: !execTriggered && !costRatioInvalid && costRatio <= 0.1 && slipRatio !== null,
    },
    {
      dimension: 'STATISTICAL_CALIBRATION',
      score: dimensions[5].score,
      passed: !statTriggered && !unverifiedStats && psiState === 'COMPUTED_VALID',
    },
    {
      dimension: 'INFRASTRUCTURE_LIVENESS',
      score: Math.round((dimensions[7].score + dimensions[8].score) / 2),
      passed: !dataTriggered && !opTriggered && dataStaleMs !== null,
    },
  ];

  const reportId = `SMS-${sha256Hex(`${input.strategyId}:${input.symbol}:${nowIso}`)
    .slice(0, 10)
    .toUpperCase()}`;

  return {
    reportId,
    evaluatedAtIso: nowIso,
    strategyId: input.strategyId,
    strategyName: input.strategyName,
    symbol: input.symbol,
    assetClass: input.assetClass,
    lifecycleStatus: input.lifecycleStatus,
    healthStatus,
    evidenceStatus,
    riskEligibility,
    executionAuthority,
    psi,
    psiState,
    recommendation,
    overallHealthScore,
    dimensions,
    healthAssessment5D,
    driftDetectors,
    triggeredDriftCount,
    summaryReason: `Lifecycle=${input.lifecycleStatus} | Health=${healthStatus} | Evidence=${evidenceStatus} | Authority=${executionAuthority} (${overallHealthScore}/100, Action=${recommendation})`,
  };
}
