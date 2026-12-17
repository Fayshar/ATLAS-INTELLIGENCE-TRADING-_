// Pure Domain Layer — 8-Step Independent Order Authorization, 7-State Risk Grant FSM & Asymmetric Signature Contract
// Implements Strategy Trade Candidate / Decision -> 8 sequential checks -> Reject or Issue Short-Lived ECDSA-signed Authorization -> Execution Gateway Validates Authorization

import { sha256Hex } from './auditChain.ts';
import type { PaperRiskLimits, PortfolioRiskSnapshot } from './paperTradingEngine.ts';
import type { BrokerAdapterSession } from './brokerIntegration.ts';
import type { MarketStateSnapshot } from './arateEngine.ts';
import type { TradeCandidate } from './strategyOrchestrator.ts';
import type { MarketAsset } from '../types/atlas.ts';
import {
  type BrokerConnectorCapabilitySpec,
  type BrokerVaultEnvironment,
  validateConnectorOrderCapability,
} from './brokerCapabilityRegistry.ts';
import type { McdeRiskGuardianEnvelope } from './mcdeEngine.ts';
import type { FundamentalEventRiskWindowV1 } from './contracts.ts';
import { evaluateEventRiskWindows } from './fundamentalEvents.ts';
import { computeFractionalKelly } from './portfolioSizing.ts';

export type PreTradeRiskFactorId =
  | 'USD_FX_FACTOR'
  | 'CRYPTO_BETA'
  | 'EQUITY_TECH_GROWTH'
  | 'REAL_YIELD_PRECIOUS_METALS'
  | 'ENERGY_INFLATION_COMMODITIES';

export interface PreTradeOpenPosition {
  symbol: string;
  marketValueUsd: number;
  quantity: number;
  category?: MarketAsset['category'];
}

export function mapSymbolToRiskFactor(
  symbol: string,
  category?: MarketAsset['category']
): PreTradeRiskFactorId {
  const s = symbol.toUpperCase();
  if (category === 'Forex' || s.includes('EUR') || s.includes('GBP') || s.includes('JPY') || s.includes('UGX')) {
    return 'USD_FX_FACTOR';
  }
  if (category === 'Crypto' || s.includes('BTC') || s.includes('ETH') || s.includes('SOL')) {
    return 'CRYPTO_BETA';
  }
  if (s.includes('GOLD') || s.includes('XAU') || s.includes('SILVER')) {
    return 'REAL_YIELD_PRECIOUS_METALS';
  }
  if (category === 'Commodities' || s.includes('WTI') || s.includes('OIL')) {
    return 'ENERGY_INFLATION_COMMODITIES';
  }
  return 'EQUITY_TECH_GROWTH';
}

export function classifyRiskFactorAndStressCorrelation(
  symA: string,
  symB: string
): { rolling: number; stress: number } {
  const a = symA.toUpperCase();
  const b = symB.toUpperCase();
  const isCrypto = (s: string) => s.includes('BTC') || s.includes('ETH') || s.includes('SOL');
  const isTech = (s: string) => s.includes('NVDA') || s.includes('NASDAQ') || s.includes('SPY') || s.includes('AAPL');
  const isShortUsd = (s: string) => s.includes('EUR') || s.includes('GBP') || s.includes('GOLD') || s.includes('XAU');

  if (isCrypto(a) && isCrypto(b)) return { rolling: 0.84, stress: 0.94 };
  if ((isCrypto(a) && isTech(b)) || (isTech(a) && isCrypto(b))) return { rolling: 0.56, stress: 0.81 };
  if (isShortUsd(a) && isShortUsd(b)) return { rolling: 0.62, stress: 0.84 };
  if (isTech(a) && isTech(b)) return { rolling: 0.78, stress: 0.91 };
  return { rolling: 0.22, stress: 0.58 };
}

export type AuthorizationStepId =
  | 'IDENTITY_AND_STRATEGY_PERMISSION'
  | 'MARKET_DATA_FRESHNESS'
  | 'ACCOUNT_AND_BALANCE_VALIDATION'
  | 'POSITION_AND_EXPOSURE_CHECK'
  | 'POSITION_SIZE_AND_STOP_VALIDATION'
  | 'DAILY_LOSS_AND_DRAWDOWN_LIMITS'
  | 'FEES_AND_SLIPPAGE_CHECK'
  | 'EXCHANGE_HEALTH_AND_ORDER_FILTERS'
  | 'EVENT_RISK_WINDOW_CHECK';

export type RiskGrantState =
  | 'REQUESTED'
  | 'REJECTED'
  | 'GRANTED'
  | 'CONSUMED'
  | 'EXPIRED'
  | 'REVOKED'
  | 'RECONCILIATION_REQUIRED'
  | 'CLOSED';

export interface RiskGrantStateTransition {
  from: RiskGrantState;
  to: RiskGrantState;
  reason: string;
  atIso: string;
}

export interface AuthorizationCheckStepResult {
  stepNumber: number;
  stepId: AuthorizationStepId;
  label: string;
  passed: boolean;
  detail: string;
}

export interface RiskGrantCanonicalPayload {
  authorizationId: string;
  nonce: string;
  actorId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  expiresAtMs: number;
}

export interface ShortLivedAuthorizationToken {
  authorizationId: string;
  nonce: string;
  keyId: string;
  signatureAlg: 'ECDSA-P256-SHA256' | 'DOMAIN_CANONICAL_DIGEST';
  grantState: RiskGrantState;
  grantHistory: RiskGrantStateTransition[];
  orgId?: string;
  candidateId?: string;
  decisionId?: string;
  dossierId?: string;
  correlationId?: string;
  actorId: string;
  strategyId?: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  notionalUsd: number;
  isRiskReducingClose?: boolean;
  limitsSnapshot?: PaperRiskLimits;
  issuedAtIso: string;
  expiresAtMs: number;
  ttlSec: number;
  singleUse: true;
  consumed: boolean;
  consumedAtIso?: string;
  revokedAtIso?: string;
  revocationReason?: string;
  signature: string;
}

export interface RiskRejectionRecord {
  rejectionId: string;
  decisionId?: string;
  candidateId?: string;
  dossierId?: string;
  correlationId?: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity?: number;
  notionalUsd?: number;
  strategyId?: string;
  failedStep: AuthorizationStepId;
  grantState: 'REJECTED';
  reason: string;
  steps?: AuthorizationCheckStepResult[];
  timestampIso: string;
}

