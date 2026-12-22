import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../types/atlas';
import { strictClip } from './formulaRegistry.ts';
import {
  DEFAULT_ENSEMBLE_WEIGHTS,
  type AlphaModelRecord,
  type AssetAlphaSignal,
  type CorrelationMatrixPayload,
  type EnsembleAlphaWeights,
  type FeatureDriftMetric,
  type Garch11Result,
  type HmmFilterResult,
  type HmmVolRegimeBucket,
  type MarketRegimeType,
  type MicrostructureMetrics,
  type OuHalfLifeDetailedResult,
  type QuantIndicatorSeriesPoint,
  type VolSurfacePoint,
} from './quant/quantTypesAndDefaults.ts';
import { computeWilderAverageSeries } from './quant/quantStatsAndMetrics.ts';

export * from './quant/quantTypesAndDefaults.ts';
export * from './quant/quantStatsAndMetrics.ts';

export function normalizeEnsembleWeights(
  input: Partial<EnsembleAlphaWeights>
): EnsembleAlphaWeights {
  const raw = {
    statArb: Math.max(0, Number.isFinite(Number(input.statArb)) ? Number(input.statArb) : 35),
    microstructureMm: Math.max(
      0,
      Number.isFinite(Number(input.microstructureMm)) ? Number(input.microstructureMm) : 30
    ),
    macroTrend: Math.max(0, Number.isFinite(Number(input.macroTrend)) ? Number(input.macroTrend) : 20),
    volSurfaceArb: Math.max(
      0,
      Number.isFinite(Number(input.volSurfaceArb)) ? Number(input.volSurfaceArb) : 15
    ),
  };

  const sum = raw.statArb + raw.microstructureMm + raw.macroTrend + raw.volSurfaceArb;
  if (sum <= 0) {
    return { ...DEFAULT_ENSEMBLE_WEIGHTS };
  }

  const statArb = Math.round((raw.statArb / sum) * 100);
  const microstructureMm = Math.round((raw.microstructureMm / sum) * 100);
  const macroTrend = Math.round((raw.macroTrend / sum) * 100);
  const volSurfaceArb = Math.max(0, 100 - statArb - microstructureMm - macroTrend);

  return { statArb, microstructureMm, macroTrend, volSurfaceArb };
}

export function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}


/**
 * §2.3 Canonical Wilder-smoothed RSI (default). Also supports SMA mode for explicit comparison.
 */
export function computeRsi14(
  closes: number[],
  period: number = 14,
  mode: 'WILDER' | 'SMA' = 'WILDER'
): number {
  if (closes.length < 2) return 50;
  const n = Math.max(1, Math.floor(period));

  if (mode === 'SMA' || closes.length <= n) {
    const lookback = Math.min(n, closes.length - 1);
    let gains = 0;
    let losses = 0;
    const start = closes.length - lookback;
    for (let i = start; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff > 0) gains += diff;
      else losses += Math.abs(diff);
    }
    const avgGain = gains / lookback;
    const avgLoss = losses / lookback;
    if (avgLoss === 0 && avgGain === 0) return 50;
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return Number((100 - 100 / (1 + rs)).toFixed(2));
  }

  const gainsArr: number[] = [];
  const lossesArr: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    gainsArr.push(diff > 0 ? diff : 0);
    lossesArr.push(diff < 0 ? Math.abs(diff) : 0);
  }
  const avgGainSeries = computeWilderAverageSeries(gainsArr, n);
  const avgLossSeries = computeWilderAverageSeries(lossesArr, n);
  const avgGain = avgGainSeries[avgGainSeries.length - 1] ?? 0;
  const avgLoss = avgLossSeries[avgLossSeries.length - 1] ?? 0;
  if (avgLoss <= 1e-12 && avgGain <= 1e-12) return 50;
  if (avgLoss <= 1e-12) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

export function computeRollingZScore(values: number[], window: number = 20): number {
  if (values.length < 2) return 0;
  const slice = values.slice(-Math.min(window, values.length));
  const mean = slice.reduce((acc, v) => acc + v, 0) / slice.length;
  const variance =
    slice.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / slice.length;
  const std = Math.sqrt(variance);
  if (std <= 1e-12) return 0;
  const latest = slice[slice.length - 1];
  return Number(((latest - mean) / std).toFixed(2));
}

export function computeAnnualizedRealizedVolPct(
  closes: number[],
  barsPerYear: number = 252 * 24
): number {
  if (closes.length < 3) return 18.0;
  const logReturns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      logReturns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (logReturns.length < 2) return 18.0;
  const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
  const variance =
    logReturns.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) /
    (logReturns.length - 1);
  const rv = Math.sqrt(Math.max(0, variance) * barsPerYear) * 100;
  return Number(Math.min(220, Math.max(1.5, rv)).toFixed(2));
}

export function estimateOuHalfLifeBars(closes: number[]): number {
  if (closes.length < 6) return 16;
  const y: number[] = [];
  const x: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      const logPrev = Math.log(closes[i - 1]);
      const logCurr = Math.log(closes[i]);
      x.push(logPrev);
      y.push(logCurr - logPrev);
    }
  }
  if (x.length < 4) return 16;
  const meanX = x.reduce((a, b) => a + b, 0) / x.length;
  const meanY = y.reduce((a, b) => a + b, 0) / y.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < x.length; i++) {
    num += (x[i] - meanX) * (y[i] - meanY);
    den += (x[i] - meanX) * (x[i] - meanX);
  }
  if (den <= 1e-12) return 24;
  const lambda = num / den;
  if (lambda >= -0.005) {
    return 48;
  }
  const halfLife = -Math.log(2) / lambda;
  return Number(Math.min(120, Math.max(2, halfLife)).toFixed(1));
}

