// Pure Domain Layer — Zero I/O, Zero Framework Dependencies

export type ValidationCategory =
  | 'INFRASTRUCTURE'
  | 'DATA_PLANE'
  | 'QUANT_INTELLIGENCE'
  | 'RISK_GUARDRAILS'
  | 'BROKER_CONTROL'
  | 'SECURITY_PERSISTENCE';

export type ValidationStatus = 'PASS' | 'WARN' | 'FAIL';

export type ChaosDrillId =
  | 'STALE_FEED_FAILOVER'
  | 'KILL_SWITCH_INTERLOCK'
  | 'BROKER_TIMEOUT_HALT'
  | 'RATE_LIMIT_BACKPRESSURE';

export interface ProductionCheckItem {
  id: string;
  category: ValidationCategory;
  name: string;
  status: ValidationStatus;
  observed: string;
  threshold: string;
  remediation: string;
}

export interface ChaosDrillResult {
  drillId: ChaosDrillId;
  title: string;
  passed: boolean;
  durationMs: number;
  assertion: string;
  executedAt: string;
}

export interface SloTelemetrySnapshot {
  uptimeSec: number;
  gatewayP99Ms: number;
  kafkaLagMs: number;
  riskGateMs: number;
  orderFillRatePct: number;
  wsClientsCount: number;
  http5xxCount: number;
  rateLimitTokens: number;
  rateLimitCapacity: number;
  throttledRequests: number;
}

export interface ProductionReadinessInput {
  firebaseConfigured: boolean;
  geminiConfigured: boolean;
  killSwitchActive: boolean;
  dailyLossBreached: boolean;
  var99Usd: number;
  var99LimitUsd: number;
  grossLeverage: number;
  maxGrossLeverage: number;
  connectedFeedsCount: number;
  totalFeedsCount: number;
  dataQualityScore: number;
  maxFeaturePsiDrift: number;
  weightsSum: number;
  connectedBrokersCount: number;
  totalBrokersCount: number;
  uncertainSymbolsCount: number;
  openDriftCount: number;
  unlockedLiveAdaptersCount: number;
  slo: SloTelemetrySnapshot;
  chaosDrills: ChaosDrillResult[];
  evaluatedAtIso?: string;
  durablePersistenceActive?: boolean;
  auditChainValid?: boolean;
  authEnforced?: boolean;
  liveExternalFeedsCount?: number;
  historicalDatasetsCount?: number;
  cnmValidation?: {
    availability: 'AVAILABLE' | 'DEGRADED' | 'UNAVAILABLE';
    independentOosCount: number;
    ece: number;
    psi: number;
    dsr: number | null;
    governanceLocksIntact: boolean;
  };
}

export interface ProductionReadinessReport {
  overallStatus: 'CERTIFIED_READY' | 'DEGRADED_REVIEW' | 'BLOCKED';
  readinessScorePct: number;
  passedCount: number;
  warnCount: number;
  failCount: number;
  checks: ProductionCheckItem[];
  chaosDrills: ChaosDrillResult[];
  slo: SloTelemetrySnapshot;
  evaluatedAtIso: string;
}