export interface RiskAuthorizationPipelineInput {
  orgId?: string;
  actorId: string;
  actorRole: string;
  actorHasExecutePermission: boolean;
  strategyEnabled?: boolean;
  decisionId?: string;
  dossierId?: string;
  correlationId?: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
  quantity: number;
  price: number;
  stopPrice?: number;
  timeframe?: string;
  executionMode?: 'PAPER' | 'SHADOW' | 'ASSISTED' | 'LIVE';
  expectedCarryUsd?: number;
  expectedNetEdgeBps?: number;
  estimatedFeeBps?: number;
  estimatedSlippageBps?: number;
  candidate?: TradeCandidate;
  marketState?: MarketStateSnapshot | null;
  portfolioSnapshot: PortfolioRiskSnapshot;
  limits: PaperRiskLimits;
  killSwitchActive: boolean;
  existingPositionQty: number;
  brokerAdapter?: BrokerAdapterSession | null;
  connectorCapability?: BrokerConnectorCapabilitySpec | null;
  targetEnvironment?: BrokerVaultEnvironment;
  liveTradingEnabled?: boolean;
  assetClass?: MarketAsset['category'];
  postOnly?: boolean;
  ttlSec?: number;
  nowMs?: number;
  nonce?: string;
  isRiskReducingClose?: boolean;
  mcdeEnvelope?: McdeRiskGuardianEnvelope | null;
  activeEventWindows?: readonly FundamentalEventRiskWindowV1[];
  openPositions?: readonly PreTradeOpenPosition[];
  maxFactorClusterPct?: number;
  maxPairwiseStressCorrelation?: number;
  maxCorrelatedPairExposurePct?: number;
  maxRiskPerTradePct?: number;
  calibratedWinRate?: number;
  calibratedPayoffR?: number;
  currentDrawdownPct?: number;
  maxDrawdownPct?: number;
  signer?: (fields: RiskGrantCanonicalPayload) => {
    signatureB64: string;
    keyId: string;
    alg: 'ECDSA-P256-SHA256';
  };
}

export interface FrictionGateResult {
  passed: boolean;
  frictionUsd: number;
  stopRiskUsd: number;
  costRatio: number;
  maxCostRatio: number;
  subHourlyBlocked: boolean;
  reason: string;
}

const SUB_HOURLY_TIMEFRAMES = new Set(['1M', '3M', '5M', '15M', '30M']);

/**
 * Spec §06 Cost-Ratio & Sub-Hourly Friction Gate:
 *   cR = (S + lambda + F_c - max(0, C_carry)) / (|E - S_L| * Q) <= 0.10
 * Additionally forbids sub-hourly timeframes (1M..30M) in LIVE execution.
 */
export function evaluateFrictionGate(params: {
  spreadUsd: number;
  slippageUsd: number;
  commissionUsd: number;
  expectedCarryUsd?: number;
  stopRiskUsd: number;
  timeframe?: string;
  executionMode?: 'PAPER' | 'SHADOW' | 'ASSISTED' | 'LIVE';
  maxCostRatio?: number;
}): FrictionGateResult {
  const maxCostRatio = params.maxCostRatio ?? 0.10;
  const tfUpper = (params.timeframe ?? '').trim().toUpperCase();
  const subHourlyBlocked =
    params.executionMode === 'LIVE' && SUB_HOURLY_TIMEFRAMES.has(tfUpper);

  const carryBenefit = Math.max(0, params.expectedCarryUsd ?? 0);
  const frictionUsd = Math.max(
    0,
    params.spreadUsd + params.slippageUsd + params.commissionUsd - carryBenefit
  );
  const stopRiskUsd = Math.max(1e-9, Math.abs(params.stopRiskUsd));
  const costRatio = Number((frictionUsd / stopRiskUsd).toFixed(4));

  if (subHourlyBlocked) {
    return {
      passed: false,
      frictionUsd: Number(frictionUsd.toFixed(4)),
      stopRiskUsd: Number(stopRiskUsd.toFixed(4)),
      costRatio,
      maxCostRatio,
      subHourlyBlocked: true,
      reason: `Sub-hourly timeframe ${tfUpper} prohibited in LIVE execution (friction gate).`,
    };
  }

  const passed = costRatio <= maxCostRatio;
  return {
    passed,
    frictionUsd: Number(frictionUsd.toFixed(4)),
    stopRiskUsd: Number(stopRiskUsd.toFixed(4)),
    costRatio,
    maxCostRatio,
    subHourlyBlocked: false,
    reason: passed
      ? `Friction cR=${costRatio.toFixed(4)} <= ${maxCostRatio.toFixed(2)}`
      : `Friction cR=${costRatio.toFixed(4)} exceeds limit ${maxCostRatio.toFixed(2)}`,
  };
}

export type RgDecisionOutcome8 =
  | 'APPROVE'
  | 'APPROVE_WITH_RESTRICTIONS'
  | 'WAIT'
  | 'REJECT'
  | 'RESTRICT'
  | 'SUSPEND'
  | 'HALT'
  | 'REASSESS';

export interface RgDecisionClassification {
  outcome: RgDecisionOutcome8;
  canIssueGrant: boolean;
  reasons: string[];
  restrictions: string[];
}

export interface RiskAuthorizationDecision {
  authorized: boolean;
  grantState: 'GRANTED' | 'REJECTED';
  rgDecisionOutcome?: RgDecisionOutcome8;
  steps: AuthorizationCheckStepResult[];
  failedStep?: AuthorizationStepId;
  reason: string;
  authorization?: ShortLivedAuthorizationToken;
  rejection?: RiskRejectionRecord;
}

