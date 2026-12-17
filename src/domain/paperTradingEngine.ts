// Pure Domain Layer — Zero I/O, Zero Framework Dependencies
import { MarketAsset, Order, OrderBookEntry } from '../types/atlas';
import { OrderIntentInput, resolveCanonicalAssetSymbol } from './riskInvariants.ts';

export interface PaperRiskLimits {
  singleTicketLimitUsd: number;
  maxGrossLeverage: number;
  var99LimitUsd: number;
  dailyLossLimitUsd: number;
  maxConcentrationPct: number;
}

export const DEFAULT_PAPER_RISK_LIMITS: PaperRiskLimits = {
  singleTicketLimitUsd: 2_500_000,
  maxGrossLeverage: 10.0,
  var99LimitUsd: 75_000,
  dailyLossLimitUsd: 50_000,
  maxConcentrationPct: 45,
};

export const INITIAL_PAPER_CAPITAL_USD = 10_000_000;

export interface PaperPosition {
  symbol: string;
  category: MarketAsset['category'];
  quantity: number; // positive = LONG, negative = SHORT
  avgEntryPrice: number;
  markPrice: number;
  marketValueUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number;
  realizedPnlUsd: number;
  totalFeesUsd: number;
  concentrationPct: number;
}

export interface PaperFillRecord {
  fillId: string;
  orderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: Order['type'];
  quantity: number;
  executedPrice: number;
  notionalUsd: number;
  feeBps: number;
  feeUsd: number;
  slippageBps: number;
  realizedPnlDeltaUsd: number;
  venue: string;
  executionMode: Order['executionMode'];
  timestamp: string;
  occurredAtIso?: string;
  decisionId?: string;
  authorizationId?: string;
  correlationId?: string;
  strategyId?: string;
  regime?: string;
  stopPrice?: number;
  takeProfitPrice?: number;
  exitReason?: 'MANUAL' | 'STOP_LOSS' | 'TAKE_PROFIT' | 'TRAILING_STOP' | 'AUTOPILOT' | 'SIGNAL_FLIP';
  realizedR?: number;
}

export interface AssetClassExposure {
  category: MarketAsset['category'];
  grossNotionalUsd: number;
  netNotionalUsd: number;
  sharePct: number;
  unrealizedPnlUsd: number;
}

export interface PortfolioRiskSnapshot {
  initialCapitalUsd: number;
  cashBalanceUsd: number;
  equityUsd: number;
  grossNotionalUsd: number;
  netNotionalUsd: number;
  marginUsedUsd: number;
  freeMarginUsd: number;
  grossLeverage: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  totalFeesUsd: number;
  financingUsd?: number;
  correctionsUsd?: number;
  dailyPnlUsd: number;
  var99Usd: number;
  expectedShortfall99Usd: number;
  varUtilizationPct: number;
  leverageUtilizationPct: number;
  dailyDrawdownPct: number;
  dailyLossBreached: boolean;
  exposuresByClass: AssetClassExposure[];
}

export interface PaperRiskGateResult {
  passed: boolean;
  code:
    | 'APPROVED'
    | 'KILL_SWITCH_ACTIVE'
    | 'INVALID_PARAMETERS'
    | 'NOTIONAL_CAP_EXCEEDED'
    | 'LEVERAGE_CAP_EXCEEDED'
    | 'CONCENTRATION_CAP_EXCEEDED'
    | 'DAILY_LOSS_STOP_REACHED';
  reason: string;
  notionalUsd: number;
  projectedLeverage: number;
  projectedConcentrationPct: number;
}

export type StressScenarioId =
  | 'CRYPTO_CRASH_15'
  | 'RATE_SHOCK_50BPS'
  | 'VOL_SURGE_40'
  | 'LIQUIDITY_CRISIS';

export interface StressTestScenarioResult {
  scenarioId: StressScenarioId;
  label: string;
  description: string;
  estimatedPnlImpactUsd: number;
  postShockEquityUsd: number;
  postShockVar99Usd: number;
  breachesVarLimit: boolean;
  breachesDailyStop: boolean;
  impactByClass: Array<{ category: MarketAsset['category']; impactUsd: number }>;
}

const ANNUAL_VOL_BY_CATEGORY: Record<MarketAsset['category'], number> = {
  Crypto: 0.54,
  Equities: 0.24,
  Forex: 0.085,
  Commodities: 0.19,
  Prediction: 0.42,
};

export function resolveVenueForSymbol(symbol: string): string {
  const canonical = resolveCanonicalAssetSymbol(symbol);
  if (canonical.includes('BTC') || canonical.includes('ETH') || canonical.includes('SOL')) {
    return 'BINANCE_INST';
  }
  if (canonical.includes('EUR') || canonical.includes('JPY') || canonical.includes('GBP')) {
    return 'LMAX_DIGITAL';
  }
  if (canonical.includes('GOLD') || canonical.includes('WTI')) {
    return 'CME_GLOBEX';
  }
  if (canonical.includes('FED') || canonical.includes('KX')) {
    return 'KALSHI_EVENT';
  }
  return 'NASDAQ_INET';
}