export function estimateHurstProxy(closes: number[]): number {
  if (closes.length < 8) return 0.5;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      returns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (returns.length < 6) return 0.5;
  let signFlips = 0;
  for (let i = 1; i < returns.length; i++) {
    if ((returns[i] >= 0 && returns[i - 1] < 0) || (returns[i] < 0 && returns[i - 1] >= 0)) {
      signFlips++;
    }
  }
  const flipRatio = signFlips / (returns.length - 1);
  // Flip ratio near 0.5 -> H~0.50; higher flip ratio -> mean-reverting (H < 0.5); lower -> trending (H > 0.5)
  const hurst = 0.85 - flipRatio * 0.7;
  return Number(Math.min(0.88, Math.max(0.18, hurst)).toFixed(2));
}

export function classifyMarketRegime(params: {
  zScore: number;
  realizedVolPct: number;
  hurstExponent: number;
  emaFast: number;
  emaSlow: number;
  category: MarketAsset['category'];
}): { regime: MarketRegimeType; confidencePct: number } {
  const highVolCutoff = params.category === 'Crypto' ? 58 : params.category === 'Forex' ? 14 : 28;
  const trendSpread = params.emaSlow > 0 ? (params.emaFast - params.emaSlow) / params.emaSlow : 0;

  if (params.realizedVolPct > highVolCutoff && Math.abs(params.zScore) > 1.3) {
    return {
      regime: 'HIGH_VOL_CHOP',
      confidencePct: Math.min(94, Math.round(68 + Math.abs(params.zScore) * 8)),
    };
  }
  if (params.hurstExponent >= 0.54 && trendSpread > 0.002) {
    return {
      regime: 'TRENDING_UP',
      confidencePct: Math.min(95, Math.round(64 + params.hurstExponent * 32)),
    };
  }
  if (params.hurstExponent >= 0.54 && trendSpread < -0.002) {
    return {
      regime: 'TRENDING_DOWN',
      confidencePct: Math.min(95, Math.round(64 + params.hurstExponent * 32)),
    };
  }
  return {
    regime: 'MEAN_REVERTING',
    confidencePct: Math.min(93, Math.round(66 + (0.6 - Math.min(0.55, params.hurstExponent)) * 60)),
  };
}

export function buildQuantIndicatorSeries(candles: Candle[]): QuantIndicatorSeriesPoint[] {
  const closes = candles.map((c) => c.close);
  const emaFastArr = computeEmaSeries(closes, 9);
  const emaSlowArr = computeEmaSeries(closes, 21);

  return candles.map((c, idx) => {
    const windowSlice = closes.slice(0, idx + 1);
    return {
      time: c.time,
      price: c.close,
      emaFast: Number(emaFastArr[idx].toFixed(4)),
      emaSlow: Number(emaSlowArr[idx].toFixed(4)),
      zScore: computeRollingZScore(windowSlice, 20),
      rsi14: computeRsi14(windowSlice, 14),
    };
  });
}

export function buildVolatilitySurface(
  realizedVolPct: number,
  zScore: number,
  category: MarketAsset['category']
): VolSurfacePoint[] {
  const tenors: { tenor: VolSurfacePoint['tenor']; rvScale: number; ivSpreadPct: number }[] = [
    { tenor: '7D', rvScale: 1.04, ivSpreadPct: category === 'Crypto' ? 3.2 : 1.1 },
    { tenor: '14D', rvScale: 1.01, ivSpreadPct: category === 'Crypto' ? 2.8 : 1.0 },
    { tenor: '30D', rvScale: 0.96, ivSpreadPct: category === 'Crypto' ? 2.4 : 0.9 },
    { tenor: '60D', rvScale: 0.91, ivSpreadPct: category === 'Crypto' ? 2.1 : 0.8 },
    { tenor: '90D', rvScale: 0.87, ivSpreadPct: category === 'Crypto' ? 1.9 : 0.7 },
  ];

  return tenors.map((t, i) => {
    const rv = Number((realizedVolPct * t.rvScale).toFixed(2));
    const iv = Number((rv + t.ivSpreadPct + Math.abs(zScore) * 0.45).toFixed(2));
    const vrpBps = Math.round((iv - rv) * 100);
    const skew25d = Number((-1.4 - zScore * 0.85 + i * 0.25).toFixed(2));
    return {
      tenor: t.tenor,
      realizedVolPct: rv,
      impliedVolPct: iv,
      vrpBps,
      skew25d,
    };
  });
}