export function classifyRiskGuardianDecision8(params: {
  authorized: boolean;
  killSwitchActive: boolean;
  dailyLossBreached: boolean;
  failedStep?: AuthorizationStepId;
  executionMode?: 'PAPER' | 'SHADOW' | 'ASSISTED' | 'LIVE';
  macroBlackoutActive?: boolean;
  volatilityShockActive?: boolean;
  calibrationSampleCount?: number;
  mcdeEnvelope?: McdeRiskGuardianEnvelope | null;
}): RgDecisionClassification {
  const reasons: string[] = [];
  const restrictions: string[] = [];

  if (params.killSwitchActive || params.dailyLossBreached) {
    return {
      outcome: 'HALT',
      canIssueGrant: false,
      reasons: [
        params.killSwitchActive
          ? 'Global Kill Switch active'
          : 'Daily drawdown hard stop breached',
      ],
      restrictions: ['ALL_NEW_RISK_BLOCKED'],
    };
  }

  if (!params.authorized) {
    if (params.failedStep === 'EXCHANGE_HEALTH_AND_ORDER_FILTERS') {
      return {
        outcome: 'SUSPEND',
        canIssueGrant: false,
        reasons: ['Broker/venue health or environment gate failed'],
        restrictions: ['VENUE_SUSPENDED_UNTIL_RECONCILED'],
      };
    }
    if (params.failedStep === 'MARKET_DATA_FRESHNESS') {
      return {
        outcome: 'WAIT',
        canIssueGrant: false,
        reasons: ['Market feed stale or MCDE OHLCV quarantined'],
        restrictions: ['WAIT_FOR_CLEAN_BAR'],
      };
    }
    if (params.failedStep === 'FEES_AND_SLIPPAGE_CHECK' && params.volatilityShockActive) {
      return {
        outcome: 'RESTRICT',
        canIssueGrant: false,
        reasons: ['Friction or volatility shock threshold exceeded'],
        restrictions: ['REDUCE_SIZE_OR_HIGHER_TIMEFRAME'],
      };
    }
    return {
      outcome: 'REJECT',
      canIssueGrant: false,
      reasons: [`Failed Risk Guardian step: ${params.failedStep ?? 'POLICY_VETO'}`],
      restrictions: [],
    };
  }

  if (params.macroBlackoutActive) {
    return {
      outcome: 'WAIT',
      canIssueGrant: false,
      reasons: ['RG-04 scheduled macro blackout window active'],
      restrictions: ['HOLD_NON_REDUCING_ENTRIES'],
    };
  }

  if (typeof params.calibrationSampleCount === 'number' && params.calibrationSampleCount < 30) {
    restrictions.push(`Calibration OOS samples N=${params.calibrationSampleCount} < 30 (Research/Paper only)`);
  }
  if (params.executionMode !== 'LIVE') {
    restrictions.push('Bounded to Paper/Shadow research posture (ATLAS_LIVE_TRADING_ENABLED=false)');
  }
  if (params.mcdeEnvelope) {
    if ((params.mcdeEnvelope.sweepTrapScore ?? 0) >= 0.55) {
      restrictions.push(
        `MCDE ${params.mcdeEnvelope.sweepTrapDirection ?? 'SWEEP'} trap caution (score=${(params.mcdeEnvelope.sweepTrapScore ?? 0).toFixed(2)})`
      );
    }
    if (params.mcdeEnvelope.absorptionReversalAlert) {
      restrictions.push('MCDE absorption reversal alert active');
    }
  }
  if (params.volatilityShockActive) {
    return {
      outcome: 'REASSESS',
      canIssueGrant: false,
      reasons: ['Elevated volatility shock requires risk re-evaluation'],
      restrictions,
    };
  }

  if (restrictions.length > 0) {
    return {
      outcome: 'APPROVE_WITH_RESTRICTIONS',
      canIssueGrant: true,
      reasons: ['Cleared 8-step Risk Guardian pipeline under active safety restrictions'],
      restrictions,
    };
  }

  return {
    outcome: 'APPROVE',
    canIssueGrant: true,
    reasons: ['Cleared all 8-step Risk Guardian dimensions without restrictions'],
    restrictions: [],
  };
}

const DEFAULT_AUTH_TTL_SEC = 30;

const ALLOWED_RISK_GRANT_TRANSITIONS: Record<RiskGrantState, readonly RiskGrantState[]> = {
  REQUESTED: ['GRANTED', 'REJECTED'],
  REJECTED: ['CLOSED'],
  GRANTED: ['CONSUMED', 'EXPIRED', 'REVOKED', 'RECONCILIATION_REQUIRED'],
  CONSUMED: ['RECONCILIATION_REQUIRED', 'CLOSED'],
  EXPIRED: ['CLOSED'],
  REVOKED: ['RECONCILIATION_REQUIRED', 'CLOSED'],
  RECONCILIATION_REQUIRED: ['CLOSED'],
  CLOSED: [],
};

function computeFallbackCanonicalDigest(payload: RiskGrantCanonicalPayload): string {
  const canonical = `${payload.authorizationId}|${payload.nonce}|${payload.actorId}|${payload.symbol}|${payload.side}|${payload.quantity}|${payload.price}|${payload.expiresAtMs}`;
  return `auth_${sha256Hex(canonical).slice(0, 32)}`;
}

export function transitionRiskGrantState(
  token: ShortLivedAuthorizationToken,
  nextState: RiskGrantState,
  reason: string,
  nowIso: string
): { ok: boolean; token: ShortLivedAuthorizationToken; error?: string } {
  const allowed = ALLOWED_RISK_GRANT_TRANSITIONS[token.grantState] ?? [];
  if (!allowed.includes(nextState)) {
    return {
      ok: false,
      token,
      error: `Illegal Risk Grant FSM transition ${token.grantState} -> ${nextState} for ${token.authorizationId}`,
    };
  }
  token.grantHistory = [
    ...(token.grantHistory ?? []),
    {
      from: token.grantState,
      to: nextState,
      reason,
      atIso: nowIso,
    },
  ];
  token.grantState = nextState;
  if (nextState === 'CONSUMED') {
    token.consumed = true;
    token.consumedAtIso = nowIso;
  } else if (nextState === 'REVOKED') {
    token.revokedAtIso = nowIso;
    token.revocationReason = reason;
  }
  return { ok: true, token };
}

export function revokeAuthorizationToken(
  token: ShortLivedAuthorizationToken,
  reason: string,
  nowIso: string = new Date().toISOString()
): boolean {
  if (token.grantState !== 'GRANTED') return false;
  return transitionRiskGrantState(token, 'REVOKED', reason, nowIso).ok;
}