export function createSeededPaperState(assets: MarketAsset[]) {
  const findAsset = (sym: string) => assets.find((a) => a.symbol === sym);
  const btc = findAsset('BTC/USD');
  const eth = findAsset('ETH/USD');
  const nvda = findAsset('NVDA');
  const eur = findAsset('EUR/USD');
  const gold = findAsset('GOLD');

  const rawPositions: Array<{
    symbol: string;
    category: MarketAsset['category'];
    quantity: number;
    avgEntryPrice: number;
    realizedPnlUsd: number;
    totalFeesUsd: number;
  }> = [];

  if (btc) {
    rawPositions.push({
      symbol: btc.symbol,
      category: btc.category,
      quantity: 4.5,
      avgEntryPrice: Number((btc.price * 0.991).toFixed(btc.decimals)),
      realizedPnlUsd: 4820.5,
      totalFeesUsd: 165.4,
    });
  }
  if (eth) {
    rawPositions.push({
      symbol: eth.symbol,
      category: eth.category,
      quantity: 65,
      avgEntryPrice: Number((eth.price * 0.988).toFixed(eth.decimals)),
      realizedPnlUsd: 2640.0,
      totalFeesUsd: 92.8,
    });
  }
  if (nvda) {
    rawPositions.push({
      symbol: nvda.symbol,
      category: nvda.category,
      quantity: 1800,
      avgEntryPrice: Number((nvda.price * 0.985).toFixed(nvda.decimals)),
      realizedPnlUsd: 1890.0,
      totalFeesUsd: 78.2,
    });
  }
  if (eur) {
    rawPositions.push({
      symbol: eur.symbol,
      category: eur.category,
      quantity: -320000,
      avgEntryPrice: Number((eur.price * 1.0022).toFixed(eur.decimals)),
      realizedPnlUsd: 940.0,
      totalFeesUsd: 48.5,
    });
  }
  if (gold) {
    rawPositions.push({
      symbol: gold.symbol,
      category: gold.category,
      quantity: 95,
      avgEntryPrice: Number((gold.price * 0.996).toFixed(gold.decimals)),
      realizedPnlUsd: 1120.0,
      totalFeesUsd: 64.2,
    });
  }

  return rawPositions;
}

export interface StoredPositionLot {
  symbol: string;
  category: MarketAsset['category'];
  quantity: number;
  avgEntryPrice: number;
  realizedPnlUsd: number;
  totalFeesUsd: number;
  strategyId?: string;
  regime?: string;
  stopPrice?: number;
  takeProfitPrice?: number;
  openedAtIso?: string;
}

/**
 * Weighted-average / position-flip accounting invariant.
 * Returns updated lot + realized PnL delta from this fill (excluding fee, which is tracked in totalFeesUsd).
 */
export function applyFillToPositionLot(
  existingLot: StoredPositionLot | undefined,
  fill: {
    symbol: string;
    category: MarketAsset['category'];
    side: 'BUY' | 'SELL';
    quantity: number;
    executedPrice: number;
    feeUsd: number;
    strategyId?: string;
    regime?: string;
    stopPrice?: number;
    takeProfitPrice?: number;
    occurredAtIso?: string;
  }
): {
  nextLot: StoredPositionLot;
  realizedPnlDeltaUsd: number;
} {
  const signedFillQty = fill.side === 'BUY' ? fill.quantity : -fill.quantity;

  if (!existingLot || Math.abs(existingLot.quantity) < 1e-10) {
    return {
      nextLot: {
        symbol: fill.symbol,
        category: fill.category,
        quantity: Number(signedFillQty.toFixed(6)),
        avgEntryPrice: fill.executedPrice,
        realizedPnlUsd: existingLot?.realizedPnlUsd ?? 0,
        totalFeesUsd: Number(((existingLot?.totalFeesUsd ?? 0) + fill.feeUsd).toFixed(2)),
        strategyId: fill.strategyId ?? existingLot?.strategyId,
        regime: fill.regime ?? existingLot?.regime,
        stopPrice: fill.stopPrice,
        takeProfitPrice: fill.takeProfitPrice,
        openedAtIso: fill.occurredAtIso,
      },
      realizedPnlDeltaUsd: 0,
    };
  }

  const prevQty = existingLot.quantity;
  const sameDirection = (prevQty > 0 && signedFillQty > 0) || (prevQty < 0 && signedFillQty < 0);

  if (sameDirection) {
    const newQty = prevQty + signedFillQty;
    const weightedAvg =
      (Math.abs(prevQty) * existingLot.avgEntryPrice + Math.abs(signedFillQty) * fill.executedPrice) /
      Math.abs(newQty);
    return {
      nextLot: {
        ...existingLot,
        quantity: Number(newQty.toFixed(6)),
        avgEntryPrice: weightedAvg,
        totalFeesUsd: Number((existingLot.totalFeesUsd + fill.feeUsd).toFixed(2)),
        strategyId: fill.strategyId ?? existingLot.strategyId,
        regime: fill.regime ?? existingLot.regime,
        stopPrice: fill.stopPrice ?? existingLot.stopPrice,
        takeProfitPrice: fill.takeProfitPrice ?? existingLot.takeProfitPrice,
      },
      realizedPnlDeltaUsd: 0,
    };
  }

  // Opposite direction: partially close, fully close, or flip
  const closeQty = Math.min(Math.abs(prevQty), Math.abs(signedFillQty));
  const pnlPerUnit =
    prevQty > 0
      ? fill.executedPrice - existingLot.avgEntryPrice
      : existingLot.avgEntryPrice - fill.executedPrice;
  const realizedDelta = Number((closeQty * pnlPerUnit).toFixed(2));
  const remainingQty = prevQty + signedFillQty;

  const isFlipped =
    Math.abs(remainingQty) > 1e-10 &&
    ((prevQty > 0 && remainingQty < 0) || (prevQty < 0 && remainingQty > 0));
  const isClosed = Math.abs(remainingQty) <= 1e-10;

  return {
    nextLot: {
      ...existingLot,
      quantity: isClosed ? 0 : Number(remainingQty.toFixed(6)),
      avgEntryPrice: isClosed
        ? 0
        : isFlipped
        ? fill.executedPrice
        : existingLot.avgEntryPrice,
      realizedPnlUsd: Number((existingLot.realizedPnlUsd + realizedDelta).toFixed(2)),
      totalFeesUsd: Number((existingLot.totalFeesUsd + fill.feeUsd).toFixed(2)),
      strategyId: isFlipped ? fill.strategyId ?? existingLot.strategyId : existingLot.strategyId,
      regime: isFlipped ? fill.regime ?? existingLot.regime : existingLot.regime,
      stopPrice: isClosed ? undefined : isFlipped ? fill.stopPrice : existingLot.stopPrice,
      takeProfitPrice: isClosed ? undefined : isFlipped ? fill.takeProfitPrice : existingLot.takeProfitPrice,
      openedAtIso: isClosed ? undefined : isFlipped ? fill.occurredAtIso : existingLot.openedAtIso,
    },
    realizedPnlDeltaUsd: realizedDelta,
  };
}