export function analyzeMicrostructure(params: {
  orderBook: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  recentTrades: TradeTick[];
  spreadBps: number;
  priceDecimals: number;
}): MicrostructureMetrics {
  const { orderBook, recentTrades, spreadBps, priceDecimals } = params;
  const bidDepthTotal = orderBook.bids.reduce((sum, b) => sum + b.size, 0);
  const askDepthTotal = orderBook.asks.reduce((sum, a) => sum + a.size, 0);
  const totalDepth = bidDepthTotal + askDepthTotal;

  const ofi =
    totalDepth > 0 ? ((bidDepthTotal - askDepthTotal) / totalDepth) * 100 : 0;

  const strongestBid = orderBook.bids.reduce(
    (best, cur) => (cur.size > best.size ? cur : best),
    orderBook.bids[0] ?? { price: 0, size: 0, total: 0 }
  );
  const strongestAsk = orderBook.asks.reduce(
    (best, cur) => (cur.size > best.size ? cur : best),
    orderBook.asks[0] ?? { price: 0, size: 0, total: 0 }
  );

  const buyVol = recentTrades
    .filter((t) => t.side === 'BUY')
    .reduce((acc, t) => acc + t.size, 0);
  const sellVol = recentTrades
    .filter((t) => t.side === 'SELL')
    .reduce((acc, t) => acc + t.size, 0);
  const totalTradeVol = buyVol + sellVol;

  const aggressiveBuySharePct =
    totalTradeVol > 0 ? Number(((buyVol / totalTradeVol) * 100).toFixed(1)) : 50;

  const imbalanceRatio =
    totalTradeVol > 0 ? Math.abs(buyVol - sellVol) / totalTradeVol : 0.15;
  const vpinToxicity = Number(
    Math.min(0.95, Math.max(0.08, imbalanceRatio * 0.65 + (Math.abs(ofi) / 100) * 0.35)).toFixed(3)
  );
  const toxicityRegime: MicrostructureMetrics['toxicityRegime'] =
    vpinToxicity >= 0.58 ? 'ELEVATED' : vpinToxicity >= 0.34 ? 'MODERATE' : 'LOW';

  const detectedPatterns: MicrostructureMetrics['detectedPatterns'] = [
    {
      id: 'PAT-OFI-DEPTH',
      name: 'L2 Orderbook Depth Skew',
      direction: ofi > 8 ? 'BULLISH' : ofi < -8 ? 'BEARISH' : 'NEUTRAL',
      confidencePct: Math.min(94, Math.round(58 + Math.abs(ofi) * 0.85)),
      evidence: `OFI ${ofi >= 0 ? '+' : ''}${ofi.toFixed(1)}% (${bidDepthTotal.toFixed(2)} bid vs ${askDepthTotal.toFixed(2)} ask)`,
    },
    {
      id: 'PAT-VPIN-TOX',
      name: 'VPIN Order Flow Toxicity',
      direction: aggressiveBuySharePct > 56 ? 'BULLISH' : aggressiveBuySharePct < 44 ? 'BEARISH' : 'NEUTRAL',
      confidencePct: Math.min(92, Math.round(55 + vpinToxicity * 42)),
      evidence: `VPIN ${vpinToxicity.toFixed(3)} (${toxicityRegime}) · Aggressive buy volume ${aggressiveBuySharePct}%`,
    },
    {
      id: 'PAT-ABSORB-WALL',
      name: 'Passive Liquidity Absorption Zone',
      direction: strongestBid.size >= strongestAsk.size ? 'BULLISH' : 'BEARISH',
      confidencePct: 76,
      evidence: `Peak bid ${strongestBid.size.toFixed(2)} @ ${strongestBid.price.toFixed(priceDecimals)} vs ask ${strongestAsk.size.toFixed(2)} @ ${strongestAsk.price.toFixed(priceDecimals)}`,
    },
  ];

  return {
    orderFlowImbalancePct: Number(ofi.toFixed(2)),
    vpinToxicity,
    toxicityRegime,
    bidWallPrice: strongestBid.price,
    bidWallSize: strongestBid.size,
    askWallPrice: strongestAsk.price,
    askWallSize: strongestAsk.size,
    bidDepthTotal: Number(bidDepthTotal.toFixed(3)),
    askDepthTotal: Number(askDepthTotal.toFixed(3)),
    spreadBps,
    aggressiveBuySharePct,
    detectedPatterns,
  };
}

export function computeAssetAlphaSignal(params: {
  asset: MarketAsset;
  closes: number[];
  barsPerYear: number;
  ofiPct: number;
  weights: EnsembleAlphaWeights;
}): AssetAlphaSignal {
  const { asset, closes, barsPerYear, ofiPct, weights } = params;
  const series = closes.length >= 4 ? closes : [asset.price * 0.996, asset.price * 0.998, asset.price * 0.999, asset.price];
  const emaFastArr = computeEmaSeries(series, 9);
  const emaSlowArr = computeEmaSeries(series, 21);
  const emaFast = emaFastArr[emaFastArr.length - 1];
  const emaSlow = emaSlowArr[emaSlowArr.length - 1];

  const zScore = computeRollingZScore(series, 20);
  const rsi14 = computeRsi14(series, 14);
  const realizedVolPct = computeAnnualizedRealizedVolPct(series, barsPerYear);
  const ouHalfLifeBars = estimateOuHalfLifeBars(series);
  const ouDetailed = estimateOuHalfLifeBarsDetailed(series);
  const hurstExponent = series.length >= 20 ? computeCausalHurstExponent(series) : estimateHurstProxy(series);
  const kaufmanEfficiencyRatio = computeKaufmanEfficiencyRatio(series, Math.min(14, Math.max(2, series.length - 1)));
  const logReturns: number[] = [];
  for (let i = 1; i < series.length; i++) {
    if (series[i - 1] > 0 && series[i] > 0) {
      logReturns.push(Math.log(series[i] / series[i - 1]));
    }
  }
  const garch = computeGarch11Volatility(logReturns, { barsPerYear });
  const hmm = evaluateRegimeHmmFilter({
    realizedVolPct,
    garchVolPct: garch.annualizedVolPct,
    efficiencyRatio: kaufmanEfficiencyRatio,
    category: asset.category,
  });

  const { regime, confidencePct } = classifyMarketRegime({
    zScore,
    realizedVolPct,
    hurstExponent,
    emaFast,
    emaSlow,
    category: asset.category,
  });

  // Component edge contributions in bps
  const statArbEdge = -zScore * 14.5; // mean reversion against extreme z-score
  const microEdge = ofiPct * 0.45;
  const trendSpreadBps = emaSlow > 0 ? ((emaFast - emaSlow) / emaSlow) * 10000 * 0.25 : 0;
  const volEdge = realizedVolPct > 25 ? 8.5 : 4.2;

  const wNorm = normalizeEnsembleWeights(weights);
  const expectedEdgeBps = Number(
    (
      (statArbEdge * wNorm.statArb +
        microEdge * wNorm.microstructureMm +
        trendSpreadBps * wNorm.macroTrend +
        volEdge * wNorm.volSurfaceArb) /
      100
    ).toFixed(2)
  );

  const directionalBias: AssetAlphaSignal['directionalBias'] =
    expectedEdgeBps >= 3.0 ? 'LONG' : expectedEdgeBps <= -3.0 ? 'SHORT' : 'NEUTRAL';

  return {
    symbol: asset.symbol,
    category: asset.category,
    price: asset.price,
    decimals: asset.decimals,
    zScore,
    rsi14,
    realizedVolPct,
    ouHalfLifeBars,
    ouHalfLifeExactBars: ouDetailed.halfLifeBars,
    ouWarmupInsufficient: ouDetailed.warmupInsufficient,
    kaufmanEfficiencyRatio,
    garchAnnualizedVolPct: garch.annualizedVolPct,
    hmmDominantBucket: hmm.dominantState,
    hurstExponent,
    regime,
    regimeConfidencePct: confidencePct,
    expectedEdgeBps,
    directionalBias,
  };
}

