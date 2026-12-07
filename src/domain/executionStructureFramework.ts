// Pure Domain Layer — Execution Friction, Dealing Range Theory, FVG Consequent Encroachment & 3-Gate Audit
// Integrates "Trading Execution & Market Structure Framework" & Master V1 Specification Equations.
// Zero I/O, Zero process.env, Zero framework/Node imports.

import type { Candle } from '../types/atlas.ts';
import { sha256Hex } from './auditChain.ts';
import { computeKaufmanEfficiencyRatio } from './quantAnalytics.ts';

export { computeKaufmanEfficiencyRatio };

export type DealingRangeQuadrant =
  | 'DEEP_DISCOUNT_0_25'
  | 'DISCOUNT_25_50'
  | 'PREMIUM_50_75'
  | 'DEEP_PREMIUM_75_100'
  | 'OUTSIDE_RANGE_ABOVE'
  | 'OUTSIDE_RANGE_BELOW';

export interface FrictionCalibrationInput {
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  side: 'BUY' | 'SELL';
  quantityUnits: number;
  spreadPrice: number;
  commissionRoundTripUsd: number;
  slippageRoundTripUsd?: number;
  dailySwapUsdPerNight?: number;
  expectedHoldNights?: number;
  includesWednesdayRollover?: boolean;
  isSwapFreeAccount?: boolean;
  swapFreeGraceNights?: number;
  swapFreeAdminFeeUsdPerNight?: number;
  estimatedWinRate?: number; // 0..1
}

export interface FrictionCalibrationResult {
  riskUsd: number;
  rewardUsd: number;
  rewardToRiskWg: number;
  spreadCostUsd: number;
  commissionUsd: number;
  slippageUsd: number;
  overnightSwapCostUsd: number;
  totalFrictionUsd: number;
  riskUnitFrictionShareCr: number;
  crWithinInstitutionalLimit: boolean;
  breakEvenWinRatePbe: number;
  netExpectancyR: number;
  holdingHorizonVerdict:
    | 'INTRADAY_SCALP_VIABLE'
    | 'DAY_TRADE_ACCEPTABLE'
    | 'SWING_CARRY_SENSITIVE'
    | 'FRICTION_PROHIBITIVE';
  rationale: string;
}

export interface DealingRangeAssessment {
  swingLow: number;
  swingHigh: number;
  rangeSpan: number;
  q25DeepDiscountBoundary: number;
  equilibrium50: number;
  q75DeepPremiumBoundary: number;
  currentPrice: number;
  rangePositionPct: number;
  quadrant: DealingRangeQuadrant;
  structuralDiscountValidForLong: boolean;
  structuralPremiumValidForShort: boolean;
}

export interface FvgConsequentEncroachmentAssessment {
  fvgId?: string;
  direction: 'BULLISH' | 'BEARISH';
  zoneLow: number;
  zoneHigh: number;
  consequentEncroachment50: number;
  interactionStatus:
    | 'UNMITIGATED'
    | 'WICK_REJECTED_AT_CE'
    | 'BODY_CLOSED_INTO_CE'
    | 'BODY_CLOSED_THROUGH_INVALIDATED';
  lastTouchBarIndex: number | null;
  respectsCeMidpoint: boolean;
}

export interface WickVsBodyClassification {
  levelPrice: number;
  direction: 'ABOVE_RESISTANCE' | 'BELOW_SUPPORT';
  classification: 'WICK_SWEEP_REJECTION' | 'CANDLE_BODY_ACCEPTANCE' | 'NO_INTERACTION';
  barIndex: number;
  wickExtensionPct: number;
  bodyCloseBeyond: boolean;
  explanation: string;
}

export interface ThreeBinaryGatesInput {
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  hasStructuralThesis: boolean;
  opposingLiquidityTargetPrice: number | null;
  entryType: 'CONFIRMATION_LTF' | 'BLIND_ZONE_TOUCH_LIMIT';
  hasLtfShiftOrBodyConfirmation: boolean;
  hasObjectiveInvalidationBoundary: boolean;
  widenStopAttempted?: boolean;
}

export interface ThreeBinaryGatesResult {
  gate1DirectionPassed: boolean;
  gate1Reason: string;
  gate2ConfirmationPassed: boolean;
  gate2Reason: string;
  gate3InvalidationPassed: boolean;
  gate3Reason: string;
  allThreeGatesPassed: boolean;
  executionDecision: 'AUTHORIZED' | 'BLOCKED_PRE_TRADE';
  blockingReasons: string[];
}

