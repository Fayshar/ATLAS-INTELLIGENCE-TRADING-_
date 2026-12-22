// Pure Domain Layer — L3 Supervised Live Micro-Capital Readiness & Dry-Run Preflight Engine
// Zero I/O, Zero process.env, Zero Node/React/Express imports.
// Strictly fail-closed: NEVER unlocks live trading or dispatches real orders.

import { toEatTimeParts } from './gmosCalendar.ts';
import { AUTONOMY_LEVEL_ORDER, type AutonomyLevel } from './masGovernance.ts';
import {
  evaluateVenueExecutionPolicy,
  type ReleaseGatesEvaluationInput,
} from './phase3Readiness.ts';

export interface L3MicroLiveEnvelopeSpec {
  tier: 'L3_SUPERVISED_LIVE';
  minSliceNotionalUsd: number;
  maxSliceNotionalUsd: number;
  maxConcurrentLivePositions: number;
  maxDailyLiveLossUsd: number;
  maxFrictionCostRatio: number;
  minStopAtrMultiple: number;
  requiredShadowBars: number;
  requiredCanaryTrades: number;
  primaryRail: 'IBKR';
  makerOnlySecondaryVenue: 'BINANCE';
  requiresDualControl: true;
  requiresStepUpMfa: true;
  requiresLiveKeySeparation: true;
  requiresLiveVaultSeal: true;
}

export const L3_MICRO_LIVE_ENVELOPE: L3MicroLiveEnvelopeSpec = {
  tier: 'L3_SUPERVISED_LIVE',
  minSliceNotionalUsd: 5,
  maxSliceNotionalUsd: 100,
  maxConcurrentLivePositions: 2,
  maxDailyLiveLossUsd: 15,
  maxFrictionCostRatio: 0.1,
  minStopAtrMultiple: 1.2,
  requiredShadowBars: 250,
  requiredCanaryTrades: 20,
  primaryRail: 'IBKR',
  makerOnlySecondaryVenue: 'BINANCE',
  requiresDualControl: true,
  requiresStepUpMfa: true,
  requiresLiveKeySeparation: true,
  requiresLiveVaultSeal: true,
};

export type L3GateCategory = 'INTERNAL_ENGINEERING' | 'QUANT_EVIDENCE' | 'EXTERNAL_LOCK';

export interface L3ReadinessChecklistItem {
  id:
    | 'L3_L2_CEILING_ACTIVE'
    | 'L3_RELEASE_GATES_A_TO_E'
    | 'L3_QUANT_CALIBRATION'
    | 'L3_SHADOW_AND_CANARY_WINDOW'
    | 'L3_LIVE_SIGNING_KEY_SEPARATION'
    | 'L3_COMPLIANCE_AND_RISK_GUARDS'
    | 'L3_DUAL_CONTROL_AND_MFA'
    | 'L3_LIVE_BROKER_VAULT_SEALED'
    | 'L3_SERVER_LIVE_ENV_LOCK';
  title: string;
  category: L3GateCategory;
  passed: boolean;
  observed: string;
  required: string;
  nextAction: string;
}

export interface L3ReadinessChecklist {
  evaluatedAtIso: string;
  evaluatedAtEatIso: string;
  currentAutonomyLevel: AutonomyLevel;
  targetAutonomyLevel: 'L3_SUPERVISED_LIVE';
  envelope: L3MicroLiveEnvelopeSpec;
  envLiveTradingEnabled: boolean;
  liveTradingLocked: boolean;
  readyForLivePromotion: boolean;
  passedCount: number;
  totalCount: number;
  internalPassedCount: number;
  internalTotalCount: number;
  externalPendingCount: number;
  blockers: string[];
  items: L3ReadinessChecklistItem[];
}

export interface L3ReadinessEvaluationInput {
  currentAutonomyLevel: AutonomyLevel;
  envLiveTradingEnabled: boolean;
  masLiveTradingEnabled: boolean;
  dualControlEnforced: boolean;
  gatesAThroughEPassed: boolean;
  passingGateIds: string[];
  pendingGateIds: string[];
  quantEvidence: ReleaseGatesEvaluationInput['quantEvidence'];
  paperKeyId: string;
  liveKeyId: string;
  activeLiveVaultCount: number;
  activeLiveVaultConnectors: string[];
  sandboxVaultCount: number;
  killSwitchArmed: boolean;
  openDriftCount: number;
  uncertainSymbolsCount: number;
  outboxDeadLetterCount: number;
  p2pMobileMoneyProhibited: boolean;
  legalChecklistComplete: boolean;
  uraSignoffComplete: boolean;
  nowIso?: string;
}

