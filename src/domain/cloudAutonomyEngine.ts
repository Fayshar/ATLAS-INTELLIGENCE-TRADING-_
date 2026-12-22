// Pure Domain Layer — Cloud-Native Progressive Autonomy & Watchdog Engine
// Zero I/O, Zero process.env, Zero Node/React/Express imports.
// Evaluates daemon health, progressive autonomy L0–L5 ladder posture, and fail-closed auto-demotion triggers.

import { AUTONOMY_LEVEL_ORDER, type AutonomyLevel } from './masGovernance.ts';

export type HostingTopologyMode =
  | 'CLOUD_RUN_STANDALONE'
  | 'HYBRID_FASTAPI_POSTGRES_REDIS'
  | 'CONTAINER_PROD'
  | 'LOCAL_DEV';

export type DaemonHealthStatus = 'NOMINAL' | 'DEGRADED' | 'STALE_WATCHDOG' | 'HALTED';

export interface CloudAutonomyStageSpec {
  level: AutonomyLevel;
  tierCode: 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
  title: string;
  capitalScope: string;
  executionPermission: string;
  humanInterventionPolicy: string;
  riskGuardianGates: string;
  promotionRequirements: string;
  liveCapitalAllowed: boolean;
}

export const CLOUD_AUTONOMY_STAGE_CATALOG: readonly CloudAutonomyStageSpec[] = [
  {
    level: 'L0_SHADOW_PAPER',
    tierCode: 'L0',
    title: 'Shadow Paper Observer',
    capitalScope: '$0 Live / Simulated Paper Only',
    executionPermission: 'OBSERVE_AND_SHADOW_RECORD',
    humanInterventionPolicy: 'Manual confirmation for every paper ticket',
    riskGuardianGates: '8-Step Pipeline + MCDE Data Integrity',
    promotionRequirements: 'Baseline audit chain valid + market feed connected',
    liveCapitalAllowed: false,
  },
  {
    level: 'L1_ASSISTED_COPILOT',
    tierCode: 'L1',
    title: 'Assisted Copilot',
    capitalScope: 'Paper Sandbox Portfolio Only',
    executionPermission: 'ASSISTED_CANDIDATE_RANKING',
    humanInterventionPolicy: 'Operator signs off Strategy / Execution actions',
    riskGuardianGates: '8-Step Pipeline + Friction c/R <= 0.10 + ATR 1.2x Stop',
    promotionRequirements: 'ECE calibrated + zero dead-letter outbox backlog',
    liveCapitalAllowed: false,
  },
  {
    level: 'L2_GUARDED_PAPER_AUTO',
    tierCode: 'L2',
    title: 'Guarded Paper Autonomous',
    capitalScope: 'Continuous Paper & Sandbox Venues (Max Ceiling without Live Flag)',
    executionPermission: 'CONTINUOUS_PAPER_AUTO_LOOP',
    humanInterventionPolicy: 'CASH_TRANSACTIONS_ONLY (Deposits & Withdrawals only)',
    riskGuardianGates: 'MCDE + SMC Confluence + Single-Use ECDSA-P256 Grants + Kill Switch FSM',
    promotionRequirements: 'Release Gates A-E, DSR >= 0.95, ECE <= 0.05, >= 250 shadow bars',
    liveCapitalAllowed: false,
  },
  {
    level: 'L3_SUPERVISED_LIVE',
    tierCode: 'L3',
    title: 'Supervised Live Micro-Capital',
    capitalScope: 'Capped Micro-Notional Live Sleeve ($5-$100 ceiling)',
    executionPermission: 'GATED_LIVE_MICRO_SLICE',
    humanInterventionPolicy: 'Maker-Checker Dual Control + Step-Up MFA + Live Env Flag',
    riskGuardianGates: 'Separate Live Signing Key + AES-256-GCM Live Vault + URA Sign-Off',
    promotionRequirements: 'All Release Gates A-F PASS + ATLAS_LIVE_TRADING_ENABLED=true',
    liveCapitalAllowed: true,
  },
  {
    level: 'L4_BOUNDED_AUTO_LIVE',
    tierCode: 'L4',
    title: 'Bounded Autonomous Live',
    capitalScope: 'Strict Fractional Kelly Sleeve + Daily Loss Auto-Freeze',
    executionPermission: 'BOUNDED_LIVE_AUTO_LOOP',
    humanInterventionPolicy: 'Exception & Cash Treasury Supervision Only',
    riskGuardianGates: 'Continuous PSI <= 0.25 + ECE <= 0.05 + Heartbeat Watchdog',
    promotionRequirements: '30d L3 stability + zero unrecovered incidents + DR backup verified',
    liveCapitalAllowed: true,
  },
  {
    level: 'L5_FULL_AUTONOMOUS',
    tierCode: 'L5',
    title: 'Full Autonomous Institutional',
    capitalScope: 'Multi-Venue Institutional Envelope under Hard Risk Constitution',
    executionPermission: 'FULL_AUTONOMOUS_CAPITAL_ALLOCATION',
    humanInterventionPolicy: 'Fiduciary Governance & Cash Treasury Oversight',
    riskGuardianGates: 'Immutable 8-Step ECDSA Constitution + Auto-Demotion on Any Breach',
    promotionRequirements: 'Full Release Gate A-F + Independent Sign-Off + Red-Team Verified',
    liveCapitalAllowed: true,
  },
];