export function computePearsonCorrelation(seriesA: number[], seriesB: number[]): number {
  const n = Math.min(seriesA.length, seriesB.length);
  if (n < 3) return 0;
  const a = seriesA.slice(-n);
  const b = seriesB.slice(-n);
  const meanA = a.reduce((s, v) => s + v, 0) / n;
  const meanB = b.reduce((s, v) => s + v, 0) / n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  if (denom <= 1e-12) return 0;
  return Number(Math.max(-1, Math.min(1, num / denom)).toFixed(2));
}

export function computeCrossAssetCorrelationMatrix(
  priceHistoryMap: Record<string, number[]>,
  symbols: string[]
): CorrelationMatrixPayload {
  const returnsMap: Record<string, number[]> = {};
  let minSample = Infinity;

  for (const sym of symbols) {
    const prices = priceHistoryMap[sym] ?? [];
    const rets: number[] = [];
    for (let i = 1; i < prices.length; i++) {
      if (prices[i - 1] > 0 && prices[i] > 0) {
        rets.push(Math.log(prices[i] / prices[i - 1]));
      }
    }
    returnsMap[sym] = rets;
    if (rets.length < minSample) minSample = rets.length;
  }

  const matrix = symbols.map((rowSym, i) =>
    symbols.map((colSym, j) => {
      if (i === j) return 1.0;
      return computePearsonCorrelation(returnsMap[rowSym], returnsMap[colSym]);
    })
  );

  return {
    symbols,
    matrix,
    sampleSize: Number.isFinite(minSample) ? minSample : 0,
  };
}

// ============================================================================
// Spec V1 §03.3 Quantitative Mathematical Estimators
// ============================================================================

/**
 * §03.3 Microprice: volume-weighted midprice across L1 top-of-book depth.
 */
export function computeMicroprice(
  bid: number,
  ask: number,
  qBid: number,
  qAsk: number
): number {
  const safeBid = Number.isFinite(bid) ? bid : 0;
  const safeAsk = Number.isFinite(ask) ? ask : safeBid;
  const qb = Math.max(0, Number.isFinite(qBid) ? qBid : 0);
  const qa = Math.max(0, Number.isFinite(qAsk) ? qAsk : 0);
  const denom = qb + qa;
  if (denom <= 1e-12) return (safeBid + safeAsk) / 2;
  return Number(((safeAsk * qb + safeBid * qa) / denom).toFixed(6));
}

/**
 * §03.3 Markout at horizon tau: sign(Q) * (P_{t+tau}^mid - P_fill)
 */
export function computeMarkoutTau(
  sideSign: 1 | -1,
  pFill: number,
  pFutureMid: number
): number {
  if (!Number.isFinite(pFill) || !Number.isFinite(pFutureMid)) return 0;
  return Number((sideSign * (pFutureMid - pFill)).toFixed(6));
}

/**
 * §03.3 Almgren-Chriss square-root permanent impact:
 * ΔP_perm(Q) = γ * σ_daily * P_mid * (|Q| / ADV)^α (α ≈ 0.5)
 */
export function computeAlmgrenChrissImpact(params: {
  gamma?: number;
  sigmaDaily: number;
  pMid: number;
  quantity: number;
  adv: number;
  alpha?: number;
}): { deltaPrice: number; impactBps: number } {
  const gamma = params.gamma ?? 0.35;
  const alpha = params.alpha ?? 0.5;
  const adv = Math.max(1e-9, params.adv);
  const pMid = Math.max(1e-9, params.pMid);
  const participation = Math.max(0, Math.abs(params.quantity) / adv);
  const deltaPrice = gamma * Math.max(0, params.sigmaDaily) * pMid * Math.pow(participation, alpha);
  const impactBps = (deltaPrice / pMid) * 10000;
  return {
    deltaPrice: Number(deltaPrice.toFixed(6)),
    impactBps: Number(impactBps.toFixed(2)),
  };
}

/**
 * §03.3 GARCH(1,1): σ_t^2 = ω + α * ε_{t-1}^2 + β * σ_{t-1}^2
 * Enforces covariance stationarity α + β < 1.
 */