export function evaluateL3ReadinessChecklistDomain(
  input: L3ReadinessEvaluationInput
): L3ReadinessChecklist {
  const evaluatedAtIso = input.nowIso ?? new Date().toISOString();
  const parsedMs = Date.parse(evaluatedAtIso);
  const evaluatedAtEatIso = toEatTimeParts(
    Number.isFinite(parsedMs) ? parsedMs : Date.now()
  ).eatTimestampIso;

  const curIdx = AUTONOMY_LEVEL_ORDER.indexOf(input.currentAutonomyLevel);
  const l2Idx = AUTONOMY_LEVEL_ORDER.indexOf('L2_GUARDED_PAPER_AUTO');
  const l2ActiveOrHigher = curIdx >= l2Idx;

  const q = input.quantEvidence;
  const smsHealthy =
    q.smsOperationalHealth !== 'CRITICAL' &&
    q.smsOperationalHealth !== 'HALTED' &&
    q.smsOperationalHealth !== 'UNAVAILABLE' &&
    q.smsOperationalHealth !== 'UNVERIFIED' &&
    q.smsOperationalHealth !== 'INSUFFICIENT_DATA';

  const quantPassed =
    q.bestDsr >= 0.95 &&
    q.bestEce <= 0.05 &&
    q.costRatio <= L3_MICRO_LIVE_ENVELOPE.maxFrictionCostRatio &&
    q.maxPsi <= 0.25 &&
    q.cscvPbo < 0.5 &&
    smsHealthy;

  const evidenceWindowPassed =
    q.shadowBarsCount >= L3_MICRO_LIVE_ENVELOPE.requiredShadowBars &&
    q.canaryTradesCount >= L3_MICRO_LIVE_ENVELOPE.requiredCanaryTrades;

  const keySeparationPassed =
    input.paperKeyId.trim().length > 0 &&
    input.liveKeyId.trim().length > 0 &&
    input.paperKeyId !== input.liveKeyId;

  const riskAndIntegrityPassed =
    input.killSwitchArmed &&
    input.openDriftCount === 0 &&
    input.uncertainSymbolsCount === 0 &&
    input.outboxDeadLetterCount === 0 &&
    input.p2pMobileMoneyProhibited;

  const liveVaultSealed = input.activeLiveVaultCount > 0;
  const dualControlPolicyReady = input.dualControlEnforced;

  const items: L3ReadinessChecklistItem[] = [
    {
      id: 'L3_L2_CEILING_ACTIVE',
      title: 'L2 Guarded Paper Autonomous Ceiling Active',
      category: 'INTERNAL_ENGINEERING',
      passed: l2ActiveOrHigher,
      observed: `${input.currentAutonomyLevel}`,
      required: 'Level >= L2_GUARDED_PAPER_AUTO',
      nextAction: l2ActiveOrHigher
        ? 'Satisfied — L2 paper engine is active.'
        : 'Graduate to L2_GUARDED_PAPER_AUTO before evaluating L3 promotion.',
    },
    {
      id: 'L3_LIVE_SIGNING_KEY_SEPARATION',
      title: 'Isolated ECDSA P-256 Live Key-Ring Separation',
      category: 'INTERNAL_ENGINEERING',
      passed: keySeparationPassed,
      observed: `paper=${input.paperKeyId || 'MISSING'} · live=${input.liveKeyId || 'MISSING'}`,
      required: 'Distinct PAPER_RESEARCH and LIVE_PRODUCTION key IDs',
      nextAction: keySeparationPassed
        ? 'Satisfied — Live Risk Guardian signer uses an isolated key ID.'
        : 'Provision a distinct LIVE_PRODUCTION ECDSA P-256 signing key.',
    },
    {
      id: 'L3_COMPLIANCE_AND_RISK_GUARDS',
      title: 'Kill-Switch Armed, Zero Drift/DLQ & P2P Prohibited',
      category: 'INTERNAL_ENGINEERING',
      passed: riskAndIntegrityPassed,
      observed: `KS=${input.killSwitchArmed ? 'ARMED' : 'TRIPPED'} · Drift=${input.openDriftCount} · Uncertain=${input.uncertainSymbolsCount} · DLQ=${input.outboxDeadLetterCount} · NoP2P=${input.p2pMobileMoneyProhibited}`,
      required: 'Kill-switch ARMED, 0 drift, 0 uncertain, 0 DLQ, P2P mobile money prohibited',
      nextAction: riskAndIntegrityPassed
        ? 'Satisfied — All runtime safety invariants are green.'
        : 'Reconcile drift, clear dead-letter outbox, and ensure Kill-Switch is ARMED.',
    },
    {
      id: 'L3_DUAL_CONTROL_AND_MFA',
      title: 'Maker-Checker Dual Control Policy Enforced (No Self-Approval)',
      category: 'INTERNAL_ENGINEERING',
      passed: dualControlPolicyReady,
      observed: `dualControlEnforced=${input.dualControlEnforced} · Step-Up MFA required on promote`,
      required: 'Two distinct human operators + verified Step-Up MFA for L3 promotion',
      nextAction: dualControlPolicyReady
        ? 'Policy active — L3 promotion still requires a second human approver + MFA.'
        : 'Enable dualControlEnforced in MAS Governance.',
    },
    {
      id: 'L3_RELEASE_GATES_A_TO_E',
      title: 'Release Gates A–E Verified Passing',
      category: 'QUANT_EVIDENCE',
      passed: input.gatesAThroughEPassed,
      observed:
        input.pendingGateIds.length === 0
          ? `PASS (${input.passingGateIds.join(', ') || 'A–E'})`
          : `Pending: ${input.pendingGateIds.join(', ')}`,
      required: 'Release Gates A, B, C, D, and E all PASS',
      nextAction: input.gatesAThroughEPassed
        ? 'Satisfied — Release Gates A–E verified.'
        : `Resolve pending gate(s): ${input.pendingGateIds.join(', ')}.`,
    },
    {
      id: 'L3_QUANT_CALIBRATION',
      title: 'Statistical Edge, Calibration & Drift Bounds',
      category: 'QUANT_EVIDENCE',
      passed: quantPassed,
      observed: `DSR ${q.bestDsr.toFixed(3)} · ECE ${q.bestEce.toFixed(4)} · c/R ${(q.costRatio * 100).toFixed(1)}% · PBO ${q.cscvPbo.toFixed(2)} · PSI ${q.maxPsi.toFixed(3)} · SMS ${q.smsOperationalHealth}`,
      required: 'DSR >= 0.95, ECE <= 0.05, c/R <= 10%, PBO < 0.50, PSI <= 0.25, SMS Healthy',
      nextAction: quantPassed
        ? 'Satisfied — Quant calibration bounds met.'
        : 'Re-run walk-forward / PAVA calibration and confirm SMS health on real bars.',
    },
    {
      id: 'L3_SHADOW_AND_CANARY_WINDOW',
      title: '250-Bar Shadow & 20-Trade Canary Evidence Window',
      category: 'QUANT_EVIDENCE',
      passed: evidenceWindowPassed,
      observed: `ShadowBars=${q.shadowBarsCount}/250 · CanaryTrades=${q.canaryTradesCount}/20`,
      required: '>= 250 closed shadow bars and >= 20 canary paper trades',
      nextAction: evidenceWindowPassed
        ? 'Satisfied — Minimum L3 evidence window accumulated.'
        : 'Keep L2 guarded paper auto running to accumulate closed-bar shadow and canary fills.',
    },
    {
      id: 'L3_LIVE_BROKER_VAULT_SEALED',
      title: 'Live Broker Credentials Sealed in AES-256-GCM Vault & Legal/URA Sign-Off',
      category: 'EXTERNAL_LOCK',
      passed: liveVaultSealed && input.legalChecklistComplete && input.uraSignoffComplete,
      observed: `LiveVaultEntries=${input.activeLiveVaultCount} (${input.activeLiveVaultConnectors.join(', ') || 'none'}) · SandboxEntries=${input.sandboxVaultCount} · Legal=${input.legalChecklistComplete ? 'OK' : 'PENDING'} · URA=${input.uraSignoffComplete ? 'OK' : 'PENDING'}`,
      required: '>= 1 active LIVE_PRODUCTION vault entry + Uganda legal & URA sign-off',
      nextAction:
        liveVaultSealed && input.legalChecklistComplete && input.uraSignoffComplete
          ? 'Satisfied — Live broker vault and compliance sign-offs recorded.'
          : 'Complete Phase 4 broker payments/credentials and record legal/URA sign-off before enabling live.',
    },
    {
      id: 'L3_SERVER_LIVE_ENV_LOCK',
      title: 'Server Environment Live-Trading Flag (ATLAS_LIVE_TRADING_ENABLED)',
      category: 'EXTERNAL_LOCK',
      passed: input.envLiveTradingEnabled,
      observed: input.envLiveTradingEnabled
        ? `ENV=true (MAS liveTradingEnabled=${input.masLiveTradingEnabled})`
        : 'LOCKED_SAFE (ATLAS_LIVE_TRADING_ENABLED !== "true")',
      required: 'ATLAS_LIVE_TRADING_ENABLED="true" explicitly set on production server',
      nextAction: input.envLiveTradingEnabled
        ? 'Unlocked in server environment — promotion still requires dual-control + MFA + all gates.'
        : 'Keep ATLAS_LIVE_TRADING_ENABLED="false" until external broker onboarding, MFA dual-control, and legal sign-off are complete.',
    },
  ];

  const passedCount = items.filter((i) => i.passed).length;
  const internalItems = items.filter((i) => i.category === 'INTERNAL_ENGINEERING');
  const externalItems = items.filter((i) => i.category === 'EXTERNAL_LOCK');
  const blockers = items.filter((i) => !i.passed).map((i) => `${i.id}: ${i.observed}`);

  return {
    evaluatedAtIso,
    evaluatedAtEatIso,
    currentAutonomyLevel: input.currentAutonomyLevel,
    targetAutonomyLevel: 'L3_SUPERVISED_LIVE',
    envelope: L3_MICRO_LIVE_ENVELOPE,
    envLiveTradingEnabled: input.envLiveTradingEnabled,
    liveTradingLocked: !input.envLiveTradingEnabled,
    readyForLivePromotion: blockers.length === 0,
    passedCount,
    totalCount: items.length,
    internalPassedCount: internalItems.filter((i) => i.passed).length,
    internalTotalCount: internalItems.length,
    externalPendingCount: externalItems.filter((i) => !i.passed).length,
    blockers,
    items,
  };
}