export interface CloudAutonomyDurableState {
  autoDemoteOnBreach: boolean;
  keepRunningWhenClientOffline: boolean;
  autoProgressLevelsAndPhases: boolean;
  autoExecuteL1Copilot: boolean;
  autoVerifyOperationalRunbooks: boolean;
  lastBootResumedAtUtc: string | null;
  lastHeartbeatUtc: string | null;
  lastWatchdogCheckUtc: string | null;
  lastWatchdogAction: string | null;
  lastAutoProgressionAtUtc: string | null;
  lastAutoProgressionNote: string | null;
  autoProgressionStepsCompleted: number;
  consecutiveHealthyCycles: number;
  totalAutoDemotions: number;
  mcdeQuarantineCount: number;
  mcdeExhaustionVetoCount: number;
  selfEvolutionEnabled?: boolean;
  lastL3ReadinessPct?: number;
  lastL3ReadinessAtUtc?: string | null;
  lastL3PreflightVerdict?: string | null;
  lastL3PreflightSummary?: string | null;
  l3ReadinessProposalStagedAtUtc?: string | null;
  autoDriftReconciliationsCount?: number;
  lastCausalExpectancyUsd?: number | null;
  lastCausalCalibrationStatus?: string | null;
  lastCausalRecommendation?: string | null;
}

export function isSyntheticSystemActor(actorIdOrEmail?: string | null): boolean {
  if (typeof actorIdOrEmail !== 'string') return false;
  const normalized = actorIdOrEmail.trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized.startsWith('sys:') ||
    normalized.includes('@atlas.autonomous') ||
    normalized.startsWith('atlas_autonomous_') ||
    normalized.startsWith('auto-ura-')
  );
}

export function createInitialCloudAutonomyState(): CloudAutonomyDurableState {
  return {
    autoDemoteOnBreach: true,
    keepRunningWhenClientOffline: true,
    autoProgressLevelsAndPhases: true,
    autoExecuteL1Copilot: true,
    autoVerifyOperationalRunbooks: true,
    lastBootResumedAtUtc: null,
    lastHeartbeatUtc: null,
    lastWatchdogCheckUtc: null,
    lastWatchdogAction: 'Watchdog armed (24/7 CASH_TRANSACTIONS_ONLY autonomous operation)',
    lastAutoProgressionAtUtc: null,
    lastAutoProgressionNote:
      '24/7 Non-Cash Autonomy Armed (CASH_TRANSACTIONS_ONLY): Paper progression & non-cash approvals automated; Deposits/Withdrawals + L3+ Live locked to human operators',
    autoProgressionStepsCompleted: 0,
    consecutiveHealthyCycles: 0,
    totalAutoDemotions: 0,
    mcdeQuarantineCount: 0,
    mcdeExhaustionVetoCount: 0,
    selfEvolutionEnabled: true,
    lastL3ReadinessPct: 0,
    lastL3ReadinessAtUtc: null,
    lastL3PreflightVerdict: null,
    lastL3PreflightSummary: null,
    l3ReadinessProposalStagedAtUtc: null,
    autoDriftReconciliationsCount: 0,
    lastCausalExpectancyUsd: null,
    lastCausalCalibrationStatus: null,
    lastCausalRecommendation: null,
  };
}