export function markPositionsAndComputeRisk(
  lots: StoredPositionLot[],
  assets: MarketAsset[],
  limits: PaperRiskLimits,
  initialCapitalUsd: number = INITIAL_PAPER_CAPITAL_USD,
  dailyBaselineEquityUsd?: number,
  adjustments?: {
    totalFinancingUsd?: number;
    totalCorrectionsUsd?: number;
  }
): {
  positions: PaperPosition[];
  snapshot: PortfolioRiskSnapshot;
} {
  const assetMap = new Map(assets.map((a) => [a.symbol, a]));

  let totalRealized = 0;
  let totalUnrealized = 0;
  let totalFees = 0;
  let grossNotional = 0;
  let netNotional = 0;

  const preliminary = lots.map((lot) => {
    const asset = assetMap.get(lot.symbol);
    const markPrice = asset ? asset.price : lot.avgEntryPrice;
    const marketValueUsd = Number((lot.quantity * markPrice).toFixed(2));
    const absNotional = Math.abs(marketValueUsd);
    const unrealized =
      Math.abs(lot.quantity) > 1e-10
        ? Number((lot.quantity * (markPrice - lot.avgEntryPrice)).toFixed(2))
        : 0;
    const costBasis = Math.abs(lot.quantity * lot.avgEntryPrice);
    const unrealizedPct = costBasis > 0 ? Number(((unrealized / costBasis) * 100).toFixed(2)) : 0;

    totalRealized += lot.realizedPnlUsd;
    totalUnrealized += unrealized;
    totalFees += lot.totalFeesUsd;
    grossNotional += absNotional;
    netNotional += marketValueUsd;

    return {
      symbol: lot.symbol,
      category: lot.category,
      quantity: lot.quantity,
      avgEntryPrice: lot.avgEntryPrice,
      markPrice,
      marketValueUsd,
      unrealizedPnlUsd: unrealized,
      unrealizedPnlPct: unrealizedPct,
      realizedPnlUsd: Number(lot.realizedPnlUsd.toFixed(2)),
      totalFeesUsd: Number(lot.totalFeesUsd.toFixed(2)),
      absNotional,
    };
  });

  const financingUsd = Number((adjustments?.totalFinancingUsd ?? 0).toFixed(2));
  const correctionsUsd = Number((adjustments?.totalCorrectionsUsd ?? 0).toFixed(2));
  const netAllTimePnlUsd = Number(
    (totalRealized + totalUnrealized - totalFees + financingUsd + correctionsUsd).toFixed(2)
  );
  const equityUsd = Number((initialCapitalUsd + netAllTimePnlUsd).toFixed(2));
  const dailyPnlUsd =
    typeof dailyBaselineEquityUsd === 'number' && Number.isFinite(dailyBaselineEquityUsd)
      ? Number((equityUsd - dailyBaselineEquityUsd).toFixed(2))
      : netAllTimePnlUsd;
  const marginUsedUsd = Number((grossNotional * 0.2).toFixed(2));
  const freeMarginUsd = Number(Math.max(0, equityUsd - marginUsedUsd).toFixed(2));
  const cashBalanceUsd = Number((equityUsd - netNotional * 0.25).toFixed(2));
  const grossLeverage = equityUsd > 0 ? Number((grossNotional / equityUsd).toFixed(2)) : 0;

  const positions: PaperPosition[] = preliminary
    .filter((p) => Math.abs(p.quantity) > 1e-10)
    .map((p) => ({
      symbol: p.symbol,
      category: p.category,
      quantity: p.quantity,
      avgEntryPrice: p.avgEntryPrice,
      markPrice: p.markPrice,
      marketValueUsd: p.marketValueUsd,
      unrealizedPnlUsd: p.unrealizedPnlUsd,
      unrealizedPnlPct: p.unrealizedPnlPct,
      realizedPnlUsd: p.realizedPnlUsd,
      totalFeesUsd: p.totalFeesUsd,
      concentrationPct: equityUsd > 0 ? Number(((p.absNotional / equityUsd) * 100).toFixed(2)) : 0,
    }));

  // Exposure by asset class
  const categories: MarketAsset['category'][] = [
    'Crypto',
    'Equities',
    'Forex',
    'Commodities',
    'Prediction',
  ];

  const exposuresByClass: AssetClassExposure[] = categories
    .map((cat) => {
      const catPositions = positions.filter((p) => p.category === cat);
      const catGross = catPositions.reduce((s, p) => s + Math.abs(p.marketValueUsd), 0);
      const catNet = catPositions.reduce((s, p) => s + p.marketValueUsd, 0);
      const catUnr = catPositions.reduce((s, p) => s + p.unrealizedPnlUsd, 0);
      return {
        category: cat,
        grossNotionalUsd: Number(catGross.toFixed(2)),
        netNotionalUsd: Number(catNet.toFixed(2)),
        sharePct: grossNotional > 0 ? Number(((catGross / grossNotional) * 100).toFixed(1)) : 0,
        unrealizedPnlUsd: Number(catUnr.toFixed(2)),
      };
    })
    .filter((e) => e.grossNotionalUsd > 0);

  // Parametric 99% 1-Day VaR across asset classes with empirical diversification factor (0.72)
  const sqrt252 = Math.sqrt(252);
  const z99 = 2.3263;
  let sumSquaredClassVar = 0;
  for (const exp of exposuresByClass) {
    const annVol = ANNUAL_VOL_BY_CATEGORY[exp.category] ?? 0.25;
    const dailyVol = annVol / sqrt252;
    const classVar = Math.abs(exp.netNotionalUsd) * dailyVol * z99;
    sumSquaredClassVar += classVar * classVar;
  }
  const standaloneSum = exposuresByClass.reduce((acc, exp) => {
    const annVol = ANNUAL_VOL_BY_CATEGORY[exp.category] ?? 0.25;
    return acc + Math.abs(exp.netNotionalUsd) * (annVol / sqrt252) * z99;
  }, 0);
  // Blend orthogonal variance & correlated sum (rho ~ 0.35)
  const var99Usd = Number((0.65 * Math.sqrt(sumSquaredClassVar) + 0.35 * standaloneSum).toFixed(2));
  const expectedShortfall99Usd = Number((var99Usd * 1.24).toFixed(2));

  const varUtilizationPct =
    limits.var99LimitUsd > 0 ? Number(((var99Usd / limits.var99LimitUsd) * 100).toFixed(1)) : 0;
  const leverageUtilizationPct =
    limits.maxGrossLeverage > 0
      ? Number(((grossLeverage / limits.maxGrossLeverage) * 100).toFixed(1))
      : 0;
  const currentDailyLoss = dailyPnlUsd < 0 ? Math.abs(dailyPnlUsd) : 0;
  const baselineEquityUsd =
    typeof dailyBaselineEquityUsd === 'number' &&
    Number.isFinite(dailyBaselineEquityUsd) &&
    dailyBaselineEquityUsd > 0
      ? dailyBaselineEquityUsd
      : initialCapitalUsd;
  const dailyDrawdownPct =
    baselineEquityUsd > 0
      ? Number(((currentDailyLoss / baselineEquityUsd) * 100).toFixed(2))
      : 0;

  return {
    positions,
    snapshot: {
      initialCapitalUsd,
      cashBalanceUsd,
      equityUsd,
      grossNotionalUsd: Number(grossNotional.toFixed(2)),
      netNotionalUsd: Number(netNotional.toFixed(2)),
      marginUsedUsd,
      freeMarginUsd,
      grossLeverage,
      unrealizedPnlUsd: Number(totalUnrealized.toFixed(2)),
      realizedPnlUsd: Number(totalRealized.toFixed(2)),
      totalFeesUsd: Number(totalFees.toFixed(2)),
      financingUsd,
      correctionsUsd,
      dailyPnlUsd,
      var99Usd,
      expectedShortfall99Usd,
      varUtilizationPct,
      leverageUtilizationPct,
      dailyDrawdownPct,
      dailyLossBreached: currentDailyLoss >= limits.dailyLossLimitUsd,
      exposuresByClass,
    },
  };
}