export interface L3MicroSlicePreflightInput {
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  entryPrice: number;
  stopPrice: number;
  takeProfitPrice: number;
  atr14: number;
  estimatedFeeUsd: number;
  providerId: string;
  orderType: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
  postOnly?: boolean;
  currentOpenLivePositionsCount: number;
  currentDailyLiveLossUsd: number;
  ibkrVerified?: boolean;
  checklist: L3ReadinessChecklist;
}

export interface L3MicroSlicePreflightResult {
  evaluatedAtIso: string;
  verdict: 'DRY_RUN_ELIGIBLE' | 'DRY_RUN_ENVELOPE_VIOLATION' | 'BLOCKED_LIVE_LOCK';
  envelopePassed: boolean;
  executionDispatched: false;
  notionalUsd: number;
  riskAmountUsd: number;
  rewardAmountUsd: number;
  expectedRMultiple: number;
  stopDistanceAtrMultiple: number;
  frictionCostRatio: number;
  envelopeChecks: Array<{ id: string; passed: boolean; detail: string }>;
  livePromotionBlockers: string[];
  summary: string;
}

export function evaluateL3MicroSlicePreflight(
  input: L3MicroSlicePreflightInput
): L3MicroSlicePreflightResult {
  const env = L3_MICRO_LIVE_ENVELOPE;
  const notionalUsd = Number((input.quantity * input.entryPrice).toFixed(2));
  const stopDist = Math.abs(input.entryPrice - input.stopPrice);
  const rewardDist = Math.abs(input.takeProfitPrice - input.entryPrice);
  const riskAmountUsd = Number((stopDist * input.quantity).toFixed(2));
  const rewardAmountUsd = Number((rewardDist * input.quantity).toFixed(2));
  const expectedRMultiple =
    riskAmountUsd > 1e-9 ? Number((rewardAmountUsd / riskAmountUsd).toFixed(2)) : 0;
  const stopDistanceAtrMultiple =
    input.atr14 > 1e-9 ? Number((stopDist / input.atr14).toFixed(2)) : 0;
  const frictionCostRatio =
    riskAmountUsd > 1e-9
      ? Number((input.estimatedFeeUsd / riskAmountUsd).toFixed(4))
      : 1;

  const stopDirectionValid =
    input.side === 'BUY'
      ? input.stopPrice < input.entryPrice && input.takeProfitPrice > input.entryPrice
      : input.stopPrice > input.entryPrice && input.takeProfitPrice < input.entryPrice;

  const venueCheck = evaluateVenueExecutionPolicy({
    providerId: input.providerId,
    symbol: input.symbol,
    orderType: input.orderType,
    postOnly: input.postOnly,
    ibkrVerified: input.ibkrVerified,
    binanceMakerOnlyEnforced: true,
  });

  const envelopeChecks: Array<{ id: string; passed: boolean; detail: string }> = [
    {
      id: 'NOTIONAL_SLICE_BOUNDS',
      passed:
        Number.isFinite(notionalUsd) &&
        notionalUsd >= env.minSliceNotionalUsd &&
        notionalUsd <= env.maxSliceNotionalUsd,
      detail: `Notional $${notionalUsd.toFixed(2)} (allowed $${env.minSliceNotionalUsd}–$${env.maxSliceNotionalUsd})`,
    },
    {
      id: 'STOP_TP_DIRECTION',
      passed: stopDirectionValid && riskAmountUsd > 0,
      detail: stopDirectionValid
        ? `${input.side} entry ${input.entryPrice} · stop ${input.stopPrice} · TP ${input.takeProfitPrice} (R=${expectedRMultiple.toFixed(2)})`
        : `Invalid stop/TP geometry for ${input.side} order.`,
    },
    {
      id: 'ATR_STOP_FLOOR',
      passed: input.atr14 > 0 ? stopDistanceAtrMultiple >= env.minStopAtrMultiple : stopDist > 0,
      detail:
        input.atr14 > 0
          ? `Stop distance ${stopDistanceAtrMultiple.toFixed(2)}x ATR(14) (min ${env.minStopAtrMultiple}x)`
          : `ATR(14) unavailable — non-zero stop distance $${stopDist.toFixed(4)} checked`,
    },
    {
      id: 'FRICTION_COST_CAP',
      passed: frictionCostRatio <= env.maxFrictionCostRatio,
      detail: `Friction c/R ${(frictionCostRatio * 100).toFixed(2)}% (cap ${(env.maxFrictionCostRatio * 100).toFixed(1)}%)`,
    },
    {
      id: 'CONCURRENT_LIVE_SLOTS',
      passed: input.currentOpenLivePositionsCount < env.maxConcurrentLivePositions,
      detail: `Open live positions ${input.currentOpenLivePositionsCount}/${env.maxConcurrentLivePositions}`,
    },
    {
      id: 'DAILY_LIVE_LOSS_CAP',
      passed: input.currentDailyLiveLossUsd + riskAmountUsd <= env.maxDailyLiveLossUsd,
      detail: `Projected max daily risk $${(input.currentDailyLiveLossUsd + riskAmountUsd).toFixed(2)} / $${env.maxDailyLiveLossUsd.toFixed(2)} cap`,
    },
    {
      id: 'VENUE_EXECUTION_POLICY',
      passed: venueCheck.allowed,
      detail: venueCheck.reason,
    },
  ];

  const envelopePassed = envelopeChecks.every((c) => c.passed);
  const livePromotionBlockers = [...input.checklist.blockers];

  let verdict: L3MicroSlicePreflightResult['verdict'];
  let summary: string;

  if (!envelopePassed) {
    verdict = 'DRY_RUN_ENVELOPE_VIOLATION';
    const failedIds = envelopeChecks.filter((c) => !c.passed).map((c) => c.id);
    summary = `Dry-run slice rejected by L3 micro-capital envelope (${failedIds.join(', ')}). No order dispatched.`;
  } else if (input.checklist.liveTradingLocked || !input.checklist.readyForLivePromotion) {
    verdict = 'BLOCKED_LIVE_LOCK';
    summary = `Dry-run micro-slice passed all L3 envelope checks ($${notionalUsd.toFixed(2)} ${input.side} ${input.symbol}), but real-money dispatch remains fail-closed (${livePromotionBlockers.length} readiness blocker(s)). No order dispatched.`;
  } else {
    verdict = 'DRY_RUN_ELIGIBLE';
    summary = `Dry-run micro-slice eligible under L3 Supervised Live envelope ($${notionalUsd.toFixed(2)} ${input.side} ${input.symbol}). Preflight never submits live orders.`;
  }

  return {
    evaluatedAtIso: new Date().toISOString(),
    verdict,
    envelopePassed,
    executionDispatched: false,
    notionalUsd,
    riskAmountUsd,
    rewardAmountUsd,
    expectedRMultiple,
    stopDistanceAtrMultiple,
    frictionCostRatio,
    envelopeChecks,
    livePromotionBlockers,
    summary,
  };
}