export interface CloudAutonomyEvaluationInput {
  currentLevel: AutonomyLevel;
  autopilotEnabled: boolean;
  activeTradingMode: 'MANUAL' | 'ASSISTED' | 'AUTO';
  killSwitchActive: boolean;
  killSwitchFsmState: string;
  dailyLossBreached: boolean;
  envLiveTradingEnabled: boolean;
  isCloudRunService: boolean;
  isStandaloneCloudMode: boolean;
  isProductionNodeEnv: boolean;
  fastApiConfiguredAndReachable: boolean;
  postgresConnected: boolean;
  redisConnected: boolean;
  lastHeartbeatUtc: string | null;
  nowMs: number;
  watchdogStaleThresholdMs?: number;
  measuredEce: number;
  calibrationSampleSize: number;
  maxFeaturePsi: number;
  outboxDeadLetterCount: number;
  gatesAThroughEPassed: boolean;
  shadowBarsCount: number;
  canaryTradesCount: number;
  bestDsr: number;
}

export interface CloudAutonomyAutoDemotionCheck {
  triggered: boolean;
  targetLevel: AutonomyLevel | null;
  reasons: string[];
}

export interface CloudAutonomyPostureEvaluation {
  daemonHealth: DaemonHealthStatus;
  heartbeatAgeMs: number | null;
  hostingTopology: HostingTopologyMode;
  effectiveCeilingLevel: AutonomyLevel;
  liveExecutionLocked: boolean;
  autoDemotionCheck: CloudAutonomyAutoDemotionCheck;
  nextStageTarget: AutonomyLevel | null;
  nextStageBlockers: string[];
  stageCatalog: readonly CloudAutonomyStageSpec[];
}

export function isLiveAutonomyLevel(level: AutonomyLevel): boolean {
  return (
    level === 'L3_SUPERVISED_LIVE' ||
    level === 'L4_BOUNDED_AUTO_LIVE' ||
    level === 'L5_FULL_AUTONOMOUS'
  );
}

export function resolveHostingTopology(input: {
  isCloudRunService: boolean;
  isStandaloneCloudMode: boolean;
  isProductionNodeEnv: boolean;
  fastApiConfiguredAndReachable: boolean;
  postgresConnected: boolean;
  redisConnected: boolean;
}): HostingTopologyMode {
  if (input.fastApiConfiguredAndReachable && input.postgresConnected && input.redisConnected) {
    return 'HYBRID_FASTAPI_POSTGRES_REDIS';
  }
  if (input.isCloudRunService || input.isStandaloneCloudMode) {
    return 'CLOUD_RUN_STANDALONE';
  }
  if (input.isProductionNodeEnv) {
    return 'CONTAINER_PROD';
  }
  return 'LOCAL_DEV';
}