export interface PreExecutionFourPointInput {
  gates: ThreeBinaryGatesResult;
  dealingRange: DealingRangeAssessment;
  ceAssessment?: FvgConsequentEncroachmentAssessment | null;
  friction: FrictionCalibrationResult;
  side: 'BUY' | 'SELL';
}

export interface ProcessRuleAdherenceGrade {
  gradeId: string;
  contextScore: number; // 0..25
  triggerScore: number; // 0..25
  riskScore: number; // 0..25
  frictionScore: number; // 0..25
  totalScore: number; // 0..100
  letterGrade: 'A' | 'B' | 'C' | 'D' | 'F';
  outcomeIndependent: true;
  allFourPointsPassed: boolean;
  findings: string[];
  auditDigest: string;
}

/**
 * §08 Microprice: P_micro = (P_bid * Q_ask + P_ask * Q_bid) / (Q_bid + Q_ask)
 */
export function computeMicroprice(
  bidPrice: number,
  askPrice: number,
  bidSize: number,
  askSize: number
): number {
  const denom = Math.max(0, bidSize) + Math.max(0, askSize);
  if (denom <= 1e-12) {
    return Number(((bidPrice + askPrice) / 2).toFixed(6));
  }
  const micro = (bidPrice * Math.max(0, askSize) + askPrice * Math.max(0, bidSize)) / denom;
  return Number(micro.toFixed(6));
}

/**
 * Execution Friction & Holding-Horizon Calibration:
 *   c_R = TotalCost / Risk($)
 *   p_BE = (1 + c_R) / (1 + W_g)
 *   E_net[R] = p * (W_g + 1) - (1 + c_R)
 * Includes 5:00 PM NY rollover, Wednesday 3x swap, and swap-free grace/admin fee modeling.
 */
export function computeFrictionCalibration(
  input: FrictionCalibrationInput
): FrictionCalibrationResult {
  const qty = Math.max(1e-9, input.quantityUnits);
  const stopDist = Math.abs(input.entryPrice - input.stopLossPrice);
  const targetDist = Math.abs(input.takeProfitPrice - input.entryPrice);

  const riskUsd = Math.max(1e-6, stopDist * qty);
  const rewardUsd = Math.max(0, targetDist * qty);
  const rewardToRiskWg = Number((rewardUsd / riskUsd).toFixed(4));

  const spreadCostUsd = Math.max(0, input.spreadPrice) * qty;
  const commissionUsd = Math.max(0, input.commissionRoundTripUsd);
  const slippageUsd = Math.max(0, input.slippageRoundTripUsd ?? 0);

  const nights = Math.max(0, Math.floor(input.expectedHoldNights ?? 0));
  let overnightSwapCostUsd = 0;

  if (nights > 0) {
    if (input.isSwapFreeAccount) {
      const grace = Math.max(0, Math.floor(input.swapFreeGraceNights ?? 5));
      const chargeableNights = Math.max(0, nights - grace);
      const adminFee = Math.max(0, input.swapFreeAdminFeeUsdPerNight ?? 0);
      overnightSwapCostUsd = chargeableNights * adminFee;
    } else {
      const baseSwap = Math.max(0, input.dailySwapUsdPerNight ?? 0);
      const extraWedMultiplier = input.includesWednesdayRollover ? 2 : 0; // Wednesday = 3x (1 normal + 2 extra)
      overnightSwapCostUsd = (nights + extraWedMultiplier) * baseSwap;
    }
  }

  const totalFrictionUsd = Number(
    (spreadCostUsd + commissionUsd + slippageUsd + overnightSwapCostUsd).toFixed(4)
  );
  const riskUnitFrictionShareCr = Number((totalFrictionUsd / riskUsd).toFixed(4));
  const crWithinInstitutionalLimit = riskUnitFrictionShareCr <= 0.10;

  const breakEvenWinRatePbe =
    rewardToRiskWg > 0
      ? Number(Math.min(1, (1 + riskUnitFrictionShareCr) / (1 + rewardToRiskWg)).toFixed(4))
      : 1;

  const p = Math.min(1, Math.max(0, input.estimatedWinRate ?? 0.45));
  const netExpectancyR = Number(
    (p * (rewardToRiskWg + 1) - (1 + riskUnitFrictionShareCr)).toFixed(4)
  );

  let holdingHorizonVerdict: FrictionCalibrationResult['holdingHorizonVerdict'];
  if (riskUnitFrictionShareCr > 0.25) {
    holdingHorizonVerdict = 'FRICTION_PROHIBITIVE';
  } else if (riskUnitFrictionShareCr > 0.10) {
    holdingHorizonVerdict = nights >= 1 ? 'SWING_CARRY_SENSITIVE' : 'DAY_TRADE_ACCEPTABLE';
  } else if (nights >= 2) {
    holdingHorizonVerdict = 'SWING_CARRY_SENSITIVE';
  } else {
    holdingHorizonVerdict = 'INTRADAY_SCALP_VIABLE';
  }

  const rationale = `c_R=${riskUnitFrictionShareCr.toFixed(3)} (${crWithinInstitutionalLimit ? '<= 0.10 pass' : '> 0.10 elevated'}), p_BE=${(breakEvenWinRatePbe * 100).toFixed(1)}%, E_net=${netExpectancyR >= 0 ? '+' : ''}${netExpectancyR.toFixed(3)}R`;

  return {
    riskUsd: Number(riskUsd.toFixed(4)),
    rewardUsd: Number(rewardUsd.toFixed(4)),
    rewardToRiskWg,
    spreadCostUsd: Number(spreadCostUsd.toFixed(4)),
    commissionUsd: Number(commissionUsd.toFixed(4)),
    slippageUsd: Number(slippageUsd.toFixed(4)),
    overnightSwapCostUsd: Number(overnightSwapCostUsd.toFixed(4)),
    totalFrictionUsd,
    riskUnitFrictionShareCr,
    crWithinInstitutionalLimit,
    breakEvenWinRatePbe,
    netExpectancyR,
    holdingHorizonVerdict,
    rationale,
  };
}