export function computeGarch11Volatility(
  returns: number[],
  options?: { omega?: number; alpha?: number; beta?: number; barsPerYear?: number }
): Garch11Result {
  const rawAlpha = Math.max(0, options?.alpha ?? 0.08);
  const rawBeta = Math.max(0, options?.beta ?? 0.88);
  const rawSum = rawAlpha + rawBeta;
  const stationaryInput = rawSum < 0.999;
  const scale = stationaryInput ? 1 : 0.985 / rawSum;
  const alpha = Number((rawAlpha * scale).toFixed(4));
  const beta = Number((rawBeta * scale).toFixed(4));
  const persistence = Number((alpha + beta).toFixed(4));
  const barsPerYear = options?.barsPerYear ?? 252 * 24;

  const valid = returns.filter((r) => Number.isFinite(r));
  if (valid.length < 4) {
    const fallbackVar = 0.0001;
    const omega = options?.omega ?? fallbackVar * (1 - persistence);
    const sigmaPerBar = Math.sqrt(fallbackVar);
    return {
      variance: fallbackVar,
      sigmaPerBar: Number(sigmaPerBar.toFixed(6)),
      annualizedVolPct: Number((sigmaPerBar * Math.sqrt(barsPerYear) * 100).toFixed(2)),
      stationary: persistence < 1,
      omega,
      alpha,
      beta,
      persistence,
    };
  }

  const mean = valid.reduce((s, r) => s + r, 0) / valid.length;
  const centered = valid.map((r) => r - mean);
  const sampleVar = Math.max(
    1e-10,
    centered.reduce((s, e) => s + e * e, 0) / Math.max(1, centered.length - 1)
  );
  const omega = Math.max(1e-12, options?.omega ?? sampleVar * (1 - persistence));

  let sigma2 = sampleVar;
  for (let i = 1; i < centered.length; i++) {
    const epsPrev = centered[i - 1];
    sigma2 = omega + alpha * epsPrev * epsPrev + beta * sigma2;
  }

  const sigmaPerBar = Math.sqrt(Math.max(1e-12, sigma2));
  const annualizedVolPct = Math.min(250, Math.max(0.5, sigmaPerBar * Math.sqrt(barsPerYear) * 100));

  return {
    variance: Number(sigma2.toExponential(4)),
    sigmaPerBar: Number(sigmaPerBar.toFixed(6)),
    annualizedVolPct: Number(annualizedVolPct.toFixed(2)),
    stationary: persistence < 1,
    omega: Number(omega.toExponential(4)),
    alpha,
    beta,
    persistence,
  };
}

/**
 * §03.3 Effective Scale: σ_t^eff = w_atr * ATR_n + (1 - w_atr) * P_t * σ_t
 */
export function computeEffectiveScale(
  atrValue: number,
  price: number,
  garchSigmaPerBar: number,
  wAtr: number = 0.55
): number {
  const w = clamp(wAtr, 0, 1);
  const eff = w * Math.max(0, atrValue) + (1 - w) * Math.max(0, price) * Math.max(0, garchSigmaPerBar);
  return Number(Math.max(1e-9, eff).toFixed(6));
}

/**
 * §03.3 Strict OU Half-Life Estimator: dX_t = θ(μ - X_t)dt + σdW_t, t_{1/2} = ln(2)/θ
 * Returns strictly null + warmupInsufficient on < 20 closed bars or non-mean-reverting θ <= 0.
 */
export function estimateOuHalfLifeBarsDetailed(closes: number[]): OuHalfLifeDetailedResult {
  const validCloses = closes.filter((c) => Number.isFinite(c) && c > 0);
  if (validCloses.length < 20) {
    return {
      halfLifeBars: null,
      warmupInsufficient: true,
      stationary: false,
      theta: null,
      mu: null,
      reason: `WARMUP_INSUFFICIENT (${validCloses.length}/20 bars required)`,
    };
  }

  const x: number[] = [];
  const dx: number[] = [];
  for (let i = 1; i < validCloses.length; i++) {
    const logPrev = Math.log(validCloses[i - 1]);
    const logCurr = Math.log(validCloses[i]);
    x.push(logPrev);
    dx.push(logCurr - logPrev);
  }

  const n = x.length;
  const meanX = x.reduce((s, v) => s + v, 0) / n;
  const meanDx = dx.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (x[i] - meanX) * (dx[i] - meanDx);
    den += (x[i] - meanX) * (x[i] - meanX);
  }
  if (den <= 1e-12) {
    return {
      halfLifeBars: null,
      warmupInsufficient: false,
      stationary: false,
      theta: 0,
      mu: null,
      reason: 'DEGENERATE_ZERO_VARIANCE',
    };
  }

  const slope = num / den; // dX ≈ (a + slope * X)dt => θ = -slope
  const theta = -slope;
  if (theta <= 1e-5) {
    return {
      halfLifeBars: null,
      warmupInsufficient: false,
      stationary: false,
      theta: Number(theta.toFixed(6)),
      mu: null,
      reason: 'NON_MEAN_REVERTING (theta <= 0)',
    };
  }

  const intercept = meanDx - slope * meanX;
  const mu = Math.exp(intercept / theta);
  const halfLife = Math.min(500, Math.max(1, Math.log(2) / theta));

  return {
    halfLifeBars: Number(halfLife.toFixed(2)),
    warmupInsufficient: false,
    stationary: true,
    theta: Number(theta.toFixed(6)),
    mu: Number(mu.toFixed(6)),
    reason: null,
  };
}

/**
 * §03.3 Kaufman Efficiency Ratio: ER_{t,L} = |P_t - P_{t-L}| / Σ |P_{t-i} - P_{t-i-1}| ∈ [0, 1]
 */
export function computeKaufmanEfficiencyRatio(closes: number[], period: number = 14): number {
  const L = Math.max(1, Math.floor(period));
  if (closes.length <= L) return 0;
  const end = closes.length - 1;
  const start = end - L;
  const netMove = Math.abs(closes[end] - closes[start]);
  let pathLength = 0;
  for (let i = start + 1; i <= end; i++) {
    pathLength += Math.abs(closes[i] - closes[i - 1]);
  }
  if (pathLength <= 1e-12) return 0;
  return Number(clamp(netMove / pathLength, 0, 1).toFixed(4));
}

/**
 * §03.3 Velocity Z-Score: Z_t^(h) = (P_t - P_{t-h}) / (σ_t^eff * √h)
 */
export function computeVelocityZScore(
  closes: number[],
  horizonH: number,
  sigmaEffective: number
): number {
  const h = Math.max(1, Math.floor(horizonH));
  if (closes.length <= h || sigmaEffective <= 1e-12) return 0;
  const end = closes[closes.length - 1];
  const base = closes[closes.length - 1 - h];
  const z = (end - base) / (sigmaEffective * Math.sqrt(h));
  return Number(clamp(z, -12, 12).toFixed(3));
}

/**
 * §03.3 Causal Hurst Exponent using strictly backward Rescaled Range (R/S) + Variance-Ratio blend.
 */