export function evaluateRiskAuthorizationPipeline(
  input: RiskAuthorizationPipelineInput
): RiskAuthorizationDecision {
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ttlSec = Math.max(5, Math.min(300, input.ttlSec ?? DEFAULT_AUTH_TTL_SEC));
  const notionalUsd = Number((input.quantity * input.price).toFixed(2));
  const steps: AuthorizationCheckStepResult[] = [];

  // 1. Identity and Strategy Permission
  const idPermOk = input.actorHasExecutePermission && input.strategyEnabled !== false;
  steps.push({
    stepNumber: 1,
    stepId: 'IDENTITY_AND_STRATEGY_PERMISSION',
    label: 'Identity & Strategy Permission',
    passed: idPermOk,
    detail: idPermOk
      ? `Principal ${input.actorRole} authorized; strategy active`
      : !input.actorHasExecutePermission
      ? `Role ${input.actorRole} lacks ORDER_EXECUTE permission`
      : 'Strategy is paused or disabled',
  });

  // 2. Market Data Freshness & MCDE OHLCV Integrity Quarantine
  const ms = input.marketState;
  const mcde = input.mcdeEnvelope ?? null;
  const mcdeIntegrityFail = Boolean(mcde && !mcde.dataIntegrityPassed && !input.isRiskReducingClose);
  const freshnessOk = (!ms || (ms.validAndFresh && !ms.noNewEntry)) && !mcdeIntegrityFail;
  const mcdeMeta = mcde
    ? ` · MCDE ATR14=${mcde.atr14}, FVG(+${mcde.activeBullishFvgCount ?? 0}/-${mcde.activeBearishFvgCount ?? 0}), sweep=${(mcde.sweepTrapScore ?? 0).toFixed(2)}`
    : '';
  steps.push({
    stepNumber: 2,
    stepId: 'MARKET_DATA_FRESHNESS',
    label: 'Market Data Freshness',
    passed: freshnessOk,
    detail: freshnessOk
      ? ms
        ? `ARATE seq #${ms.sequence} fresh & valid${mcdeMeta}`
        : mcde
        ? `MCDE candle integrity verified (ATR14=${mcde.atr14}, FVG=+${mcde.activeBullishFvgCount ?? 0}/-${mcde.activeBearishFvgCount ?? 0}, sweep=${(mcde.sweepTrapScore ?? 0).toFixed(2)})`
        : 'Canonical market quote verified'
      : mcdeIntegrityFail && mcde
      ? `MCDE quarantined candle bar: ${mcde.quarantineReasons.join(', ') || 'INVALID_OHLCV'}`
      : `Quarantined: ${ms?.quarantineReason ?? 'STALE_OR_INVALID_FEED'}`,
  });

  // 3. Account and Balance Validation
  const marginReq = notionalUsd * 0.25;
  const balanceOk =
    Number.isFinite(input.quantity) &&
    input.quantity > 0 &&
    Number.isFinite(input.price) &&
    input.price > 0 &&
    (Boolean(input.isRiskReducingClose) || input.portfolioSnapshot.freeMarginUsd >= marginReq);
  steps.push({
    stepNumber: 3,
    stepId: 'ACCOUNT_AND_BALANCE_VALIDATION',
    label: 'Account & Balance Validation',
    passed: balanceOk,
    detail: balanceOk
      ? input.isRiskReducingClose
        ? `Risk-reducing flatten releases ~$${Math.round(marginReq).toLocaleString()} margin`
        : `Free margin $${Math.round(input.portfolioSnapshot.freeMarginUsd).toLocaleString()} covers req $${Math.round(marginReq).toLocaleString()}`
      : `Insufficient free margin ($${Math.round(input.portfolioSnapshot.freeMarginUsd).toLocaleString()} < $${Math.round(marginReq).toLocaleString()})`,
  });

  // 4. Position and Exposure Check
  const signedQtyDelta = input.side === 'BUY' ? input.quantity : -input.quantity;
  const nextQty = input.existingPositionQty + signedQtyDelta;
  const nextSymbolNotional = Math.abs(nextQty) * input.price;
  const equity = Math.max(1, input.portfolioSnapshot.equityUsd);
  const projectedConcentrationPct = (nextSymbolNotional / equity) * 100;
  const currentSymbolNotional = Math.abs(input.existingPositionQty) * input.price;
  const projectedGrossNotional =
    input.portfolioSnapshot.grossNotionalUsd - currentSymbolNotional + nextSymbolNotional;
  const projectedLeverage = projectedGrossNotional / equity;
  const exposureFinite =
    Number.isFinite(notionalUsd) &&
    Number.isFinite(input.limits.singleTicketLimitUsd) &&
    input.limits.singleTicketLimitUsd > 0 &&
    Number.isFinite(input.limits.maxGrossLeverage) &&
    input.limits.maxGrossLeverage > 0 &&
    Number.isFinite(input.limits.maxConcentrationPct) &&
    input.limits.maxConcentrationPct > 0 &&
    Number.isFinite(projectedLeverage) &&
    Number.isFinite(projectedConcentrationPct);

  // Correlation & Factor-Cluster Exposure Check when portfolio open positions are supplied
  let correlationClusterBreachReason: string | null = null;
  let projectedFactorPct: number | null = null;
  const targetFactor = mapSymbolToRiskFactor(input.symbol, input.assetClass);
  const effectiveFactorCapPct =
    typeof input.maxFactorClusterPct === 'number' && Number.isFinite(input.maxFactorClusterPct)
      ? input.maxFactorClusterPct
      : Math.max(55, input.limits.maxConcentrationPct);
  const effectivePairCorrLimit =
    typeof input.maxPairwiseStressCorrelation === 'number' && Number.isFinite(input.maxPairwiseStressCorrelation)
      ? input.maxPairwiseStressCorrelation
      : 0.72;
  const effectivePairExposureCapPct =
    typeof input.maxCorrelatedPairExposurePct === 'number' && Number.isFinite(input.maxCorrelatedPairExposurePct)
      ? input.maxCorrelatedPairExposurePct
      : Math.max(40, input.limits.maxConcentrationPct);

  if (input.openPositions && !input.isRiskReducingClose && nextSymbolNotional > currentSymbolNotional) {
    const targetSign = Math.sign(nextQty);
    let existingOtherFactorGrossUsd = 0;
    for (const pos of input.openPositions) {
      if (pos.symbol.toUpperCase() === input.symbol.toUpperCase()) continue;
      if (mapSymbolToRiskFactor(pos.symbol, pos.category) === targetFactor) {
        existingOtherFactorGrossUsd += Math.abs(pos.marketValueUsd);
      }
      const sameDir = Math.sign(pos.quantity) === targetSign && targetSign !== 0;
      const pairCorr = classifyRiskFactorAndStressCorrelation(input.symbol, pos.symbol);
      const effectiveStress = sameDir ? pairCorr.stress : -pairCorr.stress;
      const combinedPairPct = ((Math.abs(pos.marketValueUsd) + nextSymbolNotional) / equity) * 100;
      if (effectiveStress >= effectivePairCorrLimit && combinedPairPct > effectivePairExposureCapPct) {
        correlationClusterBreachReason = `Correlated pair ${input.symbol} × ${pos.symbol} (stress r=${effectiveStress.toFixed(2)} >= ${effectivePairCorrLimit.toFixed(2)}, combined ${combinedPairPct.toFixed(1)}% > ${effectivePairExposureCapPct.toFixed(1)}%)`;
        break;
      }
    }
    projectedFactorPct = ((existingOtherFactorGrossUsd + nextSymbolNotional) / equity) * 100;
    if (!correlationClusterBreachReason && projectedFactorPct > effectiveFactorCapPct) {
      correlationClusterBreachReason = `Factor cluster ${targetFactor} projected ${projectedFactorPct.toFixed(1)}% > ${effectiveFactorCapPct.toFixed(1)}% cap`;
    }
  }

  const exposureOk =
    Boolean(input.isRiskReducingClose && Number.isFinite(input.quantity) && input.quantity > 0 && Number.isFinite(input.price) && input.price > 0) ||
    (exposureFinite &&
      notionalUsd <= input.limits.singleTicketLimitUsd &&
      projectedLeverage <= input.limits.maxGrossLeverage &&
      projectedConcentrationPct <= input.limits.maxConcentrationPct &&
      correlationClusterBreachReason === null);

  steps.push({
    stepNumber: 4,
    stepId: 'POSITION_AND_EXPOSURE_CHECK',
    label: 'Position & Exposure Check',
    passed: exposureOk,
    detail: exposureOk
      ? input.isRiskReducingClose
        ? `Risk-reducing close lowers leverage to ${projectedLeverage.toFixed(2)}x`
        : `Lev ${projectedLeverage.toFixed(2)}x <= ${input.limits.maxGrossLeverage}x · Conc ${projectedConcentrationPct.toFixed(1)}% <= ${input.limits.maxConcentrationPct}%${
            projectedFactorPct !== null ? ` · Factor ${targetFactor} ${projectedFactorPct.toFixed(1)}%` : ''
          }`
      : correlationClusterBreachReason ??
        `Exposure breach: Notional $${notionalUsd.toLocaleString()}, Lev ${projectedLeverage.toFixed(2)}x, Conc ${projectedConcentrationPct.toFixed(1)}%`,
  });

  // 5. Position Size and Stop Validation (+ MCDE ATR Floor, Exhaustion Veto & Optional Fractional Kelly Risk Cap)
  const stopPx =
    typeof input.stopPrice === 'number'
      ? input.stopPrice
      : input.candidate?.stopPrice !== undefined
      ? Number(input.candidate.stopPrice)
      : undefined;
  let stopOk = Number.isFinite(input.price) && input.price > 0;
  let stopDetail = stopOk ? 'Manual ticket — standard pre-trade collar applied' : 'Invalid reference price';
  if (stopPx !== undefined) {
    if (!Number.isFinite(stopPx) || stopPx <= 0 || !Number.isFinite(input.price) || input.price <= 0) {
      stopOk = false;
      stopDetail = `Invalid non-finite or non-positive stop $${String(stopPx)} for ${input.side} @ $${String(input.price)}`;
    } else {
      const validDirection =
        (input.side === 'BUY' && stopPx < input.price) ||
        (input.side === 'SELL' && stopPx > input.price);
      const stopDistPct = Math.abs(input.price - stopPx) / input.price;
      stopOk = validDirection && stopDistPct >= 0.0005 && stopDistPct <= 0.25;
      stopDetail = stopOk
        ? `Stop $${stopPx} validated (${(stopDistPct * 100).toFixed(2)}% risk distance)`
        : `Invalid stop $${stopPx} for ${input.side} @ $${input.price}`;

      if (stopOk && !input.isRiskReducingClose) {
        const stopRiskUsd = Math.abs(input.price - stopPx) * input.quantity;
        const stopRiskPct = (stopRiskUsd / equity) * 100;
        if (
          typeof input.maxRiskPerTradePct === 'number' &&
          Number.isFinite(input.maxRiskPerTradePct) &&
          input.maxRiskPerTradePct > 0 &&
          stopRiskPct > input.maxRiskPerTradePct
        ) {
          stopOk = false;
          stopDetail = `Stop-defined trade risk ${stopRiskPct.toFixed(2)}% exceeds maxRiskPerTradePct (${input.maxRiskPerTradePct.toFixed(2)}%)`;
        } else if (
          typeof input.calibratedWinRate === 'number' &&
          Number.isFinite(input.calibratedWinRate) &&
          typeof input.calibratedPayoffR === 'number' &&
          Number.isFinite(input.calibratedPayoffR)
        ) {
          const kelly = computeFractionalKelly({
            winProbability: input.calibratedWinRate,
            winPayoffR: input.calibratedPayoffR,
            kellyMultiplier: 0.25,
            maxRiskPerTradePct: input.maxRiskPerTradePct ?? 1.5,
          });
          const kellyCapPct = kelly.authorizedRiskFraction * 100;
          if (!kelly.positiveEdge || stopRiskPct > kellyCapPct + 1e-6) {
            stopOk = false;
            stopDetail = !kelly.positiveEdge
              ? `Fractional Kelly edge non-positive (raw f*=${kelly.rawKellyFraction.toFixed(4)})`
              : `Stop risk ${stopRiskPct.toFixed(2)}% exceeds 0.25x Fractional Kelly cap ${kellyCapPct.toFixed(2)}%`;
          } else {
            stopDetail = `${stopDetail} · Risk ${stopRiskPct.toFixed(2)}% <= Kelly ${kellyCapPct.toFixed(2)}%`;
          }
        }
      }
    }
  }
  if (mcde && !input.isRiskReducingClose) {
    const opposingSweepTrap =
      (mcde.sweepTrapScore ?? 0) >= 0.7 &&
      ((input.side === 'BUY' && mcde.sweepTrapDirection === 'BEARISH_UPPER_SWEEP') ||
        (input.side === 'SELL' && mcde.sweepTrapDirection === 'BULLISH_LOWER_SWEEP'));
    if (mcde.exhaustionVetoActive) {
      stopOk = false;
      stopDetail = `MCDE exhaustion veto active: ${mcde.exhaustionVetoReason ?? 'CLIMACTIC_EXHAUSTION_ABSORPTION'}`;
    } else if (opposingSweepTrap) {
      stopOk = false;
      stopDetail = `MCDE liquidity sweep trap veto: ${mcde.sweepTrapDirection} (score=${(mcde.sweepTrapScore ?? 0).toFixed(2)}) opposes ${input.side} entry`;
    } else if (stopOk && stopPx !== undefined) {
      const actualStopDist = Math.abs(input.price - stopPx);
      if (actualStopDist + 1e-9 < mcde.minAtrStopDistance) {
        stopOk = false;
        stopDetail = `Stop distance ${actualStopDist.toFixed(6)} below MCDE minimum ${mcde.minAtrStopMultiplier}x ATR14 (${mcde.minAtrStopDistance.toFixed(6)})`;
      }
    }
  }
  steps.push({
    stepNumber: 5,
    stepId: 'POSITION_SIZE_AND_STOP_VALIDATION',
    label: 'Position Size & Stop Validation',
    passed: stopOk,
    detail: stopDetail,
  });

  // 6. Daily Loss and Max Drawdown Triggers
  const observedDrawdownPct = Math.max(
    Number.isFinite(input.currentDrawdownPct) ? (input.currentDrawdownPct as number) : 0,
    Number.isFinite(input.portfolioSnapshot.dailyDrawdownPct)
      ? input.portfolioSnapshot.dailyDrawdownPct
      : 0
  );
  const maxDdBreached =
    !input.isRiskReducingClose &&
    typeof input.maxDrawdownPct === 'number' &&
    Number.isFinite(input.maxDrawdownPct) &&
    input.maxDrawdownPct > 0 &&
    observedDrawdownPct >= input.maxDrawdownPct;

  const drawdownOk =
    !input.killSwitchActive &&
    !input.portfolioSnapshot.dailyLossBreached &&
    !maxDdBreached &&
    Number.isFinite(input.portfolioSnapshot.var99Usd) &&
    Number.isFinite(input.limits.var99LimitUsd) &&
    input.limits.var99LimitUsd > 0 &&
    input.portfolioSnapshot.var99Usd <= input.limits.var99LimitUsd * 1.15;
  steps.push({
    stepNumber: 6,
    stepId: 'DAILY_LOSS_AND_DRAWDOWN_LIMITS',
    label: 'Daily Loss & Drawdown Limits',
    passed: drawdownOk,
    detail: drawdownOk
      ? `Kill Switch CLEAR · Daily PnL $${Math.round(input.portfolioSnapshot.dailyPnlUsd).toLocaleString()} · DD ${observedDrawdownPct.toFixed(2)}%`
      : input.killSwitchActive
      ? 'KILL SWITCH ACTIVE — all new executions blocked'
      : maxDdBreached
      ? `Max drawdown trigger hit (${observedDrawdownPct.toFixed(2)}% >= ${input.maxDrawdownPct!.toFixed(2)}% halt ceiling)`
      : 'Daily loss stop or VaR limit breached',
  });

  // 7. Fees, Slippage & Friction Cost Ratio Gate (cR <= 0.10 + sub-hourly live block)
  const netEdgeBps =
    typeof input.expectedNetEdgeBps === 'number'
      ? input.expectedNetEdgeBps
      : input.candidate
      ? parseFloat(input.candidate.expectedNetEdge)
      : undefined;
  const edgePositive =
    typeof netEdgeBps === 'number' && Number.isFinite(netEdgeBps)
      ? netEdgeBps > 0
      : (input.estimatedFeeBps ?? 4) + (input.estimatedSlippageBps ?? 2.5) <= 45;

  const stopPxForRisk = input.stopPrice ?? (input.candidate ? Number(input.candidate.stopPrice) : undefined);
  let frictionCheck: FrictionGateResult | null = null;
  if (stopPxForRisk && stopPxForRisk > 0 && Math.abs(input.price - stopPxForRisk) > 1e-9) {
    const spreadUsd = notionalUsd * ((ms?.spreadBps ?? 1.5) / 10000);
    const feeUsd = notionalUsd * ((input.estimatedFeeBps ?? 3.5) / 10000);
    const slipUsd = notionalUsd * ((input.estimatedSlippageBps ?? 2.0) / 10000);
    const stopRiskUsd = Math.abs(input.price - stopPxForRisk) * input.quantity;
    frictionCheck = evaluateFrictionGate({
      spreadUsd,
      slippageUsd: slipUsd,
      commissionUsd: feeUsd,
      expectedCarryUsd: input.expectedCarryUsd ?? 0,
      stopRiskUsd,
      timeframe: input.timeframe ?? ms?.timeframe,
      executionMode: input.executionMode,
      maxCostRatio: 0.10,
    });
  } else if (input.executionMode === 'LIVE' && input.timeframe) {
    frictionCheck = evaluateFrictionGate({
      spreadUsd: 0,
      slippageUsd: 0,
      commissionUsd: 0,
      stopRiskUsd: Math.max(1, notionalUsd * 0.01),
      timeframe: input.timeframe,
      executionMode: 'LIVE',
    });
  }

  const feeSlipOk = edgePositive && (frictionCheck === null || frictionCheck.passed);
  steps.push({
    stepNumber: 7,
    stepId: 'FEES_AND_SLIPPAGE_CHECK',
    label: 'Fees & Slippage Check',
    passed: feeSlipOk,
    detail: !edgePositive
      ? typeof netEdgeBps === 'number'
        ? `Expected Net Edge ${netEdgeBps.toFixed(2)} bps <= 0`
        : 'Estimated fee & slippage exceeds bound'
      : frictionCheck && !frictionCheck.passed
      ? frictionCheck.reason
      : typeof netEdgeBps === 'number'
      ? `Expected Net Edge ${netEdgeBps.toFixed(2)} bps${frictionCheck ? ` · ${frictionCheck.reason}` : ''}`
      : `Fee & slippage drag within bound${frictionCheck ? ` · ${frictionCheck.reason}` : ''}`,
  });

  // 8. Exchange Health, Connector Capability Registry & Environment Separation
  const adapter = input.brokerAdapter;
  const symbolUncertain = adapter?.uncertainSymbols.includes(input.symbol) ?? false;
  const minNotionalFilterOk = notionalUsd >= 10;
  const adapterHealthy =
    !adapter || (adapter.enabled && adapter.sessionStatus === 'CONNECTED' && !symbolUncertain);

  const effectiveEnv: BrokerVaultEnvironment =
    input.targetEnvironment ??
    (input.executionMode === 'LIVE' ? 'LIVE_PRODUCTION' : 'SANDBOX_PAPER');
  const liveLockViolated =
    effectiveEnv === 'LIVE_PRODUCTION' && !Boolean(input.liveTradingEnabled);
  const capCheck = input.connectorCapability
    ? validateConnectorOrderCapability(input.connectorCapability, {
        assetClass:
          input.assetClass ??
          input.connectorCapability.supportedAssetClasses[0] ??
          'Forex',
        orderType: input.orderType,
        notionalUsd,
        environment: effectiveEnv,
        liveTradingEnabled: Boolean(input.liveTradingEnabled),
        postOnly: input.postOnly,
      })
    : null;

  const exchangeOk =
    adapterHealthy &&
    minNotionalFilterOk &&
    !liveLockViolated &&
    (capCheck === null || capCheck.allowed);

  steps.push({
    stepNumber: 8,
    stepId: 'EXCHANGE_HEALTH_AND_ORDER_FILTERS',
    label: 'Exchange Health & Order Filters',
    passed: exchangeOk,
    detail: exchangeOk
      ? `${adapter?.venueName ?? input.connectorCapability?.displayName ?? 'PAPER_VENUE'} CONNECTED · LOT_SIZE & MIN_NOTIONAL ($${notionalUsd.toLocaleString()} >= $10)${
          capCheck ? ` · ${capCheck.reason}` : ' passed'
        }`
      : liveLockViolated
      ? `LIVE_ENVIRONMENT_LOCKED: LIVE_PRODUCTION blocked while ATLAS_LIVE_TRADING_ENABLED !== "true"`
      : capCheck && !capCheck.allowed
      ? capCheck.reason
      : !minNotionalFilterOk
      ? `Order notional $${notionalUsd} violates MIN_NOTIONAL ($10)`
      : `Venue ${adapter?.adapterId ?? 'UNKNOWN'} ${adapter?.sessionStatus ?? 'UNHEALTHY'} / symbol halted`,
  });

  // 9. RG-04 Fundamental Event-Risk Window Check (active when activeEventWindows is supplied)
  if (input.activeEventWindows !== undefined) {
    const evEval = evaluateEventRiskWindows({
      windows: input.activeEventWindows,
      symbol: input.symbol,
      assetClass: input.assetClass,
      nowIso,
    });
    const throttledTicketLimitUsd =
      evEval.maxNotionalScalar > 0 && evEval.maxNotionalScalar < 1
        ? input.limits.singleTicketLimitUsd * evEval.maxNotionalScalar
        : input.limits.singleTicketLimitUsd;
    const blockedByActiveEvent =
      evEval.blockNewRiskIncreasingEntries && !Boolean(input.isRiskReducingClose);
    const blockedByThrottle =
      !Boolean(input.isRiskReducingClose) &&
      evEval.maxNotionalScalar < 1 &&
      evEval.maxNotionalScalar > 0 &&
      notionalUsd > throttledTicketLimitUsd;
    const eventRiskPassed = !blockedByActiveEvent && !blockedByThrottle;

    steps.push({
      stepNumber: 9,
      stepId: 'EVENT_RISK_WINDOW_CHECK',
      label: 'Event Risk Window Check (RG-04)',
      passed: eventRiskPassed,
      detail: input.isRiskReducingClose
        ? `Risk-reducing close permitted cleanly (${evEval.phase})`
        : blockedByActiveEvent
        ? `BLOCK_NEW_ENTRY: ${evEval.reasons[0]}`
        : blockedByThrottle
        ? `PRE/POST_EVENT throttle cap $${Math.round(throttledTicketLimitUsd).toLocaleString()} exceeded ($${Math.round(notionalUsd).toLocaleString()})`
        : evEval.reasons[0] ?? 'RG-04 event risk windows clear',
    });
  }

  const nonce =
    input.nonce?.trim() ||
    sha256Hex(
      `${input.decisionId ?? ''}:${input.candidate?.candidateId ?? ''}:${input.symbol}:${input.side}:${input.quantity}:${input.price}:${nowMs}`
    ).slice(0, 24);

  const failed = steps.find((s) => !s.passed);
  if (failed) {
    const rejHash = sha256Hex(`${input.symbol}:${input.actorId}:${nowMs}:${failed.stepId}:${nonce}`)
      .slice(0, 6)
      .toUpperCase();
    const rejection: RiskRejectionRecord = {
      rejectionId: `REJ-${nowMs.toString(36).toUpperCase()}-${rejHash}`,
      decisionId: input.decisionId,
      candidateId: input.candidate?.candidateId,
      dossierId: input.dossierId,
      correlationId: input.correlationId,
      symbol: input.symbol,
      side: input.side,
      quantity: input.quantity,
      notionalUsd,
      strategyId: input.candidate?.strategyId,
      failedStep: failed.stepId,
      grantState: 'REJECTED',
      reason: `${failed.stepId}: ${failed.detail}`,
      steps,
      timestampIso: nowIso,
    };
    return {
      authorized: false,
      grantState: 'REJECTED',
      steps,
      failedStep: failed.stepId,
      reason: rejection.reason,
      rejection,
    };
  }

  const authorizationId = `AUTH-${nowMs.toString(36).toUpperCase()}-${sha256Hex(
    `${input.symbol}:${input.actorId}:${nowMs}:${nonce}`
  )
    .slice(0, 8)
    .toUpperCase()}`;
  const expiresAtMs = nowMs + ttlSec * 1000;

  const canonicalFields: RiskGrantCanonicalPayload = {
    authorizationId,
    nonce,
    actorId: input.actorId,
    symbol: input.symbol,
    side: input.side,
    quantity: input.quantity,
    price: input.price,
    expiresAtMs,
  };

  let signature = '';
  let keyId = 'domain-digest-v1';
  let signatureAlg: ShortLivedAuthorizationToken['signatureAlg'] = 'DOMAIN_CANONICAL_DIGEST';

  if (input.signer) {
    const signed = input.signer(canonicalFields);
    signature = signed.signatureB64;
    keyId = signed.keyId;
    signatureAlg = signed.alg;
  } else {
    signature = computeFallbackCanonicalDigest(canonicalFields);
  }

  const authorization: ShortLivedAuthorizationToken = {
    authorizationId,
    nonce,
    keyId,
    signatureAlg,
    grantState: 'GRANTED',
    grantHistory: [
      {
        from: 'REQUESTED',
        to: 'GRANTED',
        reason: 'Cleared 8-step Risk Guardian authorization checks',
        atIso: nowIso,
      },
    ],
    orgId: input.orgId,
    candidateId: input.candidate?.candidateId,
    decisionId: input.decisionId,
    dossierId: input.dossierId,
    correlationId: input.correlationId,
    actorId: input.actorId,
    strategyId: input.candidate?.strategyId,
    symbol: input.symbol,
    side: input.side,
    quantity: input.quantity,
    price: input.price,
    notionalUsd,
    isRiskReducingClose: Boolean(input.isRiskReducingClose),
    limitsSnapshot: { ...input.limits },
    issuedAtIso: nowIso,
    expiresAtMs,
    ttlSec,
    singleUse: true,
    consumed: false,
    signature,
  };

  return {
    authorized: true,
    grantState: 'GRANTED',
    steps,
    reason: `Short-lived single-use authorization ${authorizationId} issued (${signatureAlg}, TTL ${ttlSec}s)`,
    authorization,
  };
}