/**
 * Dealing Range Theory (DRT) Quadrants:
 *   0% - 25%: Deep Discount (Optimal Long)
 *  25% - 50%: Discount
 *  50% - 75%: Premium
 *  75% - 100%: Deep Premium (Optimal Short)
 */
export function computeDealingRangeQuadrants(params: {
  swingLow: number;
  swingHigh: number;
  currentPrice: number;
}): DealingRangeAssessment {
  const low = Math.min(params.swingLow, params.swingHigh);
  const high = Math.max(params.swingLow, params.swingHigh);
  const span = Math.max(1e-9, high - low);
  const q25 = low + span * 0.25;
  const eq = low + span * 0.5;
  const q75 = low + span * 0.75;
  const pct = Number((((params.currentPrice - low) / span) * 100).toFixed(2));

  let quadrant: DealingRangeQuadrant;
  if (params.currentPrice < low) {
    quadrant = 'OUTSIDE_RANGE_BELOW';
  } else if (params.currentPrice > high) {
    quadrant = 'OUTSIDE_RANGE_ABOVE';
  } else if (pct <= 25) {
    quadrant = 'DEEP_DISCOUNT_0_25';
  } else if (pct < 50) {
    quadrant = 'DISCOUNT_25_50';
  } else if (pct <= 75) {
    quadrant = 'PREMIUM_50_75';
  } else {
    quadrant = 'DEEP_PREMIUM_75_100';
  }

  return {
    swingLow: Number(low.toFixed(6)),
    swingHigh: Number(high.toFixed(6)),
    rangeSpan: Number(span.toFixed(6)),
    q25DeepDiscountBoundary: Number(q25.toFixed(6)),
    equilibrium50: Number(eq.toFixed(6)),
    q75DeepPremiumBoundary: Number(q75.toFixed(6)),
    currentPrice: Number(params.currentPrice.toFixed(6)),
    rangePositionPct: pct,
    quadrant,
    structuralDiscountValidForLong: params.currentPrice <= eq,
    structuralPremiumValidForShort: params.currentPrice >= eq,
  };
}

/**
 * Fair Value Gap (FVG) Consequent Encroachment (CE = 50% midpoint) assessment.
 */