export function evaluatePaperOrderPreTrade(
  order: OrderIntentInput,
  ctx: {
    killSwitchActive: boolean;
    limits: PaperRiskLimits;
    snapshot: PortfolioRiskSnapshot;
    existingPositionQty: number;
    markPrice: number;
  }
): PaperRiskGateResult {
  const effectivePrice = order.type === 'MARKET' ? ctx.markPrice : order.price;
  const notionalUsd = Number((order.quantity * effectivePrice).toFixed(2));

  if (ctx.killSwitchActive) {
    return {
      passed: false,
      code: 'KILL_SWITCH_ACTIVE',
      reason: 'ORDER_REJECTED: Emergency Kill Switch is ACTIVE. Execution locked.',
      notionalUsd,
      projectedLeverage: ctx.snapshot.grossLeverage,
      projectedConcentrationPct: 0,
    };
  }

  if (ctx.snapshot.dailyLossBreached) {
    return {
      passed: false,
      code: 'DAILY_LOSS_STOP_REACHED',
      reason: `RISK_VETO: Daily drawdown stop ($${ctx.limits.dailyLossLimitUsd.toLocaleString()}) breached.`,
      notionalUsd,
      projectedLeverage: ctx.snapshot.grossLeverage,
      projectedConcentrationPct: 0,
    };
  }

  if (!Number.isFinite(order.quantity) || order.quantity <= 0 || !Number.isFinite(effectivePrice) || effectivePrice <= 0) {
    return {
      passed: false,
      code: 'INVALID_PARAMETERS',
      reason: 'ORDER_REJECTED: Positive finite quantity and price required.',
      notionalUsd: 0,
      projectedLeverage: ctx.snapshot.grossLeverage,
      projectedConcentrationPct: 0,
    };
  }

  if (notionalUsd > ctx.limits.singleTicketLimitUsd) {
    return {
      passed: false,
      code: 'NOTIONAL_CAP_EXCEEDED',
      reason: `RISK_VETO: Ticket notional ($${notionalUsd.toLocaleString()}) exceeds single-ticket limit ($${ctx.limits.singleTicketLimitUsd.toLocaleString()}).`,
      notionalUsd,
      projectedLeverage: ctx.snapshot.grossLeverage,
      projectedConcentrationPct: 0,
    };
  }

  const signedOrderQty = order.side === 'BUY' ? order.quantity : -order.quantity;
  const oldPosNotional = Math.abs(ctx.existingPositionQty * ctx.markPrice);
  const newPosQty = ctx.existingPositionQty + signedOrderQty;
  const newPosNotional = Math.abs(newPosQty * ctx.markPrice);
  const projectedGrossNotional = Math.max(
    0,
    ctx.snapshot.grossNotionalUsd - oldPosNotional + newPosNotional
  );
  const projectedLeverage =
    ctx.snapshot.equityUsd > 0
      ? Number((projectedGrossNotional / ctx.snapshot.equityUsd).toFixed(2))
      : 0;
  const projectedConcentrationPct =
    ctx.snapshot.equityUsd > 0
      ? Number(((newPosNotional / ctx.snapshot.equityUsd) * 100).toFixed(2))
      : 0;

  if (projectedLeverage > ctx.limits.maxGrossLeverage) {
    return {
      passed: false,
      code: 'LEVERAGE_CAP_EXCEEDED',
      reason: `RISK_VETO: Projected gross leverage (${projectedLeverage.toFixed(2)}x) exceeds ${ctx.limits.maxGrossLeverage.toFixed(1)}x cap.`,
      notionalUsd,
      projectedLeverage,
      projectedConcentrationPct,
    };
  }

  if (
    newPosNotional > oldPosNotional &&
    projectedConcentrationPct > ctx.limits.maxConcentrationPct
  ) {
    return {
      passed: false,
      code: 'CONCENTRATION_CAP_EXCEEDED',
      reason: `RISK_VETO: Single-instrument concentration (${projectedConcentrationPct.toFixed(1)}%) exceeds ${ctx.limits.maxConcentrationPct}% cap.`,
      notionalUsd,
      projectedLeverage,
      projectedConcentrationPct,
    };
  }

  return {
    passed: true,
    code: 'APPROVED',
    reason: 'Pre-Trade Risk Guardian cleared for OMS paper matching.',
    notionalUsd,
    projectedLeverage,
    projectedConcentrationPct,
  };
}