export function computeCausalHurstExponent(closes: number[]): number {
  if (closes.length < 20) return estimateHurstProxy(closes);
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      returns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (returns.length < 16) return 0.5;

  const scales = [8, 16, Math.min(32, returns.length)].filter((s, idx, arr) => s <= returns.length && arr.indexOf(s) === idx);
  const logScales: number[] = [];
  const logRs: number[] = [];

  for (const n of scales) {
    const chunkCount = Math.floor(returns.length / n);
    if (chunkCount < 1) continue;
    let rsSum = 0;
    let rsValid = 0;
    for (let c = 0; c < chunkCount; c++) {
      const slice = returns.slice(returns.length - (c + 1) * n, returns.length - c * n);
      const mean = slice.reduce((s, r) => s + r, 0) / n;
      let cum = 0;
      let minCum = 0;
      let maxCum = 0;
      let sumSq = 0;
      for (const r of slice) {
        const d = r - mean;
        cum += d;
        if (cum < minCum) minCum = cum;
        if (cum > maxCum) maxCum = cum;
        sumSq += d * d;
      }
      const std = Math.sqrt(sumSq / n);
      if (std > 1e-12) {
        rsSum += (maxCum - minCum) / std;
        rsValid += 1;
      }
    }
    if (rsValid > 0) {
      logScales.push(Math.log(n));
      logRs.push(Math.log(rsSum / rsValid));
    }
  }

  if (logScales.length < 2) return estimateHurstProxy(closes);
  const mX = logScales.reduce((s, v) => s + v, 0) / logScales.length;
  const mY = logRs.reduce((s, v) => s + v, 0) / logRs.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < logScales.length; i++) {
    num += (logScales[i] - mX) * (logRs[i] - mY);
    den += (logScales[i] - mX) * (logScales[i] - mX);
  }
  const rsSlope = den > 1e-12 ? num / den : 0.5;
  return Number(clamp(rsSlope, 0.15, 0.92).toFixed(3));
}

/**
 * §03.3 3-State HMM Filter emitting π_{m,t} for V1_LOW_VOL | V2_NORMAL_VOL | V3_SHOCK_VOL.
 */
export function evaluateRegimeHmmFilter(params: {
  realizedVolPct: number;
  garchVolPct: number;
  efficiencyRatio: number;
  category: MarketAsset['category'];
  priorPosteriors?: Record<HmmVolRegimeBucket, number>;
  previousState?: HmmVolRegimeBucket;
}): HmmFilterResult {
  const volBaseline = params.category === 'Crypto' ? 42 : params.category === 'Forex' ? 10 : 20;
  const volRatio = ((params.realizedVolPct * 0.5 + params.garchVolPct * 0.5) / Math.max(1, volBaseline));

  // Sticky transition matrix (3x3 row-stochastic: V1, V2, V3)
  const A: number[][] = [
    [0.86, 0.12, 0.02],
    [0.10, 0.80, 0.10],
    [0.03, 0.17, 0.80],
  ];

  const priorVec = params.priorPosteriors
    ? [
        params.priorPosteriors.V1_LOW_VOL ?? 0.25,
        params.priorPosteriors.V2_NORMAL_VOL ?? 0.6,
        params.priorPosteriors.V3_SHOCK_VOL ?? 0.15,
      ]
    : [0.25, 0.60, 0.15];

  // Forward prediction: pi_pred = prior * A
  const pred = [0, 1, 2].map(
    (j) => priorVec[0] * A[0][j] + priorVec[1] * A[1][j] + priorVec[2] * A[2][j]
  );

  // Gaussian emission log-likelihood in volRatio & ER space
  const gauss = (x: number, mu: number, sigma: number) =>
    Math.exp(-0.5 * Math.pow((x - mu) / Math.max(0.05, sigma), 2));

  const likV1 = gauss(volRatio, 0.65, 0.28) * gauss(params.efficiencyRatio, 0.45, 0.28);
  const likV2 = gauss(volRatio, 1.05, 0.35) * gauss(params.efficiencyRatio, 0.55, 0.30);
  const likV3 = gauss(volRatio, 1.85, 0.45) * (volRatio > 1.45 ? 1.25 : 0.65);

  const raw = [pred[0] * likV1, pred[1] * likV2, pred[2] * likV3];
  const sum = raw[0] + raw[1] + raw[2] || 1;
  const posteriors: Record<HmmVolRegimeBucket, number> = {
    V1_LOW_VOL: Number((raw[0] / sum).toFixed(4)),
    V2_NORMAL_VOL: Number((raw[1] / sum).toFixed(4)),
    V3_SHOCK_VOL: Number((1 - Number((raw[0] / sum).toFixed(4)) - Number((raw[1] / sum).toFixed(4))).toFixed(4)),
  };

  const ordered = (Object.entries(posteriors) as [HmmVolRegimeBucket, number][]).sort(
    (a, b) => b[1] - a[1]
  );
  let dominantState = ordered[0][0];
  let hysteresisHeld = false;
  if (
    params.previousState &&
    params.previousState !== dominantState &&
    posteriors[dominantState] - posteriors[params.previousState] < 0.08
  ) {
    dominantState = params.previousState;
    hysteresisHeld = true;
  }

  return {
    version: 'HMM-3S-v1.0',
    posteriors,
    dominantState,
    confidence: Number(posteriors[dominantState].toFixed(4)),
    hysteresisHeld,
    transitionMatrix: A,
  };
}

/**
 * §03.3 Macroeconomic Equilibrium Metrics: Real Yield, 2s10s Curve Slope, VRP, Taylor Benchmark Rate.
 */