export function evaluateFvgConsequentEncroachment(params: {
  fvgId?: string;
  direction: 'BULLISH' | 'BEARISH';
  zoneLow: number;
  zoneHigh: number;
  candles: Candle[];
  originBarIndex?: number;
}): FvgConsequentEncroachmentAssessment {
  const low = Math.min(params.zoneLow, params.zoneHigh);
  const high = Math.max(params.zoneLow, params.zoneHigh);
  const ce = Number(((low + high) / 2).toFixed(6));
  const startIdx =
    params.originBarIndex !== undefined ? Math.max(0, params.originBarIndex + 1) : 0;

  let status: FvgConsequentEncroachmentAssessment['interactionStatus'] = 'UNMITIGATED';
  let lastTouchBarIndex: number | null = null;

  for (let i = startIdx; i < params.candles.length; i++) {
    const c = params.candles[i];
    if (params.direction === 'BULLISH') {
      if (c.low <= high) {
        lastTouchBarIndex = i;
        if (c.close < low) {
          status = 'BODY_CLOSED_THROUGH_INVALIDATED';
          break;
        }
        if (c.close < ce) {
          status = 'BODY_CLOSED_INTO_CE';
        } else if (c.low <= ce && c.close >= ce) {
          status = 'WICK_REJECTED_AT_CE';
        }
      }
    } else {
      if (c.high >= low) {
        lastTouchBarIndex = i;
        if (c.close > high) {
          status = 'BODY_CLOSED_THROUGH_INVALIDATED';
          break;
        }
        if (c.close > ce) {
          status = 'BODY_CLOSED_INTO_CE';
        } else if (c.high >= ce && c.close <= ce) {
          status = 'WICK_REJECTED_AT_CE';
        }
      }
    }
  }

  return {
    fvgId: params.fvgId,
    direction: params.direction,
    zoneLow: low,
    zoneHigh: high,
    consequentEncroachment50: ce,
    interactionStatus: status,
    lastTouchBarIndex,
    respectsCeMidpoint:
      status === 'UNMITIGATED' || status === 'WICK_REJECTED_AT_CE',
  };
}

/**
 * Classifies Wick Sweep + Rejection vs Candle-Body Acceptance at a structural boundary.
 */
export function classifyWickVsBodyAcceptance(params: {
  levelPrice: number;
  direction: 'ABOVE_RESISTANCE' | 'BELOW_SUPPORT';
  candles: Candle[];
}): WickVsBodyClassification {
  if (params.candles.length === 0) {
    return {
      levelPrice: params.levelPrice,
      direction: params.direction,
      classification: 'NO_INTERACTION',
      barIndex: -1,
      wickExtensionPct: 0,
      bodyCloseBeyond: false,
      explanation: 'No candles available.',
    };
  }

  const idx = params.candles.length - 1;
  const bar = params.candles[idx];
  const level = params.levelPrice;
  const range = Math.max(1e-9, bar.high - bar.low);

  if (params.direction === 'ABOVE_RESISTANCE') {
    const piercedAbove = bar.high > level;
    const bodyClosedAbove = bar.close > level;
    const wickExt = Math.max(0, bar.high - Math.max(bar.open, bar.close));
    const wickPct = Number(((wickExt / range) * 100).toFixed(2));
    if (!piercedAbove) {
      return {
        levelPrice: level,
        direction: params.direction,
        classification: 'NO_INTERACTION',
        barIndex: idx,
        wickExtensionPct: wickPct,
        bodyCloseBeyond: false,
        explanation: 'High did not pierce resistance level.',
      };
    }
    if (bodyClosedAbove) {
      return {
        levelPrice: level,
        direction: params.direction,
        classification: 'CANDLE_BODY_ACCEPTANCE',
        barIndex: idx,
        wickExtensionPct: wickPct,
        bodyCloseBeyond: true,
        explanation: `Candle body closed at ${bar.close} above ${level} confirming acceptance.`,
      };
    }
    return {
      levelPrice: level,
      direction: params.direction,
      classification: 'WICK_SWEEP_REJECTION',
      barIndex: idx,
      wickExtensionPct: wickPct,
      bodyCloseBeyond: false,
      explanation: `Wick swept ${bar.high} above ${level} but body rejected back to ${bar.close} (liquidity sweep).`,
    };
  }

  const piercedBelow = bar.low < level;
  const bodyClosedBelow = bar.close < level;
  const wickExt = Math.max(0, Math.min(bar.open, bar.close) - bar.low);
  const wickPct = Number(((wickExt / range) * 100).toFixed(2));
  if (!piercedBelow) {
    return {
      levelPrice: level,
      direction: params.direction,
      classification: 'NO_INTERACTION',
      barIndex: idx,
      wickExtensionPct: wickPct,
      bodyCloseBeyond: false,
      explanation: 'Low did not pierce support level.',
    };
  }
  if (bodyClosedBelow) {
    return {
      levelPrice: level,
      direction: params.direction,
      classification: 'CANDLE_BODY_ACCEPTANCE',
      barIndex: idx,
      wickExtensionPct: wickPct,
      bodyCloseBeyond: true,
      explanation: `Candle body closed at ${bar.close} below ${level} confirming acceptance.`,
    };
  }
  return {
    levelPrice: level,
    direction: params.direction,
    classification: 'WICK_SWEEP_REJECTION',
    barIndex: idx,
    wickExtensionPct: wickPct,
    bodyCloseBeyond: false,
    explanation: `Wick swept ${bar.low} below ${level} but body reclaimed ${bar.close} (stop run / rejection).`,
  };
}