/**
 * Execution Gateway validation before forwarding to OMS / Exchange.
 * Enforces Risk Grant FSM state, 96-bit nonce replay rejection, parameter binding, and ECDSA P-256 verification.
 */
export function verifyAndConsumeAuthorizationToken(params: {
  token: ShortLivedAuthorizationToken;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  actorId?: string;
  price?: number;
  maxPriceDriftPct?: number;
  killSwitchActive?: boolean;
  nowMs?: number;
  verifier?: (fields: RiskGrantCanonicalPayload, signatureB64: string) => boolean;
  requireAsymmetricSig?: boolean;
  isNonceUsed?: (nonce: string) => boolean;
  onConsumeNonce?: (nonce: string) => void;
}): { valid: boolean; reason: string } {
  const { token, symbol, side, quantity } = params;
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (params.killSwitchActive && !token.isRiskReducingClose) {
    return {
      valid: false,
      reason: `KILL_SWITCH_ACTIVE: Execution blocked for ${token.authorizationId}`,
    };
  }
  if (token.grantState === 'REVOKED') {
    return { valid: false, reason: `Authorization ${token.authorizationId} was REVOKED (${token.revocationReason ?? 'kill-switch/admin'})` };
  }
  if (token.consumed || token.grantState === 'CONSUMED') {
    return { valid: false, reason: `Authorization ${token.authorizationId} already consumed (single-use)` };
  }
  if (token.grantState !== 'GRANTED') {
    return { valid: false, reason: `Authorization ${token.authorizationId} is in non-usable state ${token.grantState}` };
  }
  if (!Number.isFinite(nowMs) || !Number.isFinite(token.expiresAtMs) || nowMs > token.expiresAtMs) {
    transitionRiskGrantState(token, 'EXPIRED', 'Token TTL elapsed before consumption', nowIso);
    return { valid: false, reason: `Authorization ${token.authorizationId} expired` };
  }
  if (params.isNonceUsed && params.isNonceUsed(token.nonce)) {
    return { valid: false, reason: `Authorization nonce replay detected on ${token.authorizationId}` };
  }
  if (params.actorId && token.actorId && params.actorId !== token.actorId) {
    return {
      valid: false,
      reason: `Actor mismatch (${params.actorId}) against authorization ${token.authorizationId} (${token.actorId})`,
    };
  }
  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    token.symbol !== symbol ||
    token.side !== side ||
    Math.abs(token.quantity - quantity) > 1e-6
  ) {
    return {
      valid: false,
      reason: `Order parameters (${side} ${quantity} ${symbol}) mismatch authorization ${token.authorizationId}`,
    };
  }
  if (
    params.price !== undefined &&
    Number.isFinite(params.price) &&
    params.price > 0 &&
    Number.isFinite(token.price) &&
    token.price > 0
  ) {
    const maxDriftPct = params.maxPriceDriftPct ?? 2.0;
    const driftPct = (Math.abs(params.price - token.price) / token.price) * 100;
    if (driftPct > maxDriftPct) {
      return {
        valid: false,
        reason: `Order price ${params.price} drifted ${driftPct.toFixed(2)}% > ${maxDriftPct}% from authorized price ${token.price} on ${token.authorizationId}`,
      };
    }
  }

  if (params.requireAsymmetricSig && token.signatureAlg !== 'ECDSA-P256-SHA256') {
    return {
      valid: false,
      reason: `Execution Gateway requires asymmetric ECDSA-P256-SHA256 signature on ${token.authorizationId}`,
    };
  }

  const canonicalFields: RiskGrantCanonicalPayload = {
    authorizationId: token.authorizationId,
    nonce: token.nonce,
    actorId: token.actorId,
    symbol: token.symbol,
    side: token.side,
    quantity: token.quantity,
    price: token.price,
    expiresAtMs: token.expiresAtMs,
  };

  if (token.signatureAlg === 'ECDSA-P256-SHA256') {
    if (!params.verifier || !params.verifier(canonicalFields, token.signature)) {
      return { valid: false, reason: `Invalid ECDSA-P256 signature on ${token.authorizationId}` };
    }
  } else {
    const expectedSig = computeFallbackCanonicalDigest(canonicalFields);
    if (token.signature !== expectedSig) {
      return { valid: false, reason: `Invalid cryptographic signature on ${token.authorizationId}` };
    }
  }

  params.onConsumeNonce?.(token.nonce);
  transitionRiskGrantState(token, 'CONSUMED', 'Verified and consumed by Execution Gateway', nowIso);
  return { valid: true, reason: `Execution Gateway verified & consumed ${token.authorizationId}` };
}