export function evaluateProductionReadiness(
  input: ProductionReadinessInput
): ProductionReadinessReport {
  const evaluatedAtIso = input.evaluatedAtIso ?? new Date().toISOString();
  const checks: ProductionCheckItem[] = [];

  // 1. Runtime & Persistence Config
  const persistenceOk =
    input.durablePersistenceActive !== false && input.auditChainValid !== false;
  checks.push({
    id: 'RUNTIME_HEALTH',
    category: 'INFRASTRUCTURE',
    name: 'Core Runtime & Durable Persistence',
    status: !persistenceOk
      ? 'FAIL'
      : input.firebaseConfigured && input.slo.http5xxCount === 0
      ? 'PASS'
      : 'WARN',
    observed: `Durable=${input.durablePersistenceActive === false ? 'OFF' : 'ON'} · AuditChain=${input.auditChainValid === false ? 'BROKEN' : 'VERIFIED'} · Gemini=${input.geminiConfigured ? 'Ready' : 'Fallback'} · 5xx=${input.slo.http5xxCount}`,
    threshold: 'Durable Disk + SHA-256 Audit Chain + 0 5xx',
    remediation: !persistenceOk
      ? 'Inspect .atlas-data/atlas-state.json permissions and verify audit chain integrity via /api/audit/ledger.'
      : input.firebaseConfigured
      ? 'Verify GEMINI_API_KEY in secrets if live LLM synthesis is required.'
      : 'Provision Firebase project and confirm firebase-applet-config.json.',
  });

  // 2. SLO Latency Budget
  const sloFinite =
    Number.isFinite(input.slo.gatewayP99Ms) &&
    Number.isFinite(input.slo.kafkaLagMs) &&
    Number.isFinite(input.slo.riskGateMs) &&
    input.slo.gatewayP99Ms >= 0 &&
    input.slo.kafkaLagMs >= 0 &&
    input.slo.riskGateMs >= 0;
  const sloOk =
    sloFinite &&
    input.slo.gatewayP99Ms < 5.0 &&
    input.slo.kafkaLagMs < 10.0 &&
    input.slo.riskGateMs < 1.0;
  checks.push({
    id: 'SLO_LATENCY_BUDGET',
    category: 'INFRASTRUCTURE',
    name: 'OpenTelemetry Latency & Broker SLOs',
    status: sloOk ? 'PASS' : 'WARN',
    observed: `GW P99 ${input.slo.gatewayP99Ms.toFixed(2)}ms · Lag ${input.slo.kafkaLagMs.toFixed(1)}ms · Risk ${input.slo.riskGateMs.toFixed(2)}ms`,
    threshold: 'GW < 5.0ms · Lag < 10.0ms · Risk < 1.0ms',
    remediation: 'Inspect slow routes or scale broker consumer workers.',
  });

  // 3. Market Feed Quorum & Data Quality
  const feedRatio =
    Number.isFinite(input.connectedFeedsCount) &&
    Number.isFinite(input.totalFeedsCount) &&
    input.totalFeedsCount > 0
      ? input.connectedFeedsCount / input.totalFeedsCount
      : 0;
  const dataQualityValid = Number.isFinite(input.dataQualityScore) && input.dataQualityScore >= 0;
  const dataStatus: ValidationStatus =
    !dataQualityValid || !Number.isFinite(feedRatio) || input.totalFeedsCount <= 0
      ? 'FAIL'
      : feedRatio >= 0.8 && input.dataQualityScore >= 99.0
      ? 'PASS'
      : feedRatio >= 0.5
      ? 'WARN'
      : 'FAIL';
  checks.push({
    id: 'WS_MARKET_STREAM',
    category: 'DATA_PLANE',
    name: 'Market Feed Quorum & Price Collar Integrity',
    status: dataStatus,
    observed: `${input.connectedFeedsCount}/${input.totalFeedsCount} Venues Connected · Quality ${input.dataQualityScore.toFixed(2)}%`,
    threshold: '>= 80% Venues & >= 99.0% Quality Score',
    remediation: 'Reconnect degraded/disconnected venue connectors in Market Infrastructure Studio.',
  });

  // 4. Quant Feature Drift & Ensemble Normalization
  const quantFinite =
    Number.isFinite(input.maxFeaturePsiDrift) &&
    input.maxFeaturePsiDrift >= 0 &&
    Number.isFinite(input.weightsSum);
  const weightsOk =
    quantFinite &&
    (Math.abs(input.weightsSum - 100) <= 0.5 || Math.abs(input.weightsSum - 1.0) <= 0.02);
  const quantStatus: ValidationStatus =
    !quantFinite
      ? 'FAIL'
      : input.maxFeaturePsiDrift <= 0.25 && weightsOk
      ? 'PASS'
      : input.maxFeaturePsiDrift <= 0.35 && weightsOk
      ? 'WARN'
      : 'FAIL';
  checks.push({
    id: 'QUANT_DRIFT_GUARD',
    category: 'QUANT_INTELLIGENCE',
    name: 'Feature Store PSI Drift & Ensemble Calibration',
    status: quantStatus,
    observed: `Max PSI ${input.maxFeaturePsiDrift.toFixed(2)} · Weight Sum ${
      input.weightsSum > 1.5 ? `${input.weightsSum.toFixed(0)}%` : input.weightsSum.toFixed(2)
    }`,
    threshold: 'PSI <= 0.25 & Weights = 100%',
    remediation: 'Retrain drifting ML signals or re-normalize ensemble weights in AI Intelligence Centre.',
  });

  // 5. Execution Kill Switch & Daily Loss Guardrail
  checks.push({
    id: 'RISK_KILL_SWITCH_ARMED',
    category: 'RISK_GUARDRAILS',
    name: 'Circuit Breaker & Daily Drawdown Gate',
    status: !input.killSwitchActive && !input.dailyLossBreached ? 'PASS' : 'FAIL',
    observed: input.killSwitchActive
      ? 'KILL SWITCH TRIPPED'
      : input.dailyLossBreached
      ? 'DAILY LOSS BREACHED'
      : 'ARMED & NOMINAL',
    threshold: 'Kill Switch Clear & Daily PnL Within Cap',
    remediation: 'Resolve active drawdown / incident root cause and reset the Kill Switch in Risk Desk.',
  });

  // 6. Portfolio VaR & Gross Leverage Headroom
  const riskFinite =
    Number.isFinite(input.var99Usd) &&
    Number.isFinite(input.var99LimitUsd) &&
    input.var99LimitUsd > 0 &&
    Number.isFinite(input.grossLeverage) &&
    Number.isFinite(input.maxGrossLeverage) &&
    input.maxGrossLeverage > 0;
  const varRatio = riskFinite ? input.var99Usd / input.var99LimitUsd : Infinity;
  const levRatio = riskFinite ? input.grossLeverage / input.maxGrossLeverage : Infinity;
  const riskHeadroomStatus: ValidationStatus =
    !riskFinite || varRatio > 1.0 || levRatio > 1.0
      ? 'FAIL'
      : varRatio >= 0.9 || levRatio >= 0.85
      ? 'WARN'
      : 'PASS';
  checks.push({
    id: 'VAR_AND_LEVERAGE_HEADROOM',
    category: 'RISK_GUARDRAILS',
    name: '99% VaR & Gross Leverage Headroom',
    status: riskHeadroomStatus,
    observed: `VaR $${Math.round(input.var99Usd).toLocaleString()} / $${Math.round(input.var99LimitUsd).toLocaleString()} · Lev ${input.grossLeverage.toFixed(2)}x / ${input.maxGrossLeverage.toFixed(1)}x`,
    threshold: 'VaR < 90% Cap & Leverage < 85% Cap',
    remediation: 'Flatten concentrated positions or adjust risk guardrails in Risk Desk.',
  });

  // 7. Broker Adapter Quorum & Zero Uncertain Symbols
  const brokerCountsFinite =
    Number.isFinite(input.uncertainSymbolsCount) &&
    Number.isFinite(input.openDriftCount) &&
    Number.isFinite(input.connectedBrokersCount) &&
    Number.isFinite(input.totalBrokersCount);
  const brokerStatus: ValidationStatus =
    !brokerCountsFinite || input.uncertainSymbolsCount > 0 || input.openDriftCount > 0
      ? 'FAIL'
      : input.connectedBrokersCount === input.totalBrokersCount
      ? 'PASS'
      : 'WARN';
  checks.push({
    id: 'BROKER_ADAPTER_QUORUM',
    category: 'BROKER_CONTROL',
    name: 'Broker Session Quorum & Custody Reconciliation',
    status: brokerStatus,
    observed: `${input.connectedBrokersCount}/${input.totalBrokersCount} Connected · ${input.uncertainSymbolsCount} Halted · ${input.openDriftCount} Open Drift`,
    threshold: '0 Halted Symbols & 0 Open Drift',
    remediation: 'Run Full Reconciliation sweep in Execution Desk to resolve uncertain order states.',
  });

  // 8. Guarded Live MFA Hygiene
  checks.push({
    id: 'LIVE_GATING_MFA_HYGIENE',
    category: 'BROKER_CONTROL',
    name: 'Guarded Live Routing MFA Gate Hygiene',
    status: input.unlockedLiveAdaptersCount === 0 ? 'PASS' : 'FAIL',
    observed:
      input.unlockedLiveAdaptersCount === 0
        ? 'All GUARDED_LIVE_GATED adapters MFA-verified or gated'
        : `${input.unlockedLiveAdaptersCount} adapter(s) in GUARDED_LIVE_GATED without MFA`,
    threshold: '0 Unlocked GUARDED_LIVE_GATED Adapters',
    remediation: 'Arm MFA or demote adapter back to SHADOW_MIRROR / SANDBOX_API.',
  });

  // 9. Security Headers, Auth/RBAC Boundary & Audit Chain
  const securityOk =
    input.authEnforced !== false &&
    input.durablePersistenceActive !== false &&
    input.auditChainValid !== false;
  checks.push({
    id: 'SECURITY_HEADERS_AND_RULES',
    category: 'SECURITY_PERSISTENCE',
    name: 'Auth/RBAC Boundary, Headers & Audit Chain',
    status: !securityOk ? 'FAIL' : input.firebaseConfigured ? 'PASS' : 'WARN',
    observed: `Auth=${input.authEnforced === false ? 'OPEN' : 'JWT+RBAC+MFA'} · AuditChain=${input.auditChainValid === false ? 'INVALID' : 'SHA256_OK'} · LiveFeeds=${input.liveExternalFeedsCount ?? 0} · HistSets=${input.historicalDatasetsCount ?? 0}`,
    threshold: 'JWT+RBAC Enforced, Valid SHA-256 Chain & Clean Rules',
    remediation: 'Verify RBAC middleware, deploy ESLint-clean firestore.rules, and validate audit ledger.',
  });

  // 10. Chaos & Fault-Injection Certification Drills
  const drillsPassed = input.chaosDrills.filter((d) => d.passed).length;
  const chaosStatus: ValidationStatus =
    input.chaosDrills.length >= 4 && drillsPassed === input.chaosDrills.length
      ? 'PASS'
      : input.chaosDrills.length > 0 && drillsPassed === input.chaosDrills.length
      ? 'WARN'
      : input.chaosDrills.length === 0
      ? 'WARN'
      : 'FAIL';
  checks.push({
    id: 'CHAOS_DRILLS_VERIFIED',
    category: 'SECURITY_PERSISTENCE',
    name: 'Automated Invariant & Chaos Verification Drills',
    status: chaosStatus,
    observed:
      input.chaosDrills.length === 0
        ? 'Not run in current session'
        : `${drillsPassed}/${input.chaosDrills.length} Chaos Drills Verified`,
    threshold: '4/4 Chaos Invariant Drills Passed',
    remediation: 'Execute "Run Full Validation & Chaos Drills" to certify fault-recovery paths.',
  });

  // 11. Optional CNM/EADI Validation Doctrine Gate
  if (input.cnmValidation) {
    const cv = input.cnmValidation;
    const doctrineFail =
      !cv.governanceLocksIntact ||
      cv.availability === 'UNAVAILABLE' ||
      cv.psi > 0.25;
    const doctrineWarn =
      !doctrineFail &&
      (cv.independentOosCount < 30 || cv.ece > 0.05 || cv.psi >= 0.1 || (cv.dsr !== null && cv.dsr < 0.95));
    checks.push({
      id: 'CNM_EADI_VALIDATION_DOCTRINE',
      category: 'QUANT_INTELLIGENCE',
      name: 'CNM/EADI Structural & Validation Doctrine Gate',
      status: doctrineFail ? 'FAIL' : doctrineWarn ? 'WARN' : 'PASS',
      observed: `Avail=${cv.availability} · OOS=${cv.independentOosCount} · ECE=${cv.ece.toFixed(3)} · PSI=${cv.psi.toFixed(3)} · DSR=${cv.dsr !== null ? cv.dsr.toFixed(3) : 'n/a'}`,
      threshold: 'OOS >= 30, ECE <= 0.05, PSI < 0.10, DSR >= 0.95, Hard Locks Intact',
      remediation:
        cv.independentOosCount < 30
          ? 'Collect >= 30 independent out-of-sample observations before deployment eligibility.'
          : 'Review CNM Structural Intelligence workspace to resolve drift or calibration warnings.',
    });
  }

  const passedCount = checks.filter((c) => c.status === 'PASS').length;
  const warnCount = checks.filter((c) => c.status === 'WARN').length;
  const failCount = checks.filter((c) => c.status === 'FAIL').length;

  const rawScore = ((passedCount + warnCount * 0.5) / checks.length) * 100;
  const readinessScorePct = Math.round(rawScore);

  const overallStatus =
    failCount > 0
      ? 'BLOCKED'
      : warnCount > 0
      ? 'DEGRADED_REVIEW'
      : 'CERTIFIED_READY';

  return {
    overallStatus,
    readinessScorePct,
    passedCount,
    warnCount,
    failCount,
    checks,
    chaosDrills: input.chaosDrills,
    slo: input.slo,
    evaluatedAtIso,
  };
}