export function evaluateCloudAutonomyPosture(
  input: CloudAutonomyEvaluationInput
): CloudAutonomyPostureEvaluation {
  const staleThresholdMs = Math.max(5_000, input.watchdogStaleThresholdMs ?? 60_000);
  const lastHbMs = input.lastHeartbeatUtc ? Date.parse(input.lastHeartbeatUtc) : Number.NaN;
  const heartbeatAgeMs = Number.isFinite(lastHbMs) ? Math.max(0, input.nowMs - lastHbMs) : null;
  const heartbeatStale = heartbeatAgeMs !== null && heartbeatAgeMs > staleThresholdMs;

  const hostingTopology = resolveHostingTopology({
    isCloudRunService: input.isCloudRunService,
    isStandaloneCloudMode: input.isStandaloneCloudMode,
    isProductionNodeEnv: input.isProductionNodeEnv,
    fastApiConfiguredAndReachable: input.fastApiConfiguredAndReachable,
    postgresConnected: input.postgresConnected,
    redisConnected: input.redisConnected,
  });

  const effectiveCeilingLevel: AutonomyLevel = input.envLiveTradingEnabled
    ? 'L5_FULL_AUTONOMOUS'
    : 'L2_GUARDED_PAPER_AUTO';
  const liveExecutionLocked = !input.envLiveTradingEnabled;

  // Fail-closed auto-demotion checks
  const demotionReasons: string[] = [];
  if (input.killSwitchActive || input.killSwitchFsmState !== 'ARMED') {
    demotionReasons.push(`Kill Switch FSM is ${input.killSwitchFsmState} (active=${input.killSwitchActive})`);
  }
  if (input.dailyLossBreached) {
    demotionReasons.push('Daily loss limit breached on live/paper equity mark');
  }
  if (isLiveAutonomyLevel(input.currentLevel) && !input.envLiveTradingEnabled) {
    demotionReasons.push(
      `Live autonomy ${input.currentLevel} active while ATLAS_LIVE_TRADING_ENABLED !== "true"`
    );
  }
  if (
    input.calibrationSampleSize >= 20 &&
    Number.isFinite(input.measuredEce) &&
    input.measuredEce > 0.08
  ) {
    demotionReasons.push(
      `Calibration ECE ${input.measuredEce.toFixed(4)} > 0.0800 (N=${input.calibrationSampleSize})`
    );
  }
  if (Number.isFinite(input.maxFeaturePsi) && input.maxFeaturePsi > 0.25) {
    demotionReasons.push(`Feature drift PSI ${input.maxFeaturePsi.toFixed(3)} > 0.250 threshold`);
  }
  if (
    heartbeatStale &&
    (input.currentLevel === 'L2_GUARDED_PAPER_AUTO' || isLiveAutonomyLevel(input.currentLevel))
  ) {
    demotionReasons.push(
      `Daemon heartbeat stale (${Math.round((heartbeatAgeMs ?? 0) / 1000)}s > ${Math.round(staleThresholdMs / 1000)}s watchdog threshold)`
    );
  }

  let targetDemotionLevel: AutonomyLevel | null = null;
  if (demotionReasons.length > 0 && input.currentLevel !== 'L0_SHADOW_PAPER') {
    if (
      input.killSwitchActive ||
      input.killSwitchFsmState !== 'ARMED' ||
      input.dailyLossBreached
    ) {
      targetDemotionLevel = 'L0_SHADOW_PAPER';
    } else if (isLiveAutonomyLevel(input.currentLevel) && !input.envLiveTradingEnabled) {
      targetDemotionLevel = 'L2_GUARDED_PAPER_AUTO';
    } else {
      targetDemotionLevel = 'L1_ASSISTED_COPILOT';
    }
  }

  const autoDemotionCheck: CloudAutonomyAutoDemotionCheck = {
    triggered: targetDemotionLevel !== null && targetDemotionLevel !== input.currentLevel,
    targetLevel: targetDemotionLevel,
    reasons: demotionReasons,
  };

  let daemonHealth: DaemonHealthStatus = 'NOMINAL';
  if (
    input.killSwitchActive ||
    input.killSwitchFsmState !== 'ARMED' ||
    !input.autopilotEnabled ||
    input.activeTradingMode === 'MANUAL'
  ) {
    daemonHealth = 'HALTED';
  } else if (heartbeatStale) {
    daemonHealth = 'STALE_WATCHDOG';
  } else if (
    input.outboxDeadLetterCount > 0 ||
    input.maxFeaturePsi > 0.25 ||
    (input.calibrationSampleSize >= 20 && input.measuredEce > 0.08)
  ) {
    daemonHealth = 'DEGRADED';
  }

  // Next stage target & concrete blockers
  const curIdx = AUTONOMY_LEVEL_ORDER.indexOf(input.currentLevel);
  const nextStageTarget: AutonomyLevel | null =
    curIdx >= 0 && curIdx < AUTONOMY_LEVEL_ORDER.length - 1
      ? AUTONOMY_LEVEL_ORDER[curIdx + 1]
      : null;

  const nextStageBlockers: string[] = [];
  if (nextStageTarget) {
    if (input.bestDsr < 0.95) {
      nextStageBlockers.push(`DSR ${input.bestDsr.toFixed(3)} < 0.950`);
    }
    if (input.measuredEce > 0.05) {
      nextStageBlockers.push(`ECE ${input.measuredEce.toFixed(4)} > 0.0500`);
    }
    if (input.maxFeaturePsi > 0.25) {
      nextStageBlockers.push(`Feature PSI ${input.maxFeaturePsi.toFixed(3)} > 0.250`);
    }
    if (isLiveAutonomyLevel(nextStageTarget)) {
      if (input.shadowBarsCount < 250) {
        nextStageBlockers.push(`Shadow window ${input.shadowBarsCount} < 250 bars`);
      }
      if (input.canaryTradesCount < 20) {
        nextStageBlockers.push(`Canary paper trades ${input.canaryTradesCount} < 20`);
      }
      if (!input.gatesAThroughEPassed) {
        nextStageBlockers.push('Release Gates A-E not yet passing');
      }
      if (!input.envLiveTradingEnabled) {
        nextStageBlockers.push('ATLAS_LIVE_TRADING_ENABLED !== "true" server lock active');
      }
    }
  }

  return {
    daemonHealth,
    heartbeatAgeMs,
    hostingTopology,
    effectiveCeilingLevel,
    liveExecutionLocked,
    autoDemotionCheck,
    nextStageTarget,
    nextStageBlockers,
    stageCatalog: CLOUD_AUTONOMY_STAGE_CATALOG,
  };
}