export interface MatchPaperOrderOptions {
  orderBook?: {
    bids: OrderBookEntry[];
    asks: OrderBookEntry[];
  };
  enableAlgoSlicing?: boolean;
  enforceLiquidityLimit?: boolean;
  nowMs?: number;
}

export interface PaperMatchResult {
  status: 'FILLED' | 'PARTIALLY_FILLED' | 'NEW';
  executedPrice?: number;
  filledQuantity: number;
  remainingQuantity: number;
  displayQuantity?: number;
  slicesTotal?: number;
  slicesCompleted?: number;
  nextSliceAtMs?: number;
  l2LevelsConsumed?: number;
  slippageBps: number;
  feeBps: number;
  feeUsd: number;
  notionalUsd: number;
  venue: string;
}

/**
 * Walks L2 book depth level-by-level to compute VWAP fill price, slippage, and liquidity-constrained partial fill.
 */
export function executeAgainstOrderBook(params: {
  side: 'BUY' | 'SELL';
  desiredQuantity: number;
  orderBook: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  limitPrice?: number;
  enforceLiquidityLimit?: boolean;
  decimals: number;
}): {
  filledQty: number;
  remainingQty: number;
  vwapPrice: number;
  levelsConsumed: number;
} {
  const levels = params.side === 'BUY' ? params.orderBook.asks : params.orderBook.bids;
  if (!levels || levels.length === 0 || params.desiredQuantity <= 0) {
    return {
      filledQty: 0,
      remainingQty: params.desiredQuantity,
      vwapPrice: 0,
      levelsConsumed: 0,
    };
  }

  let qtyLeft = params.desiredQuantity;
  let filledQty = 0;
  let totalValue = 0;
  let levelsConsumed = 0;

  for (const level of levels) {
    if (qtyLeft <= 1e-12) break;
    if (typeof params.limitPrice === 'number') {
      if (params.side === 'BUY' && level.price > params.limitPrice) break;
      if (params.side === 'SELL' && level.price < params.limitPrice) break;
    }
    const take = Math.min(qtyLeft, Math.max(0, level.size));
    if (take <= 0) continue;
    filledQty += take;
    totalValue += take * level.price;
    qtyLeft -= take;
    levelsConsumed += 1;
  }

  // If caller does not cap at L2 top-8 liquidity and at least 1 level was within price bounds, sweep tail at marginal impact
  if (qtyLeft > 1e-9 && !params.enforceLiquidityLimit && levels.length > 0) {
    const lastLevel = levels[levels.length - 1];
    const withinLimit =
      typeof params.limitPrice !== 'number' ||
      (params.side === 'BUY' ? lastLevel.price <= params.limitPrice : lastLevel.price >= params.limitPrice);
    if (withinLimit) {
      const impactFactor = params.side === 'BUY' ? 1.00025 : 0.99975;
      filledQty += qtyLeft;
      totalValue += qtyLeft * (lastLevel.price * impactFactor);
      qtyLeft = 0;
    }
  }

  if (filledQty <= 1e-12) {
    return {
      filledQty: 0,
      remainingQty: params.desiredQuantity,
      vwapPrice: 0,
      levelsConsumed: 0,
    };
  }

  return {
    filledQty: Number(filledQty.toFixed(6)),
    remainingQty: Number(Math.max(0, params.desiredQuantity - filledQty).toFixed(6)),
    vwapPrice: Number((totalValue / filledQty).toFixed(params.decimals)),
    levelsConsumed,
  };
}