/**
 * The Three Binary Pre-Trade Checks:
 *  Gate 1 — Direction (Structural Thesis & Opposing Liquidity Target)
 *  Gate 2 — Confirmation (Trigger Inside Context — strictly blocks blind zone touch limit orders)
 *  Gate 3 — Invalidation (Objective structural falsification boundary, no stop widening)
 */
export function evaluateThreeBinaryGates(
  input: ThreeBinaryGatesInput
): ThreeBinaryGatesResult {
  const blockingReasons: string[] = [];

  // Gate 1: Direction
  const validTargetDirection =
    input.opposingLiquidityTargetPrice !== null &&
    Number.isFinite(input.opposingLiquidityTargetPrice) &&
    (input.side === 'BUY'
      ? input.opposingLiquidityTargetPrice > input.entryPrice
      : input.opposingLiquidityTargetPrice < input.entryPrice);

  const gate1DirectionPassed = Boolean(input.hasStructuralThesis && validTargetDirection);
  const gate1Reason = gate1DirectionPassed
    ? `Structural ${input.side} thesis verified toward opposing liquidity @ ${input.opposingLiquidityTargetPrice}.`
    : !input.hasStructuralThesis
    ? 'Missing verified structural directional thesis.'
    : 'Opposing liquidity target price is missing or misaligned with trade direction.';
  if (!gate1DirectionPassed) blockingReasons.push(gate1Reason);

  // Gate 2: Confirmation (Blind touch limit orders strictly blocked)
  const gate2ConfirmationPassed =
    input.entryType === 'CONFIRMATION_LTF' && input.hasLtfShiftOrBodyConfirmation;
  const gate2Reason =
    input.entryType === 'BLIND_ZONE_TOUCH_LIMIT'
      ? 'BLOCKED: Blind limit orders at zone touch are prohibited; await LTF structural shift or body rejection.'
      : !input.hasLtfShiftOrBodyConfirmation
      ? 'BLOCKED: Awaiting LTF market-structure shift or candle-body close confirmation inside context.'
      : 'LTF trigger confirmation inside structural context verified.';
  if (!gate2ConfirmationPassed) blockingReasons.push(gate2Reason);

  // Gate 3: Invalidation
  const validStopSide =
    input.side === 'BUY'
      ? input.stopLossPrice < input.entryPrice
      : input.stopLossPrice > input.entryPrice;
  const stopWidened = Boolean(input.widenStopAttempted);
  const gate3InvalidationPassed =
    Boolean(input.hasObjectiveInvalidationBoundary) && validStopSide && !stopWidened;
  const gate3Reason = stopWidened
    ? 'BLOCKED: Post-entry stop-loss widening violates hard invalidation discipline.'
    : !input.hasObjectiveInvalidationBoundary
    ? 'Missing objective structural invalidation boundary.'
    : !validStopSide
    ? `Stop-loss ${input.stopLossPrice} is on the invalid side of entry ${input.entryPrice} for ${input.side}.`
    : `Hard structural invalidation anchored at ${input.stopLossPrice}.`;
  if (!gate3InvalidationPassed) blockingReasons.push(gate3Reason);

  const allThreeGatesPassed =
    gate1DirectionPassed && gate2ConfirmationPassed && gate3InvalidationPassed;

  return {
    gate1DirectionPassed,
    gate1Reason,
    gate2ConfirmationPassed,
    gate2Reason,
    gate3InvalidationPassed,
    gate3Reason,
    allThreeGatesPassed,
    executionDecision: allThreeGatesPassed ? 'AUTHORIZED' : 'BLOCKED_PRE_TRADE',
    blockingReasons,
  };
}