// ---------------------------------------------------------------------------
// L1_ASSISTED_COPILOT: Ranked Candidate Proposals & ATR 1.2x / Friction Guardrail
// ---------------------------------------------------------------------------

export type L1CopilotProposalStatus =
  | 'PENDING_OPERATOR_SIGNOFF'
  | 'APPROVED_EXECUTED'
  | 'REJECTED_BY_OPERATOR'
  | 'EXPIRED'
  | 'VETOED_RISK';

export type L1FundamentalAlignment = 'SUPPORTIVE' | 'NEUTRAL' | 'ADVERSE' | 'UNAVAILABLE';

export interface L1CopilotProposal {
  proposalId: string;
  correlationId: string;
  decisionId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  entryType: 'MARKET' | 'LIMIT';
  strategyId: string;
  strategyVersion: string;
  proposedEntryPrice: number;
  stopPrice: number;
  stopDistanceAtrMultiple: number;
  atrGuardrailApplied: boolean;
  atr14: number;
  takeProfitPrice: number;
  quantity: number;
  notionalUsd: number;
  frictionCostRatio: number;
  expectedGainR: number;
  expectedNetEdgeBps: number;
  confidencePct: number;
  compositeRankScore: number;
  regime: string;
  mcdeDirectionalState: string;
  smcBias: string;
  fundamentalAlignment: L1FundamentalAlignment;
  dossierId: string;
  provenanceHash: string;
  invalidationConditions: string[];
  status: L1CopilotProposalStatus;
  createdAtUtc: string;
  createdAtEat: string;
  expiresAtUtc: string;
  expiresAtMs: number;
  decidedAtUtc: string | null;
  decidedAtEat: string | null;
  decidedByUid: string | null;
  decidedByEmail: string | null;
  decisionNote: string | null;
  authorizationId: string | null;
  orderId: string | null;
  executionStatus: string | null;
}

export interface L1GuardrailEvaluationInput {
  side: 'BUY' | 'SELL';
  entryPrice: number;
  rawStopPrice: number;
  takeProfitPrice: number;
  atr14: number;
  estimatedFrictionUsd: number;
  confidencePct: number;
  mcdeAligned: boolean;
  smcAligned: boolean;
  fundamentalAlignment: L1FundamentalAlignment;
  decimals?: number;
}

export interface L1GuardrailEvaluationResult {
  effectiveStopPrice: number;
  atrGuardrailApplied: boolean;
  stopDistanceUsd: number;
  stopDistanceAtrMultiple: number;
  frictionCostRatio: number;
  frictionPassed: boolean;
  expectedGainR: number;
  compositeRankScore: number;
}

export const L1_MIN_ATR_STOP_MULTIPLE = 1.2;
export const L1_MAX_FRICTION_COST_RATIO = 0.1;