export function matchPaperOrder(
  order: OrderIntentInput,
  asset: MarketAsset,
  options?: MatchPaperOrderOptions
): PaperMatchResult {
  const halfSpread = (asset.spreadBps / 10000 / 2) * asset.price;
  const bookBestBid = options?.orderBook?.bids?.[0]?.price;
  const bookBestAsk = options?.orderBook?.asks?.[0]?.price;
  const bestBid =
    typeof bookBestBid === 'number' && bookBestBid > 0
      ? bookBestBid
      : Number((asset.price - halfSpread).toFixed(asset.decimals));
  const bestAsk =
    typeof bookBestAsk === 'number' && bookBestAsk > 0
      ? bookBestAsk
      : Number((asset.price + halfSpread).toFixed(asset.decimals));
  const venue = resolveVenueForSymbol(asset.symbol);
  const nowMs = options?.nowMs ?? Date.now();
  const enableSlicing = options?.enableAlgoSlicing === true;

  // Algo TWAP & ICEBERG progressive slicing when enabled
  if (enableSlicing && (order.type === 'TWAP' || order.type === 'ICEBERG')) {
    const slicesTotal = order.type === 'TWAP' ? 4 : 4;
    const clipQty =
      order.type === 'TWAP'
        ? Number((order.quantity / slicesTotal).toFixed(6))
        : Number(Math.max(order.quantity * 0.25, 0.0001).toFixed(6));
    const sliceTarget = Math.min(order.quantity, clipQty);

    const depthExec = options?.orderBook
      ? executeAgainstOrderBook({
          side: order.side,
          desiredQuantity: sliceTarget,
          orderBook: options.orderBook,
          enforceLiquidityLimit: options.enforceLiquidityLimit,
          decimals: asset.decimals,
        })
      : null;

    const impactBps = order.type === 'TWAP' ? 1.2 : 1.6;
    const fallbackPx = Number(
      (order.side === 'BUY' ? bestAsk * (1 + impactBps / 10000) : bestBid * (1 - impactBps / 10000)).toFixed(
        asset.decimals
      )
    );
    const filledQuantity = depthExec && depthExec.filledQty > 0 ? depthExec.filledQty : sliceTarget;
    const executedPrice = depthExec && depthExec.vwapPrice > 0 ? depthExec.vwapPrice : fallbackPx;
    const remainingQuantity = Number(Math.max(0, order.quantity - filledQuantity).toFixed(6));
    const feeBps = 3.2;
    const notionalUsd = Number((filledQuantity * executedPrice).toFixed(2));
    const feeUsd = Number((notionalUsd * (feeBps / 10000)).toFixed(2));
    const slippageBps = Number(
      (Math.abs((executedPrice - asset.price) / asset.price) * 10000).toFixed(2)
    );

    return {
      status: remainingQuantity > 1e-9 ? 'PARTIALLY_FILLED' : 'FILLED',
      executedPrice,
      filledQuantity,
      remainingQuantity,
      displayQuantity: order.type === 'ICEBERG' ? sliceTarget : undefined,
      slicesTotal: order.type === 'TWAP' ? slicesTotal : undefined,
      slicesCompleted: order.type === 'TWAP' ? 1 : undefined,
      nextSliceAtMs: remainingQuantity > 1e-9 ? nowMs + (order.type === 'TWAP' ? 3600 : 1200) : undefined,
      l2LevelsConsumed: depthExec?.levelsConsumed ?? 1,
      slippageBps,
      feeBps,
      feeUsd,
      notionalUsd,
      venue,
    };
  }

  // Non-LIMIT orders (or single-shot TWAP/ICEBERG when enableAlgoSlicing is false)
  if (order.type !== 'LIMIT') {
    const impactBps = order.type === 'TWAP' ? 1.2 : order.type === 'ICEBERG' ? 1.6 : 2.5;
    if (options?.orderBook && order.type === 'MARKET') {
      const depthExec = executeAgainstOrderBook({
        side: order.side,
        desiredQuantity: order.quantity,
        orderBook: options.orderBook,
        enforceLiquidityLimit: options.enforceLiquidityLimit,
        decimals: asset.decimals,
      });
      if (depthExec.filledQty > 0) {
        const feeBps = 4.0;
        const notionalUsd = Number((depthExec.filledQty * depthExec.vwapPrice).toFixed(2));
        const feeUsd = Number((notionalUsd * (feeBps / 10000)).toFixed(2));
        const slippageBps = Number(
          (Math.abs((depthExec.vwapPrice - asset.price) / asset.price) * 10000).toFixed(2)
        );
        return {
          status: depthExec.remainingQty > 1e-9 ? 'PARTIALLY_FILLED' : 'FILLED',
          executedPrice: depthExec.vwapPrice,
          filledQuantity: depthExec.filledQty,
          remainingQuantity: depthExec.remainingQty,
          l2LevelsConsumed: depthExec.levelsConsumed,
          slippageBps,
          feeBps,
          feeUsd,
          notionalUsd,
          venue,
        };
      }
    }

    const rawFill =
      order.side === 'BUY'
        ? bestAsk * (1 + impactBps / 10000)
        : bestBid * (1 - impactBps / 10000);
    const executedPrice = Number(rawFill.toFixed(asset.decimals));
    const notionalUsd = Number((order.quantity * executedPrice).toFixed(2));
    const feeBps = order.type === 'MARKET' ? 4.0 : 3.2;
    const feeUsd = Number((notionalUsd * (feeBps / 10000)).toFixed(2));
    const slippageBps = Number(
      (Math.abs((executedPrice - asset.price) / asset.price) * 10000).toFixed(2)
    );

    return {
      status: 'FILLED',
      executedPrice,
      filledQuantity: order.quantity,
      remainingQuantity: 0,
      l2LevelsConsumed: 1,
      slippageBps,
      feeBps,
      feeUsd,
      notionalUsd,
      venue,
    };
  }

  // LIMIT order: fills immediately if marketable (crosses BBO), otherwise rests as NEW
  const isMarketable =
    (order.side === 'BUY' && order.price >= bestAsk) ||
    (order.side === 'SELL' && order.price <= bestBid);

  if (isMarketable) {
    if (options?.orderBook) {
      const depthExec = executeAgainstOrderBook({
        side: order.side,
        desiredQuantity: order.quantity,
        orderBook: options.orderBook,
        limitPrice: order.price,
        enforceLiquidityLimit: options.enforceLiquidityLimit,
        decimals: asset.decimals,
      });
      if (depthExec.filledQty > 0) {
        const feeBps = 2.0;
        const notionalUsd = Number((depthExec.filledQty * depthExec.vwapPrice).toFixed(2));
        const feeUsd = Number((notionalUsd * (feeBps / 10000)).toFixed(2));
        const slippageBps = Number(
          (Math.abs((depthExec.vwapPrice - asset.price) / asset.price) * 10000).toFixed(2)
        );
        return {
          status: depthExec.remainingQty > 1e-9 ? 'PARTIALLY_FILLED' : 'FILLED',
          executedPrice: depthExec.vwapPrice,
          filledQuantity: depthExec.filledQty,
          remainingQuantity: depthExec.remainingQty,
          l2LevelsConsumed: depthExec.levelsConsumed,
          slippageBps,
          feeBps,
          feeUsd,
          notionalUsd,
          venue,
        };
      }
    }

    const executedPrice = Number(
      (order.side === 'BUY' ? Math.min(order.price, bestAsk) : Math.max(order.price, bestBid)).toFixed(
        asset.decimals
      )
    );
    const notionalUsd = Number((order.quantity * executedPrice).toFixed(2));
    const feeBps = 2.0; // Maker/crossing discount
    const feeUsd = Number((notionalUsd * (feeBps / 10000)).toFixed(2));
    const slippageBps = Number(
      (Math.abs((executedPrice - asset.price) / asset.price) * 10000).toFixed(2)
    );
    return {
      status: 'FILLED',
      executedPrice,
      filledQuantity: order.quantity,
      remainingQuantity: 0,
      l2LevelsConsumed: 1,
      slippageBps,
      feeBps,
      feeUsd,
      notionalUsd,
      venue,
    };
  }

  // Non-marketable limit rests on book
  const notionalUsd = Number((order.quantity * order.price).toFixed(2));
  return {
    status: 'NEW',
    filledQuantity: 0,
    remainingQuantity: order.quantity,
    slippageBps: 0,
    feeBps: 1.5,
    feeUsd: 0,
    notionalUsd,
    venue,
  };
}