/**
 * Unified 4-Point Pre-Execution Check & Outcome-Independent Process Grading:
 *  1. Context (DRT + optional FVG CE)
 *  2. Trigger (Confirmation inside context)
 *  3. Risk (Objective invalidation + R:R >= 1.5)
 *  4. Friction (c_R <= 0.10 + positive net expectancy)
 * Process grade is strictly deterministic and NEVER inspects realized PnL outcome.
 */
export function gradeProcessAdherence(
  input: PreExecutionFourPointInput
): ProcessRuleAdherenceGrade {
  const findings: string[] = [];

  // 1. Context (0..25)
  const drtAligned =
    input.side === 'BUY'
      ? input.dealingRange.structuralDiscountValidForLong
      : input.dealingRange.structuralPremiumValidForShort;
  const ceAligned = input.ceAssessment ? input.ceAssessment.respectsCeMidpoint : true;
  let contextScore = 0;
  if (input.gates.gate1DirectionPassed) contextScore += 10;
  if (drtAligned) contextScore += 10;
  else findings.push(`Context penalty: ${input.side} entry sits outside favorable DRT zone (${input.dealingRange.quadrant}).`);
  if (ceAligned) contextScore += 5;
  else findings.push('Context penalty: FVG Consequent Encroachment (50% CE) failed.');

  // 2. Trigger (0..25)
  const triggerScore = input.gates.gate2ConfirmationPassed ? 25 : 0;
  if (!input.gates.gate2ConfirmationPassed) {
    findings.push(input.gates.gate2Reason);
  }

  // 3. Risk (0..25)
  let riskScore = 0;
  if (input.gates.gate3InvalidationPassed) riskScore += 15;
  else findings.push(input.gates.gate3Reason);

  if (input.friction.rewardToRiskWg >= 2.0) {
    riskScore += 10;
  } else if (input.friction.rewardToRiskWg >= 1.5) {
    riskScore += 6;
  } else {
    findings.push(`Risk penalty: W_g (${input.friction.rewardToRiskWg.toFixed(2)}R) below 1.50R floor.`);
  }

  // 4. Friction (0..25)
  let frictionScore = 0;
  if (input.friction.crWithinInstitutionalLimit) {
    frictionScore += 15;
  } else {
    findings.push(`Friction penalty: c_R=${input.friction.riskUnitFrictionShareCr.toFixed(3)} exceeds 0.10 ceiling.`);
  }
  if (input.friction.netExpectancyR > 0) {
    frictionScore += 10;
  } else {
    findings.push(`Friction penalty: Net expectancy ${input.friction.netExpectancyR.toFixed(3)}R <= 0.`);
  }

  const totalScore = contextScore + triggerScore + riskScore + frictionScore;
  const letterGrade: ProcessRuleAdherenceGrade['letterGrade'] =
    totalScore >= 90
      ? 'A'
      : totalScore >= 75
      ? 'B'
      : totalScore >= 60
      ? 'C'
      : totalScore >= 40
      ? 'D'
      : 'F';

  const allFourPointsPassed =
    drtAligned &&
    ceAligned &&
    input.gates.allThreeGatesPassed &&
    input.friction.crWithinInstitutionalLimit &&
    input.friction.netExpectancyR > 0;

  const canonical = JSON.stringify({
    side: input.side,
    contextScore,
    triggerScore,
    riskScore,
    frictionScore,
    cr: input.friction.riskUnitFrictionShareCr,
  });

  return {
    gradeId: `PROC-${sha256Hex(canonical).slice(0, 10).toUpperCase()}`,
    contextScore,
    triggerScore,
    riskScore,
    frictionScore,
    totalScore,
    letterGrade,
    outcomeIndependent: true,
    allFourPointsPassed,
    findings,
    auditDigest: `0x${sha256Hex(canonical)}`,
  };
}
