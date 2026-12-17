export type AutonomousTradeActionKind =
  | 'OPEN_BUY'
  | 'OPEN_SELL'
  | 'CLOSE_LONG_SELL'
  | 'CLOSE_SHORT_BUY'
  | 'SCALE_IN_BUY'
  | 'SCALE_IN_SELL'
  | 'HOLD_EXISTING';

export interface AutonomousTradeDecisionInput {
  existingPositionQty: number;
  candidateSide: 'BUY' | 'SELL';
  arbitrationConfidencePct: number;
  targetEntryQty: number;
  maxPositionNotionalUsd: number;
  currentPrice: number;
  minFlipConfidencePct?: number;
}

export interface AutonomousTradeDecisionPlan {
  action: AutonomousTradeActionKind;
  orderSide: 'BUY' | 'SELL' | null;
  orderQuantity: number;
  isPositionExit: boolean;
  reason: string;
}

/**
 * Pure domain decision planner for autonomous BUY/SELL execution:
 * - Opens new BUY/SELL when flat
 * - Automatically SELLS to close an open LONG on opposing bearish signal >= threshold
 * - Automatically BUYS to cover an open SHORT on opposing bullish signal >= threshold
 * - Scales in safely within concentration caps or holds existing position
 */
export function evaluateAutonomousTradeAction(
  input: AutonomousTradeDecisionInput
): AutonomousTradeDecisionPlan {
  const minFlipConfidence = input.minFlipConfidencePct ?? 62;
  const eps = 1e-8;
  const qty = input.existingPositionQty;
  const price = Math.max(1e-6, input.currentPrice);
  const currentNotional = Math.abs(qty) * price;

  if (Math.abs(qty) <= eps) {
    return {
      action: input.candidateSide === 'BUY' ? 'OPEN_BUY' : 'OPEN_SELL',
      orderSide: input.candidateSide,
      orderQuantity: input.targetEntryQty,
      isPositionExit: false,
      reason: `Flat book: opening autonomous ${input.candidateSide} entry`,
    };
  }

  // Open LONG receiving opposing SELL signal -> autonomous SELL exit
  if (qty > eps && input.candidateSide === 'SELL') {
    if (input.arbitrationConfidencePct >= minFlipConfidence) {
      return {
        action: 'CLOSE_LONG_SELL',
        orderSide: 'SELL',
        orderQuantity: Math.abs(qty),
        isPositionExit: true,
        reason: `Opposing SELL signal (${input.arbitrationConfidencePct.toFixed(1)}% >= ${minFlipConfidence}%) triggered autonomous LONG exit`,
      };
    }
    return {
      action: 'HOLD_EXISTING',
      orderSide: null,
      orderQuantity: 0,
      isPositionExit: false,
      reason: `Holding LONG: opposing SELL confidence ${input.arbitrationConfidencePct.toFixed(1)}% below exit threshold ${minFlipConfidence}%`,
    };
  }

  // Open SHORT receiving opposing BUY signal -> autonomous BUY cover
  if (qty < -eps && input.candidateSide === 'BUY') {
    if (input.arbitrationConfidencePct >= minFlipConfidence) {
      return {
        action: 'CLOSE_SHORT_BUY',
        orderSide: 'BUY',
        orderQuantity: Math.abs(qty),
        isPositionExit: true,
        reason: `Opposing BUY signal (${input.arbitrationConfidencePct.toFixed(1)}% >= ${minFlipConfidence}%) triggered autonomous SHORT cover`,
      };
    }
    return {
      action: 'HOLD_EXISTING',
      orderSide: null,
      orderQuantity: 0,
      isPositionExit: false,
      reason: `Holding SHORT: opposing BUY confidence ${input.arbitrationConfidencePct.toFixed(1)}% below cover threshold ${minFlipConfidence}%`,
    };
  }

  // Same-direction position: scale in if comfortably below concentration ceiling
  const nextNotional = currentNotional + input.targetEntryQty * price;
  if (nextNotional <= input.maxPositionNotionalUsd) {
    return {
      action: input.candidateSide === 'BUY' ? 'SCALE_IN_BUY' : 'SCALE_IN_SELL',
      orderSide: input.candidateSide,
      orderQuantity: input.targetEntryQty,
      isPositionExit: false,
      reason: `Scaling in ${input.candidateSide} within $${Math.round(input.maxPositionNotionalUsd).toLocaleString()} sleeve cap`,
    };
  }

  return {
    action: 'HOLD_EXISTING',
    orderSide: null,
    orderQuantity: 0,
    isPositionExit: false,
    reason: `Position already at sleeve cap ($${Math.round(currentNotional).toLocaleString()} / $${Math.round(input.maxPositionNotionalUsd).toLocaleString()})`,
  };
}