/**
 * Advances a resting LIMIT, TWAP, or ICEBERG working order on a market tick.
 */
export function advanceWorkingOrderSlice(params: {
  workingOrder: Order;
  asset: MarketAsset;
  orderBook: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  nowMs?: number;
}): {
  filledThisTickQty: number;
  executedPrice: number;
  feeUsd: number;
  slippageBps: number;
  updatedOrder: Order | null; // null if fully completed
} | null {
  const { workingOrder: wo, asset, orderBook } = params;
  const nowMs = params.nowMs ?? Date.now();
  const remaining = wo.remainingQuantity ?? Math.max(0, wo.quantity - (wo.filledQuantity ?? 0));
  if (remaining <= 1e-9) return null;

  if (wo.type === 'TWAP' || wo.type === 'ICEBERG') {
    if (wo.nextSliceAtMs && nowMs < wo.nextSliceAtMs) {
      return null;
    }
    const desiredClip =
      wo.type === 'TWAP'
        ? Math.min(remaining, Math.max(wo.quantity / (wo.slicesTotal || 4), remaining * 0.5))
        : Math.min(remaining, wo.displayQuantity || Math.max(wo.quantity * 0.25, 0.0001));
    const clippedQty = Number(Math.min(remaining, desiredClip).toFixed(6));

    const depthExec = executeAgainstOrderBook({
      side: wo.side,
      desiredQuantity: clippedQty,
      orderBook,
      enforceLiquidityLimit: true,
      decimals: asset.decimals,
    });
    if (depthExec.filledQty <= 0) return null;

    const feeUsd = Number((depthExec.filledQty * depthExec.vwapPrice * (wo.feeBps / 10000)).toFixed(2));
    const slippageBps = Number(
      (Math.abs((depthExec.vwapPrice - asset.price) / asset.price) * 10000).toFixed(2)
    );
    const nextFilled = Number(((wo.filledQuantity ?? 0) + depthExec.filledQty).toFixed(6));
    const nextRemaining = Number(Math.max(0, wo.quantity - nextFilled).toFixed(6));
    const nextSlicesCompleted = (wo.slicesCompleted ?? 1) + 1;

    if (nextRemaining <= 1e-9) {
      return {
        filledThisTickQty: depthExec.filledQty,
        executedPrice: depthExec.vwapPrice,
        feeUsd,
        slippageBps,
        updatedOrder: null,
      };
    }

    return {
      filledThisTickQty: depthExec.filledQty,
      executedPrice: depthExec.vwapPrice,
      feeUsd,
      slippageBps,
      updatedOrder: {
        ...wo,
        status: 'PARTIALLY_FILLED',
        filledQuantity: nextFilled,
        remainingQuantity: nextRemaining,
        executedPrice: depthExec.vwapPrice,
        slicesCompleted: wo.type === 'TWAP' ? nextSlicesCompleted : wo.slicesCompleted,
        nextSliceAtMs: nowMs + (wo.type === 'TWAP' ? 3600 : 1200),
      },
    };
  }

  // Resting LIMIT or remaining MARKET partial fill
  const halfSpread = (asset.spreadBps / 10000 / 2) * asset.price;
  const bestBid = orderBook.bids[0]?.price ?? asset.price - halfSpread;
  const bestAsk = orderBook.asks[0]?.price ?? asset.price + halfSpread;
  const crossed =
    wo.type === 'MARKET' ||
    (wo.side === 'BUY' && wo.price >= bestAsk) ||
    (wo.side === 'SELL' && wo.price <= bestBid);
  if (!crossed) return null;

  const depthExec = executeAgainstOrderBook({
    side: wo.side,
    desiredQuantity: remaining,
    orderBook,
    limitPrice: wo.type === 'LIMIT' ? wo.price : undefined,
    enforceLiquidityLimit: true,
    decimals: asset.decimals,
  });
  if (depthExec.filledQty <= 0) return null;

  const feeUsd = Number((depthExec.filledQty * depthExec.vwapPrice * (wo.feeBps / 10000)).toFixed(2));
  const slippageBps = Number(
    (Math.abs((depthExec.vwapPrice - asset.price) / asset.price) * 10000).toFixed(2)
  );
  const nextFilled = Number(((wo.filledQuantity ?? 0) + depthExec.filledQty).toFixed(6));
  const nextRemaining = Number(Math.max(0, wo.quantity - nextFilled).toFixed(6));

  return {
    filledThisTickQty: depthExec.filledQty,
    executedPrice: depthExec.vwapPrice,
    feeUsd,
    slippageBps,
    updatedOrder:
      nextRemaining <= 1e-9
        ? null
        : {
            ...wo,
            status: 'PARTIALLY_FILLED',
            filledQuantity: nextFilled,
            remainingQuantity: nextRemaining,
            executedPrice: depthExec.vwapPrice,
          },
  };
}

