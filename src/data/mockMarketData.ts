// Demo & unit-test fixture data only.
// Server runtime services and institutional catalog views MUST import from ./referenceCatalog.ts.
import { MarketAsset, AIAgent, Strategy, Order, SystemIncident, AuditRecord, Candle, OrderBookEntry, TradeTick, HourlyPnLPoint } from '../types/atlas';

export const INITIAL_ASSETS: MarketAsset[] = [
  {
    symbol: 'BTC/USD',
    name: 'Bitcoin Perpetual',
    category: 'Crypto',
    price: 88640.50,
    change24h: 3.42,
    high24h: 89950.00,
    low24h: 85210.00,
    volume24h: '$3.42B',
    spreadBps: 0.4,
    decimals: 2,
  },
  {
    symbol: 'ETH/USD',
    name: 'Ethereum Perpetual',
    category: 'Crypto',
    price: 3420.75,
    change24h: 2.15,
    high24h: 3495.00,
    low24h: 3310.20,
    volume24h: '$1.86B',
    spreadBps: 0.6,
    decimals: 2,
  },
  {
    symbol: 'SOL/USD',
    name: 'Solana Perpetual',
    category: 'Crypto',
    price: 190.50,
    change24h: 2.84,
    high24h: 196.40,
    low24h: 184.10,
    volume24h: '$840M',
    spreadBps: 0.8,
    decimals: 2,
  },
  {
    symbol: 'EUR/USD',
    name: 'Euro / US Dollar Spot',
    category: 'Forex',
    price: 1.0842,
    change24h: -0.18,
    high24h: 1.0885,
    low24h: 1.0822,
    volume24h: '$12.4B',
    spreadBps: 0.2,
    decimals: 4,
  },
  {
    symbol: 'USD/JPY',
    name: 'US Dollar / Japanese Yen',
    category: 'Forex',
    price: 154.32,
    change24h: 0.44,
    high24h: 154.80,
    low24h: 153.65,
    volume24h: '$9.8B',
    spreadBps: 0.3,
    decimals: 2,
  },
  {
    symbol: 'NVDA',
    name: 'NVIDIA Corp Equity',
    category: 'Equities',
    price: 138.85,
    change24h: 4.12,
    high24h: 140.20,
    low24h: 134.10,
    volume24h: '$4.12B',
    spreadBps: 0.8,
    decimals: 2,
  },
  {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF Trust',
    category: 'Equities',
    price: 588.40,
    change24h: 0.82,
    high24h: 589.60,
    low24h: 584.20,
    volume24h: '$8.25B',
    spreadBps: 0.2,
    decimals: 2,
  },
  {
    symbol: 'GOLD',
    name: 'Spot Gold XAU/USD',
    category: 'Commodities',
    price: 2684.50,
    change24h: 0.64,
    high24h: 2692.00,
    low24h: 2668.00,
    volume24h: '$2.10B',
    spreadBps: 0.5,
    decimals: 2,
  },
  {
    symbol: 'CRUDE-WTI',
    name: 'WTI Crude Futures',
    category: 'Commodities',
    price: 71.35,
    change24h: -1.24,
    high24h: 73.10,
    low24h: 70.85,
    volume24h: '$1.45B',
    spreadBps: 0.9,
    decimals: 2,
  },
  {
    symbol: 'PRED-FED-RATE',
    name: 'Fed Rate Cut Probability (Kalshi)',
    category: 'Prediction',
    price: 78.4,
    change24h: 5.2,
    high24h: 82.0,
    low24h: 72.0,
    volume24h: '$18.4M',
    spreadBps: 1.2,
    decimals: 1,
  },
];