export function computeMacroBenchmarks(params: {
  nominalYieldPct: number;
  expectedInflationPct: number;
  yield10Y: number;
  yield2Y: number;
  impliedVolPct: number;
  realizedVolPct: number;
  rStarPct?: number;
  targetInflationPct?: number;
  outputGapPct?: number;
}) {
  const realYieldPct = Number((params.nominalYieldPct - params.expectedInflationPct).toFixed(3));
  const curveSlope2s10sPct = Number((params.yield10Y - params.yield2Y).toFixed(3));
  const varianceRiskPremiumPct = Number((params.impliedVolPct - params.realizedVolPct).toFixed(3));
  const rStar = params.rStarPct ?? 1.0;
  const piTarget = params.targetInflationPct ?? 2.0;
  const yGap = params.outputGapPct ?? 0.0;
  // Taylor Rule: i* = r* + pi + 0.5*(pi - pi_target) + 0.5*y_tilde
  const taylorRatePct = Number(
    (rStar + params.expectedInflationPct + 0.5 * (params.expectedInflationPct - piTarget) + 0.5 * yGap).toFixed(3)
  );
  return {
    realYieldPct,
    curveSlope2s10sPct,
    varianceRiskPremiumPct,
    taylorRatePct,
  };
}

// ============================================================================
export interface FundamentalCalibrationSample {
  interpretationId: string;
  canonicalSymbol: string;
  regime: MarketRegimeType;
  directionalStance: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL' | 'CONFLICTED';
  conditioningScore: number; // -1..+1
  forecastProbability?: number; // 0..1 optional explicit probability
  realizedOutcomePositive: boolean;
  realizedReturnBps: number;
  evaluatedAtIso: string;
}

export interface FundamentalRegimeCalibrationBucket {
  regime: MarketRegimeType;
  sampleSize: number;
  brierScore: number;
  directionalHitRatePct: number;
  empiricalPositiveRate: number;
  meanForecastProbability: number;
  calibrationGap: number;
  calibrated: boolean;
}

export interface FundamentalCalibrationSummary {
  totalSamples: number;
  directionalSamples: number;
  overallBrierScore: number;
  overallHitRatePct: number;
  calibrated: boolean;
  byRegime: FundamentalRegimeCalibrationBucket[];
}

/**
 * Evaluates empirical Brier score & directional hit rate of FundamentalInterpretationV1
 * conditioning forecasts vs realized outcomes across market regimes (PR-10).
 */
export function evaluateFundamentalCalibrationByRegime(
  samples: readonly FundamentalCalibrationSample[]
): FundamentalCalibrationSummary {
  if (samples.length === 0) {
    return {
      totalSamples: 0,
      directionalSamples: 0,
      overallBrierScore: 0,
      overallHitRatePct: 0,
      calibrated: false,
      byRegime: [],
    };
  }

  const deriveProb = (s: FundamentalCalibrationSample): number => {
    if (typeof s.forecastProbability === 'number' && Number.isFinite(s.forecastProbability)) {
      return strictClip(s.forecastProbability, 0.01, 0.99);
    }
    const base = 0.5 + strictClip(s.conditioningScore, -1, 1) * 0.4;
    return strictClip(base, 0.05, 0.95);
  };

  let brierSum = 0;
  let dirCount = 0;
  let dirHits = 0;
  const byRegimeMap = new Map<MarketRegimeType, FundamentalCalibrationSample[]>();

  for (const s of samples) {
    const p = deriveProb(s);
    const y = s.realizedOutcomePositive ? 1 : 0;
    brierSum += Math.pow(p - y, 2);

    if (s.directionalStance === 'TAILWIND' || s.directionalStance === 'HEADWIND') {
      dirCount += 1;
      const hit =
        (s.directionalStance === 'TAILWIND' && s.realizedOutcomePositive) ||
        (s.directionalStance === 'HEADWIND' && !s.realizedOutcomePositive);
      if (hit) dirHits += 1;
    }

    const bucket = byRegimeMap.get(s.regime) ?? [];
    bucket.push(s);
    byRegimeMap.set(s.regime, bucket);
  }

  const byRegime: FundamentalRegimeCalibrationBucket[] = Array.from(byRegimeMap.entries()).map(
    ([regime, items]) => {
      let regBrier = 0;
      let regProbSum = 0;
      let regPosCount = 0;
      let regDirCount = 0;
      let regDirHits = 0;
      for (const s of items) {
        const p = deriveProb(s);
        const y = s.realizedOutcomePositive ? 1 : 0;
        regBrier += Math.pow(p - y, 2);
        regProbSum += p;
        regPosCount += y;
        if (s.directionalStance === 'TAILWIND' || s.directionalStance === 'HEADWIND') {
          regDirCount += 1;
          const hit =
            (s.directionalStance === 'TAILWIND' && s.realizedOutcomePositive) ||
            (s.directionalStance === 'HEADWIND' && !s.realizedOutcomePositive);
          if (hit) regDirHits += 1;
        }
      }
      const n = items.length;
      const brierScore = Number((regBrier / n).toFixed(4));
      const empiricalPositiveRate = Number((regPosCount / n).toFixed(4));
      const meanForecastProbability = Number((regProbSum / n).toFixed(4));
      const calibrationGap = Number(Math.abs(meanForecastProbability - empiricalPositiveRate).toFixed(4));
      return {
        regime,
        sampleSize: n,
        brierScore,
        directionalHitRatePct:
          regDirCount > 0 ? Number(((regDirHits / regDirCount) * 100).toFixed(1)) : 50,
        empiricalPositiveRate,
        meanForecastProbability,
        calibrationGap,
        calibrated: n >= 10 && brierScore <= 0.25 && calibrationGap <= 0.12,
      };
    }
  );

  const overallBrierScore = Number((brierSum / samples.length).toFixed(4));
  const overallHitRatePct =
    dirCount > 0 ? Number(((dirHits / dirCount) * 100).toFixed(1)) : 50;

  return {
    totalSamples: samples.length,
    directionalSamples: dirCount,
    overallBrierScore,
    overallHitRatePct,
    calibrated: samples.length >= 20 && overallBrierScore <= 0.25,
    byRegime,
  };
}

export interface FeatureDriftSeriesInput {
  featureName: string;
  plane: 'P3_QUANT' | 'P3_PATTERN' | 'P5_DATA';
  referenceValues: number[];
  currentValues: number[];
}