export function runPortfolioStressTest(
  scenarioId: StressScenarioId,
  positions: PaperPosition[],
  snapshot: PortfolioRiskSnapshot,
  limits: PaperRiskLimits
): StressTestScenarioResult {
  const specs: Record<
    StressScenarioId,
    {
      label: string;
      description: string;
      shocks: Record<MarketAsset['category'], number>;
      varMultiplier: number;
    }
  > = {
    CRYPTO_CRASH_15: {
      label: '-15% Crypto Flash Crash',
      description: 'Severe crypto deleveraging (-15% spot/perp) with -4% equities & +1.5% gold flight-to-safety.',
      shocks: {
        Crypto: -0.15,
        Equities: -0.04,
        Forex: -0.008,
        Commodities: 0.015,
        Prediction: -0.05,
      },
      varMultiplier: 1.45,
    },
    RATE_SHOCK_50BPS: {
      label: '+50 bps Hawkish Rate Shock',
      description: 'Unexpected FOMC tightening: Equities -5.5%, Gold -3.2%, USD +1.8%, Crypto -6.5%.',
      shocks: {
        Crypto: -0.065,
        Equities: -0.055,
        Forex: 0.018,
        Commodities: -0.032,
        Prediction: -0.08,
      },
      varMultiplier: 1.25,
    },
    VOL_SURGE_40: {
      label: '+40% Volatility Surge',
      description: 'VIX spike & cross-asset correlation convergence (Crypto -9%, Equities -6%, FX -1.2%).',
      shocks: {
        Crypto: -0.09,
        Equities: -0.06,
        Forex: -0.012,
        Commodities: -0.025,
        Prediction: -0.04,
      },
      varMultiplier: 1.6,
    },
    LIQUIDITY_CRISIS: {
      label: 'Cross-Venue Liquidity Freeze',
      description: 'Wide spread blowout & forced unwind across leveraged books (-11% Crypto, -7.5% Equities).',
      shocks: {
        Crypto: -0.11,
        Equities: -0.075,
        Forex: -0.02,
        Commodities: -0.04,
        Prediction: -0.1,
      },
      varMultiplier: 1.85,
    },
  };

  const cfg = specs[scenarioId];
  const categories: MarketAsset['category'][] = [
    'Crypto',
    'Equities',
    'Forex',
    'Commodities',
    'Prediction',
  ];

  const impactByClass = categories
    .map((cat) => {
      const catPositions = positions.filter((p) => p.category === cat);
      const catImpact = catPositions.reduce(
        (sum, pos) => sum + pos.marketValueUsd * cfg.shocks[cat],
        0
      );
      return {
        category: cat,
        impactUsd: Number(catImpact.toFixed(2)),
      };
    })
    .filter((row) => Math.abs(row.impactUsd) > 0);

  const estimatedPnlImpactUsd = Number(
    impactByClass.reduce((s, r) => s + r.impactUsd, 0).toFixed(2)
  );
  const postShockEquityUsd = Number((snapshot.equityUsd + estimatedPnlImpactUsd).toFixed(2));
  const postShockVar99Usd = Number((snapshot.var99Usd * cfg.varMultiplier).toFixed(2));
  const projectedDailyLoss = Math.max(0, -(snapshot.dailyPnlUsd + estimatedPnlImpactUsd));

  return {
    scenarioId,
    label: cfg.label,
    description: cfg.description,
    estimatedPnlImpactUsd,
    postShockEquityUsd,
    postShockVar99Usd,
    breachesVarLimit: postShockVar99Usd > limits.var99LimitUsd,
    breachesDailyStop: projectedDailyLoss >= limits.dailyLossLimitUsd,
    impactByClass,
  };
}
