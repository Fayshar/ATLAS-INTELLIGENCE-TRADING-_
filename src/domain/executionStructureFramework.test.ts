import { describe, expect, it } from 'vitest';
import {
  classifyWickVsBodyAcceptance,
  computeDealingRangeQuadrants,
  computeFrictionCalibration,
  computeMicroprice,
  evaluateFvgConsequentEncroachment,
  evaluateThreeBinaryGates,
  gradeProcessAdherence,
} from './executionStructureFramework.ts';

describe('Execution Friction, Structure & Three Binary Pre-Trade Gates', () => {
  it('computes exact friction share c_R, break-even win rate p_BE, E_net[R], and Wednesday 3x swap', () => {
    // Entry 2650, SL 2640 (risk = $10/oz * 10 oz = $100), TP 2670 (W_g = 2.0)
    // Spread 0.40 * 10 = $4, commission = $3, slippage = $1 -> total = $8 => c_R = 0.08 <= 0.10
    const res = computeFrictionCalibration({
      entryPrice: 2650,
      stopLossPrice: 2640,
      takeProfitPrice: 2670,
      side: 'BUY',
      quantityUnits: 10,
      spreadPrice: 0.4,
      commissionRoundTripUsd: 3,
      slippageRoundTripUsd: 1,
      expectedHoldNights: 0,
      estimatedWinRate: 0.45,
    });

    expect(res.riskUsd).toBe(100);
    expect(res.rewardToRiskWg).toBe(2);
    expect(res.totalFrictionUsd).toBe(8);
    expect(res.riskUnitFrictionShareCr).toBe(0.08);
    expect(res.crWithinInstitutionalLimit).toBe(true);
    // p_BE = (1 + 0.08) / (1 + 2) = 1.08 / 3 = 0.36
    expect(res.breakEvenWinRatePbe).toBe(0.36);
    // E_net = 0.45*(2+1) - (1 + 0.08) = 1.35 - 1.08 = 0.27R
    expect(res.netExpectancyR).toBe(0.27);

    // Wednesday 3x rollover adds 2 extra nights of swap carry
    const wedRes = computeFrictionCalibration({
      entryPrice: 2650,
      stopLossPrice: 2640,
      takeProfitPrice: 2670,
      side: 'BUY',
      quantityUnits: 10,
      spreadPrice: 0.4,
      commissionRoundTripUsd: 3,
      dailySwapUsdPerNight: 5,
      expectedHoldNights: 1,
      includesWednesdayRollover: true,
    });
    // 1 night + 2 extra Wed nights = 3 * 5 = $15 overnight swap
    expect(wedRes.overnightSwapCostUsd).toBe(15);
    expect(wedRes.riskUnitFrictionShareCr).toBeGreaterThan(0.1);
  });

  it('computes Microprice weighted by opposite-side queue depth', () => {
    const pMicro = computeMicroprice(100, 102, 80, 20);
    // (100*20 + 102*80) / 100 = 101.6
    expect(pMicro).toBe(101.6);
  });

  it('evaluates Dealing Range Theory (DRT) Quadrants and FVG Consequent Encroachment (50% CE)', () => {
    const drtDeepDiscount = computeDealingRangeQuadrants({
      swingLow: 2600,
      swingHigh: 2700,
      currentPrice: 2620,
    });
    expect(drtDeepDiscount.equilibrium50).toBe(2650);
    expect(drtDeepDiscount.quadrant).toBe('DEEP_DISCOUNT_0_25');
    expect(drtDeepDiscount.structuralDiscountValidForLong).toBe(true);
    expect(drtDeepDiscount.structuralPremiumValidForShort).toBe(false);

    const fvg = evaluateFvgConsequentEncroachment({
      direction: 'BULLISH',
      zoneLow: 2610,
      zoneHigh: 2630,
      candles: [
        { time: 't0', open: 2635, high: 2640, low: 2618, close: 2626, volume: 100 }, // low 2618 <= CE 2620, close >= CE
      ],
    });
    expect(fvg.consequentEncroachment50).toBe(2620);
    expect(fvg.interactionStatus).toBe('WICK_REJECTED_AT_CE');
    expect(fvg.respectsCeMidpoint).toBe(true);
  });

  it('distinguishes wick sweep rejection from candle-body acceptance', () => {
    const sweep = classifyWickVsBodyAcceptance({
      levelPrice: 2600,
      direction: 'BELOW_SUPPORT',
      candles: [{ time: 't0', open: 2603, high: 2606, low: 2594, close: 2602, volume: 120 }],
    });
    expect(sweep.classification).toBe('WICK_SWEEP_REJECTION');

    const bodyAccept = classifyWickVsBodyAcceptance({
      levelPrice: 2600,
      direction: 'BELOW_SUPPORT',
      candles: [{ time: 't0', open: 2603, high: 2604, low: 2591, close: 2593, volume: 120 }],
    });
    expect(bodyAccept.classification).toBe('CANDLE_BODY_ACCEPTANCE');
  });

  it('blocks blind zone-touch limit orders and stop-widening via Three Binary Pre-Trade Gates and grades process independently of outcome', () => {
    const blindTouch = evaluateThreeBinaryGates({
      side: 'BUY',
      entryPrice: 2620,
      stopLossPrice: 2610,
      takeProfitPrice: 2660,
      hasStructuralThesis: true,
      opposingLiquidityTargetPrice: 2660,
      entryType: 'BLIND_ZONE_TOUCH_LIMIT',
      hasLtfShiftOrBodyConfirmation: false,
      hasObjectiveInvalidationBoundary: true,
    });
    expect(blindTouch.gate2ConfirmationPassed).toBe(false);
    expect(blindTouch.executionDecision).toBe('BLOCKED_PRE_TRADE');

    const authorized = evaluateThreeBinaryGates({
      side: 'BUY',
      entryPrice: 2620,
      stopLossPrice: 2610,
      takeProfitPrice: 2660,
      hasStructuralThesis: true,
      opposingLiquidityTargetPrice: 2660,
      entryType: 'CONFIRMATION_LTF',
      hasLtfShiftOrBodyConfirmation: true,
      hasObjectiveInvalidationBoundary: true,
      widenStopAttempted: false,
    });
    expect(authorized.allThreeGatesPassed).toBe(true);
    expect(authorized.executionDecision).toBe('AUTHORIZED');

    const dealingRange = computeDealingRangeQuadrants({
      swingLow: 2600,
      swingHigh: 2700,
      currentPrice: 2620,
    });
    const friction = computeFrictionCalibration({
      entryPrice: 2620,
      stopLossPrice: 2610,
      takeProfitPrice: 2660,
      side: 'BUY',
      quantityUnits: 10,
      spreadPrice: 0.3,
      commissionRoundTripUsd: 2,
      estimatedWinRate: 0.45,
    });

    const gradeA = gradeProcessAdherence({
      gates: authorized,
      dealingRange,
      friction,
      side: 'BUY',
    });
    expect(gradeA.outcomeIndependent).toBe(true);
    expect(gradeA.letterGrade).toBe('A');
    expect(gradeA.allFourPointsPassed).toBe(true);

    const gradeBlind = gradeProcessAdherence({
      gates: blindTouch,
      dealingRange,
      friction,
      side: 'BUY',
    });
    expect(gradeBlind.totalScore).toBeLessThan(gradeA.totalScore);
    expect(gradeBlind.allFourPointsPassed).toBe(false);
  });
});