export function evaluateL1AtrAndFrictionGuardrail(
  input: L1GuardrailEvaluationInput
): L1GuardrailEvaluationResult {
  const entry = Math.max(1e-6, input.entryPrice);
  const atr = Number.isFinite(input.atr14) && input.atr14 > 0 ? input.atr14 : 0;
  const minAtrStopDist = atr * L1_MIN_ATR_STOP_MULTIPLE;

  const rawStopDist = Math.abs(entry - input.rawStopPrice);
  const needsAtrWidening = atr > 0 && rawStopDist < minAtrStopDist;
  const stopDistanceUsd = Math.max(1e-6, needsAtrWidening ? minAtrStopDist : rawStopDist);

  const decimals = typeof input.decimals === 'number' ? input.decimals : entry > 100 ? 2 : 5;
  const effectiveStopRaw =
    input.side === 'BUY' ? entry - stopDistanceUsd : entry + stopDistanceUsd;
  const effectiveStopPrice = Number(Math.max(1e-6, effectiveStopRaw).toFixed(decimals));

  const stopDistanceAtrMultiple =
    atr > 0 ? Number((stopDistanceUsd / atr).toFixed(2)) : 0;

  const frictionUsd = Math.max(0, input.estimatedFrictionUsd);
  const frictionCostRatio = Number((frictionUsd / stopDistanceUsd).toFixed(4));
  const frictionPassed = frictionCostRatio <= L1_MAX_FRICTION_COST_RATIO;

  const targetDist = Math.abs(input.takeProfitPrice - entry);
  const expectedGainR = Number((targetDist / stopDistanceUsd).toFixed(3));

  // Deterministic composite ranking score (0..100) for operator Copilot triage
  const clampedConf = Math.max(0, Math.min(100, input.confidencePct));
  const confComponent = (clampedConf / 100) * 45;
  const rewardComponent = Math.min(25, Math.max(0, expectedGainR * 10));
  const frictionEfficiency =
    Math.max(0, 1 - frictionCostRatio / L1_MAX_FRICTION_COST_RATIO) * 15;
  const structuralBonus = (input.mcdeAligned ? 5 : 0) + (input.smcAligned ? 5 : 0);
  const fundamentalComponent =
    input.fundamentalAlignment === 'SUPPORTIVE'
      ? 5
      : input.fundamentalAlignment === 'ADVERSE'
      ? -8
      : 2;

  const compositeRankScore = Number(
    Math.max(
      0,
      Math.min(
        100,
        confComponent +
          rewardComponent +
          frictionEfficiency +
          structuralBonus +
          fundamentalComponent
      )
    ).toFixed(2)
  );

  return {
    effectiveStopPrice,
    atrGuardrailApplied: needsAtrWidening,
    stopDistanceUsd,
    stopDistanceAtrMultiple,
    frictionCostRatio,
    frictionPassed,
    expectedGainR,
    compositeRankScore,
  };
}

export function normalizeAndRankL1CopilotProposals(
  proposals: L1CopilotProposal[],
  nowMs: number
): L1CopilotProposal[] {
  const normalized = proposals.map((p) => {
    if (p.status === 'PENDING_OPERATOR_SIGNOFF' && nowMs > p.expiresAtMs) {
      return {
        ...p,
        status: 'EXPIRED' as const,
        decisionNote: p.decisionNote ?? 'Proposal validity window elapsed prior to operator sign-off.',
      };
    }
    return p;
  });

  const pending = normalized
    .filter((p) => p.status === 'PENDING_OPERATOR_SIGNOFF')
    .sort((a, b) => {
      if (b.compositeRankScore !== a.compositeRankScore) {
        return b.compositeRankScore - a.compositeRankScore;
      }
      return b.createdAtUtc.localeCompare(a.createdAtUtc);
    });

  const history = normalized
    .filter((p) => p.status !== 'PENDING_OPERATOR_SIGNOFF')
    .sort((a, b) => {
      const ta = a.decidedAtUtc ?? a.createdAtUtc;
      const tb = b.decidedAtUtc ?? b.createdAtUtc;
      return tb.localeCompare(ta);
    });

  return [...pending, ...history];
}