export function generateHistoricalCandles(basePrice: number, count: number = 40): Candle[] {
  const candles: Candle[] = [];
  let currentPrice = basePrice * 0.94;
  const now = Date.now();
  const intervalMs = 60 * 1000 * 15; // 15 min candles

  for (let i = count; i >= 0; i--) {
    const time = new Date(now - i * intervalMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const volatility = currentPrice * 0.0035;
    const change = (Math.random() - 0.48) * volatility;
    const open = currentPrice;
    const close = open + change;
    const high = Math.max(open, close) + Math.random() * volatility * 0.8;
    const low = Math.min(open, close) - Math.random() * volatility * 0.8;
    const volume = Math.floor(Math.random() * 850 + 120);

    candles.push({
      time,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
    });
    currentPrice = close;
  }
  return candles;
}

export function generateOrderBook(midPrice: number, decimals: number = 2): { bids: OrderBookEntry[]; asks: OrderBookEntry[] } {
  const bids: OrderBookEntry[] = [];
  const asks: OrderBookEntry[] = [];
  const step = midPrice * 0.0003;

  let cumBidTotal = 0;
  for (let i = 1; i <= 8; i++) {
    const price = midPrice - i * step;
    const size = Number((Math.random() * 2.5 + 0.4).toFixed(3));
    cumBidTotal += size;
    bids.push({
      price: Number(price.toFixed(decimals)),
      size,
      total: Number(cumBidTotal.toFixed(3)),
    });
  }

  let cumAskTotal = 0;
  for (let i = 1; i <= 8; i++) {
    const price = midPrice + i * step;
    const size = Number((Math.random() * 2.5 + 0.4).toFixed(3));
    cumAskTotal += size;
    asks.push({
      price: Number(price.toFixed(decimals)),
      size,
      total: Number(cumAskTotal.toFixed(3)),
    });
  }

  return { bids, asks };
}

export const INITIAL_AGENTS: AIAgent[] = [
  {
    id: 'MARKET_INTEL',
    name: 'Market Intelligence',
    title: 'Macro & Global Sentiment Synthesis',
    specialty: 'Interest rate curves, cross-asset flow, geopolitical risk indexes',
    status: 'NOMINAL',
    confidence: 94,
    latestRationale: 'Bond yield stabilization in Treasury 10Y (4.38%) supports crypto and equity risk appetite. Liquidity score 8.4/10.',
    timestamp: 'Just now',
  },
  {
    id: 'QUANT_ENGINE',
    name: 'Quantitative Engine',
    title: 'Statistical Arbitrage & Microstructure Alpha',
    specialty: 'Ornstein-Uhlenbeck mean-reversion, volatility surface arbitrage, co-integration',
    status: 'ANALYZING',
    confidence: 88,
    latestRationale: 'BTC/ETH price ratio expanded to +2.4σ divergence. Statistical edge +14.2 bps for mean-reverting long ETH / short BTC leg.',
    timestamp: '2m ago',
  },
  {
    id: 'PATTERN_RECOG',
    name: 'Pattern Recognition',
    title: 'Microstructure & Order Flow Imbalance',
    specialty: 'L2 orderbook depth skew, volume profile POC, iceberg order detection',
    status: 'NOMINAL',
    confidence: 91,
    latestRationale: 'Aggressive bid absorption observed at $88,400 with +28% bid book skew within 25 bps. Breakout continuation probable.',
    timestamp: '4m ago',
  },
  {
    id: 'RISK_GUARDIAN',
    name: 'Risk Guardian (Pre-Trade)',
    title: 'Pre-Trade & Post-Trade Risk Enforcement',
    specialty: 'Parametric VaR 99%, single-asset concentration limits, circuit breaker vetoes',
    status: 'NOMINAL',
    confidence: 99,
    latestRationale: 'Portfolio VaR currently at $34,200 against $75,000 ceiling (45.6% cap). All safety gate invariants confirmed cleared.',
    timestamp: '1m ago',
  },
];

export const INITIAL_STRATEGIES: Strategy[] = [
  {
    id: 'STRAT-01',
    name: 'BTC/ETH Statistical Arbitrage',
    type: 'STAT_ARB',
    stage: 'LIVE',
    targetAsset: 'BTC/USD, ETH/USD',
    capitalAllocated: 3500000,
    pnlTotal: 184200,
    pnlPercent: 5.26,
    sharpe: 2.42,
    maxDrawdown: 3.8,
    winRate: 64.2,
    status: 'ACTIVE',
    parameters: {
      lookbackDays: 60,
      stopLossBps: 40,
      takeProfitBps: 80,
      maxLeverage: 3.0,
      kellyMultiplier: 0.35,
    },
  },
  {
    id: 'STRAT-02',
    name: 'Cross-Venue Microstructure MM',
    type: 'MARKET_MAKING',
    stage: 'LIVE',
    targetAsset: 'EUR/USD, BTC/USD',
    capitalAllocated: 4200000,
    pnlTotal: 298100,
    pnlPercent: 7.10,
    sharpe: 3.12,
    maxDrawdown: 2.1,
    winRate: 72.8,
    status: 'ACTIVE',
    parameters: {
      lookbackDays: 30,
      stopLossBps: 25,
      takeProfitBps: 45,
      maxLeverage: 4.5,
      kellyMultiplier: 0.45,
    },
  },
  {
    id: 'STRAT-03',
    name: 'Adaptive Volatility Surface Breakout',
    type: 'VOL_ARB',
    stage: 'PAPER',
    targetAsset: 'NVDA, SPY',
    capitalAllocated: 1800000,
    pnlTotal: 74500,
    pnlPercent: 4.14,
    sharpe: 1.95,
    maxDrawdown: 5.4,
    winRate: 56.4,
    status: 'ACTIVE',
    parameters: {
      lookbackDays: 90,
      stopLossBps: 60,
      takeProfitBps: 120,
      maxLeverage: 2.5,
      kellyMultiplier: 0.30,
    },
  },
  {
    id: 'STRAT-04',
    name: 'Macro Momentum Trend-Follower',
    type: 'MOMENTUM',
    stage: 'PAPER',
    targetAsset: 'GOLD, CRUDE-WTI',
    capitalAllocated: 1200000,
    pnlTotal: 38200,
    pnlPercent: 3.18,
    sharpe: 1.74,
    maxDrawdown: 6.2,
    winRate: 52.9,
    status: 'ACTIVE',
    parameters: {
      lookbackDays: 120,
      stopLossBps: 75,
      takeProfitBps: 180,
      maxLeverage: 2.0,
      kellyMultiplier: 0.25,
    },
  },
  {
    id: 'STRAT-05',
    name: 'Prediction Market Mispricing Arb',
    type: 'PREDICTION_ARB',
    stage: 'BACKTEST',
    targetAsset: 'PRED-FED-RATE',
    capitalAllocated: 500000,
    pnlTotal: 14200,
    pnlPercent: 2.84,
    sharpe: 2.10,
    maxDrawdown: 4.1,
    winRate: 68.0,
    status: 'ACTIVE',
    parameters: {
      lookbackDays: 45,
      stopLossBps: 35,
      takeProfitBps: 70,
      maxLeverage: 1.5,
      kellyMultiplier: 0.40,
    },
  },
  {
    id: 'STRAT-06',
    name: 'Liquidity Sweep + Rolling POC',
    type: 'STAT_ARB',
    stage: 'PAPER',
    targetAsset: 'BTC/USD',
    capitalAllocated: 10000,
    pnlTotal: 0,
    pnlPercent: 0,
    sharpe: 1.88,
    maxDrawdown: 4.6,
    winRate: 58.5,
    status: 'ACTIVE',
    parameters: {
      lookbackDays: 100,
      stopLossBps: 50,
      takeProfitBps: 75,
      maxLeverage: 1.0,
      kellyMultiplier: 1.0,
    },
  },
  {
    id: 'STRAT-07',
    name: 'Sweep & ATR(100)x0.2 POC Magnet',
    type: 'VOL_ARB',
    stage: 'PAPER',
    targetAsset: 'ETH/USD',
    capitalAllocated: 10000,
    pnlTotal: 0,
    pnlPercent: 0,
    sharpe: 1.94,
    maxDrawdown: 4.2,
    winRate: 60.2,
    status: 'ACTIVE',
    parameters: {
      lookbackDays: 120,
      stopLossBps: 50,
      takeProfitBps: 60,
      maxLeverage: 1.0,
      kellyMultiplier: 1.0,
    },
  },
];

export const INITIAL_ORDERS: Order[] = [
  {
    id: 'ORD-894102',
    symbol: 'BTC/USD',
    side: 'BUY',
    type: 'LIMIT',
    quantity: 4.5,
    price: 88520.00,
    executedPrice: 88520.00,
    notional: 398340.00,
    status: 'FILLED',
    executionMode: 'AUTO',
    venue: 'BINANCE_INST',
    timestamp: '10:14:22',
    feeBps: 3.5,
  },
  {
    id: 'ORD-894098',
    symbol: 'ETH/USD',
    side: 'SELL',
    type: 'TWAP',
    quantity: 65.0,
    price: 3422.50,
    executedPrice: 3421.80,
    notional: 222417.00,
    status: 'FILLED',
    executionMode: 'ASSISTED',
    venue: 'COINBASE_PRIME',
    timestamp: '10:12:05',
    feeBps: 4.0,
  },
  {
    id: 'ORD-894081',
    symbol: 'EUR/USD',
    side: 'BUY',
    type: 'MARKET',
    quantity: 500000,
    price: 1.0842,
    executedPrice: 1.0842,
    notional: 542100.00,
    status: 'FILLED',
    executionMode: 'AUTO',
    venue: 'LMAX_DIGITAL',
    timestamp: '10:08:44',
    feeBps: 1.8,
  },
  {
    id: 'ORD-894052',
    symbol: 'NVDA',
    side: 'BUY',
    type: 'LIMIT',
    quantity: 1200,
    price: 138.40,
    executedPrice: 138.40,
    notional: 166080.00,
    status: 'FILLED',
    executionMode: 'MANUAL',
    venue: 'NASDAQ_INET',
    timestamp: '09:58:19',
    feeBps: 2.5,
  },
];

export const INITIAL_INCIDENTS: SystemIncident[] = [
  {
    id: 'INC-2026-081',
    plane: 'P4_EXECUTION',
    severity: 'INFO',
    title: 'LMAX Adapter Rate Limit Throttled',
    message: 'LMAX FX connection rate throttled from 800 req/s to 650 req/s to prevent exchange-side 429 backpressure.',
    timestamp: '12m ago',
    resolved: true,
    acknowledged: true,
  },
  {
    id: 'INC-2026-079',
    plane: 'P5_DATA_PLANE',
    severity: 'WARNING',
    title: 'TimescaleDB Partition Auto-Compaction',
    message: 'High tick volume on Crypto tick stream triggered automatic chunk compaction on partition 2026_W46.',
    timestamp: '34m ago',
    resolved: true,
    acknowledged: true,
  },
  {
    id: 'INC-2026-074',
    plane: 'P3_INTELLIGENCE',
    severity: 'INFO',
    title: 'Model Weight Auto-Rebalance',
    message: 'Quantitative Engine weights dynamically re-indexed: Volatility Arbitrage +4% weight based on 7-day Sharpe.',
    timestamp: '1h 10m ago',
    resolved: true,
    acknowledged: true,
  },
];

export const INITIAL_AUDIT_LOGS: AuditRecord[] = [
  {
    id: 'AUD-9941',
    timestamp: '10:14:22',
    actor: 'STRAT_ENGINE (Auto)',
    action: 'DISPATCH_ORDER',
    details: 'Submitted BUY 4.5 BTC/USD @ 88520.00 -> Passed Pre-Trade Gate -> Filled on BINANCE_INST',
    plane: 'P4_EXECUTION',
    hash: '0x8f2a...4b19',
  },
  {
    id: 'AUD-9940',
    timestamp: '10:11:45',
    actor: 'SYS_ADMIN (Owner)',
    action: 'UPDATE_FEATURE_FLAG',
    details: 'Flag HFT_LOW_LATENCY_GATEWAY toggled to ENABLED',
    plane: 'P2_CONTROL_PLANE',
    hash: '0x3c11...88de',
  },
  {
    id: 'AUD-9939',
    timestamp: '10:05:12',
    actor: 'RISK_GUARDIAN (Agent)',
    action: 'VALIDATE_VAR_LIMIT',
    details: 'Parametric VaR 99% evaluated at $34,200 (Permitted $75,000) -> Status: VERIFIED',
    plane: 'P3_INTELLIGENCE',
    hash: '0x59aa...02ef',
  },
  {
    id: 'AUD-9938',
    timestamp: '09:48:30',
    actor: 'FILL_RECONCILER (Daemon)',
    action: 'LEDGER_SETTLEMENT',
    details: 'Reconciled 14 executions into PostgreSQL Timescale balance sheet. Zero drift detected.',
    plane: 'P5_DATA_PLANE',
    hash: '0x10f4...b39a',
  },
];

export function generateInitialHourlyPnL(targetCurrentPnL: number): HourlyPnLPoint[] {
  const nowHour = new Date().getHours();
  // Build hours from 00:00 up to current hour; if early morning (< 6), start from 18:00 Globex session open
  const hours: number[] = [];
  if (nowHour >= 6) {
    for (let h = 0; h <= nowHour; h++) hours.push(h);
  } else {
    for (let h = 18; h <= 23; h++) hours.push(h);
    for (let h = 0; h <= nowHour; h++) hours.push(h);
  }

  // Deterministic institutional intraday P&L curve shape that ends cleanly at targetCurrentPnL
  const shapeWeights = [
    0.04, 0.09, 0.06, 0.14, 0.22, 0.19, 0.27, 0.35, 0.31, 0.44, 0.56, 0.52,
    0.64, 0.71, 0.68, 0.79, 0.85, 0.82, 0.91, 0.96, 0.93, 0.98, 0.97, 1.0,
  ];

  const points: HourlyPnLPoint[] = [];
  let highWaterMark = 0;
  let prevCum = 0;

  hours.forEach((h, idx) => {
    const isLast = idx === hours.length - 1;
    const weightIdx = Math.min(shapeWeights.length - 1, Math.round((idx / Math.max(1, hours.length - 1)) * (shapeWeights.length - 1)));
    const cumPnL = isLast
      ? Number(targetCurrentPnL.toFixed(2))
      : Number((targetCurrentPnL * shapeWeights[weightIdx]).toFixed(2));
    const delta = idx === 0 ? cumPnL : Number((cumPnL - prevCum).toFixed(2));
    highWaterMark = Math.max(highWaterMark, cumPnL);
    prevCum = cumPnL;

    points.push({
      hour: `${String(h).padStart(2, '0')}:00`,
      cumulativePnL: cumPnL,
      hourlyDelta: delta,
      highWaterMark: Number(highWaterMark.toFixed(2)),
      isCurrentHour: isLast,
    });
  });

  return points;
}

export const CORRELATION_LABELS = [
  'BTC/USD',
  'ETH/USD',
  'NVDA',
  'SPY',
  'EUR/USD',
  'GOLD',
  'CRUDE',
] as const;

export const BASE_CORRELATION_MATRIX: number[][] = [
  // BTC   ETH   NVDA   SPY   EUR   GOLD  CRUDE
  [ 1.00,  0.89,  0.46,  0.41,  0.18,  0.24, -0.11], // BTC/USD
  [ 0.89,  1.00,  0.48,  0.43,  0.21,  0.19, -0.09], // ETH/USD
  [ 0.46,  0.48,  1.00,  0.76,  0.12, -0.14,  0.08], // NVDA
  [ 0.41,  0.43,  0.76,  1.00,  0.28, -0.08,  0.19], // SPY
  [ 0.18,  0.21,  0.12,  0.28,  1.00,  0.52,  0.14], // EUR/USD
  [ 0.24,  0.19, -0.14, -0.08,  0.52,  1.00,  0.31], // GOLD
  [-0.11, -0.09,  0.08,  0.19,  0.14,  0.31,  1.00], // CRUDE
];