export function computeEmpiricalFeatureDrift(
  inputs: FeatureDriftSeriesInput[],
  nowIso: string = new Date().toISOString()
): FeatureDriftMetric[] {
  const bins = 10;
  return inputs.map((item) => {
    const ref = item.referenceValues.filter((v) => Number.isFinite(v));
    const cur = item.currentValues.filter((v) => Number.isFinite(v));
    if (ref.length < 10 || cur.length < 10) {
      return {
        featureName: item.featureName,
        plane: item.plane,
        psi: 0,
        ksStat: 0,
        status: 'NOMINAL',
        meanShiftSigma: 0,
        updatedAt: nowIso,
      };
    }

    const all = [...ref, ...cur];
    const minV = Math.min(...all);
    const maxV = Math.max(...all);
    const span = Math.max(1e-9, maxV - minV);
    const refCounts = Array(bins).fill(0);
    const curCounts = Array(bins).fill(0);
    for (const v of ref) {
      const idx = Math.min(bins - 1, Math.max(0, Math.floor(((v - minV) / span) * bins)));
      refCounts[idx] += 1;
    }
    for (const v of cur) {
      const idx = Math.min(bins - 1, Math.max(0, Math.floor(((v - minV) / span) * bins)));
      curCounts[idx] += 1;
    }

    let psi = 0;
    let cdfRef = 0;
    let cdfCur = 0;
    let ksStat = 0;
    for (let b = 0; b < bins; b++) {
      const rb = refCounts[b] / ref.length;
      const cb = curCounts[b] / cur.length;
      cdfRef += rb;
      cdfCur += cb;
      ksStat = Math.max(ksStat, Math.abs(cdfRef - cdfCur));
      psi += (Math.max(0.0001, cb) - Math.max(0.0001, rb)) * Math.log(Math.max(0.0001, cb) / Math.max(0.0001, rb));
    }

    const meanRef = ref.reduce((s, v) => s + v, 0) / ref.length;
    const meanCur = cur.reduce((s, v) => s + v, 0) / cur.length;
    const varRef = ref.reduce((s, v) => s + (v - meanRef) * (v - meanRef), 0) / Math.max(1, ref.length - 1);
    const stdRef = Math.max(1e-6, Math.sqrt(varRef));
    const meanShiftSigma = Number(((meanCur - meanRef) / stdRef).toFixed(2));
    const psiRounded = Number(Math.max(0, psi).toFixed(3));
    const ksRounded = Number(ksStat.toFixed(3));
    const status: FeatureDriftMetric['status'] =
      psiRounded > 0.25 ? 'DRIFT_ALERT' : psiRounded >= 0.1 ? 'WATCH' : 'NOMINAL';

    return {
      featureName: item.featureName,
      plane: item.plane,
      psi: psiRounded,
      ksStat: ksRounded,
      status,
      meanShiftSigma,
      updatedAt: nowIso,
    };
  });
}

export interface IsolatedCandidateModelRecord {
  candidateId: string;
  name: string;
  architecture: string;
  version: string;
  sandboxStage: 'CANDIDATE_SANDBOX' | 'SHADOW_EVALUATION' | 'PROMOTION_PROPOSED' | 'ARCHIVED';
  isolationEnforced: true;
  canAccessExecution: false;
  canMutateRiskPolicy: false;
  targetChampionModelId: string;
  targetHorizon: string;
  observedSampleSize: number;
  candidateSharpeOos: number | null;
  candidateEce: number | null;
  candidateBrier: number | null;
  maxPsiDrift: number;
  promotionProposalId: string | null;
  proposedBy: string | null;
  createdAtIso: string;
  lastEvaluatedIso: string | null;
}

export interface CandidateVsChampionComparison {
  candidateId: string;
  championModelId: string;
  isolationIntact: true;
  sharpeDelta: number | null;
  psiDelta: number;
  eligibleForHumanProposal: boolean;
  blockers: string[];
}

export function compareCandidateVsChampion(params: {
  candidate: IsolatedCandidateModelRecord;
  champion: AlphaModelRecord;
}): CandidateVsChampionComparison {
  const { candidate, champion } = params;
  const blockers: string[] = [];
  if (candidate.observedSampleSize < 20) {
    blockers.push(`Empirical shadow samples ${candidate.observedSampleSize} < 20 minimum.`);
  }
  if (candidate.candidateSharpeOos === null || !Number.isFinite(candidate.candidateSharpeOos)) {
    blockers.push('Candidate OOS Sharpe uncalibrated (null).');
  } else if (candidate.candidateSharpeOos < champion.sharpeOos * 0.9) {
    blockers.push(
      `Candidate OOS Sharpe (${candidate.candidateSharpeOos.toFixed(2)}) trails champion (${champion.sharpeOos.toFixed(2)}) by >10%.`
    );
  }
  if (candidate.candidateEce === null || candidate.candidateEce > 0.05) {
    blockers.push(
      candidate.candidateEce === null
        ? 'Candidate ECE uncalibrated (null).'
        : `Candidate ECE ${candidate.candidateEce.toFixed(4)} exceeds 0.0500 threshold.`
    );
  }
  if (candidate.maxPsiDrift > 0.25) {
    blockers.push(`Candidate feature PSI ${candidate.maxPsiDrift.toFixed(3)} exceeds 0.250 cap.`);
  }

  return {
    candidateId: candidate.candidateId,
    championModelId: champion.modelId,
    isolationIntact: true,
    sharpeDelta:
      candidate.candidateSharpeOos !== null
        ? Number((candidate.candidateSharpeOos - champion.sharpeOos).toFixed(3))
        : null,
    psiDelta: Number((candidate.maxPsiDrift - champion.maxPsiDrift).toFixed(3)),
    eligibleForHumanProposal: blockers.length === 0,
    blockers,
  };
}




