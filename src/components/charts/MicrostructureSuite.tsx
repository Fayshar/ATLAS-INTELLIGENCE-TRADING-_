import React, { useEffect, useMemo, useState } from 'react';
import {
  buildMicrostructureSuiteSnapshot,
  simulateOrderBookWalk,
  type FootprintCandle,
  type MicrostructureSuiteSnapshot,
  type TickQuotePoint,
} from '../../domain/microstructureCharts';
import type { NormalizedTickRecord } from '../../domain/marketInfrastructure';
import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../../types/atlas';
import { MasterChartRegistry } from './MasterChartRegistry';
import { Activity, BarChart2, Layers, TrendingUp } from 'lucide-react';

export type MicrostructureViewMode = 'FOOTPRINT' | 'DEPTH_WALK' | 'DOM_LADDER' | 'TICK_SPREAD';

interface FootprintOrderFlowChartProps {
  snapshot: MicrostructureSuiteSnapshot;
}

export const FootprintOrderFlowChart: React.FC<FootprintOrderFlowChartProps> = ({ snapshot }) => {
  const visibleCandles = useMemo(
    () => snapshot.footprintCandles.slice(-10),
    [snapshot.footprintCandles]
  );
  const [hoveredCandle, setHoveredCandle] = useState<FootprintCandle | null>(null);

  if (visibleCandles.length === 0) {
    return (
      <div className="py-6 border-y border-slate-300/70 dark:border-slate-700/60 text-center text-xs font-mono text-slate-400">
        No closed OHLCV bars available to decompose intra-candle Bid × Ask footprint levels.
      </div>
    );
  }

  const activeInspect = hoveredCandle ?? visibleCandles[visibleCandles.length - 1];
  const dec = Math.min(6, Math.max(2, snapshot.decimals));

  return (
    <div className="space-y-3">
      {/* Footprint Epistemic Provenance & Hover Readout */}
      <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono border-y border-slate-300/70 dark:border-slate-700/60 py-2 tabular-nums">
        <div className="flex items-center flex-wrap gap-2 text-slate-300">
          <span className="text-blue-300 font-semibold">{snapshot.footprintProvenance}</span>
          <span aria-hidden="true">·</span>
          <span>Bar {activeInspect.time}</span>
          <span aria-hidden="true">·</span>
          <span>
            POC <strong className="text-blue-300">${activeInspect.pocPrice.toFixed(dec)}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Bid Vol <strong className="text-rose-400">{activeInspect.totalBidVolume}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Ask Vol <strong className="text-emerald-400">{activeInspect.totalAskVolume}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Delta{' '}
            <strong className={activeInspect.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {activeInspect.delta >= 0 ? '+' : ''}
              {activeInspect.delta}
            </strong>
          </span>
        </div>
        <div className="text-slate-400">
          Session POC <strong className="text-slate-100">${snapshot.sessionPocPrice.toFixed(dec)}</strong>
          {' · '}
          Cum Delta{' '}
          <strong className={snapshot.sessionNetDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
            {snapshot.sessionNetDelta >= 0 ? '+' : ''}
            {snapshot.sessionNetDelta}
          </strong>
        </div>
      </div>

      {/* Left Session Volume Profile + Central Bid x Ask Footprint Candles */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50">
        {/* Session Volume Profile (Left 3 cols) */}
        <div className="lg:col-span-3 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60 pb-1">
            <span>Session Vol Profile</span>
            <span>Bid | Ask</span>
          </div>
          <div className="space-y-1">
            {snapshot.sessionVolumeProfile.map((bin) => {
              const total = Math.max(1, bin.totalVolume);
              const bidShare = (bin.bidVolume / total) * bin.pctOfMax;
              const askShare = (bin.askVolume / total) * bin.pctOfMax;
              return (
                <div
                  key={bin.price}
                  className={`flex items-center gap-1.5 text-[10px] font-mono tabular-nums px-1 py-0.5 rounded ${
                    bin.isSessionPoc ? 'bg-blue-500/12 ring-1 ring-blue-500/60' : ''
                  }`}
                >
                  <span className="w-16 shrink-0 text-slate-400 truncate">
                    {bin.price.toFixed(dec)}
                  </span>
                  <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="flex-1 h-2.5 rounded-sm overflow-hidden" aria-hidden="true">
                    <rect x="0" y="0" width="100" height="8" fill="var(--bg-elevated)" />
                    <rect
                      x="0"
                      y="0"
                      width={Math.min(100, Math.max(0, bidShare))}
                      height="8"
                      fill="var(--status-red)"
                      fillOpacity="0.72"
                    />
                    <rect
                      x={Math.min(100, Math.max(0, bidShare))}
                      y="0"
                      width={Math.min(100, Math.max(0, askShare))}
                      height="8"
                      fill="var(--status-green)"
                      fillOpacity="0.72"
                    />
                  </svg>
                  <span
                    className={`w-9 text-right shrink-0 ${
                      bin.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {bin.delta >= 0 ? '+' : ''}
                    {bin.delta}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bid x Ask Footprint Columns (Right 9 cols) */}
        <div className="lg:col-span-9 p-3 overflow-x-auto">
          <div className="min-w-[680px]">
            <div
              className="grid gap-1.5"
              style={{ gridTemplateColumns: `repeat(${visibleCandles.length}, minmax(60px, 1fr))` }}
            >
              {visibleCandles.map((fc) => {
                const isBull = fc.close >= fc.open;
                const isHovered = activeInspect.index === fc.index;
                return (
                  <div
                    key={`${fc.index}-${fc.time}`}
                    onMouseEnter={() => setHoveredCandle(fc)}
                    onMouseLeave={() => setHoveredCandle(null)}
                    className={`flex flex-col justify-between border rounded-lg p-1 transition-colors cursor-crosshair ${
                      isHovered
                        ? 'border-blue-500/60 bg-blue-500/10'
                        : 'border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04]'
                    }`}
                  >
                    {/* Candle Polarity + Time Header */}
                    <div className="flex items-center justify-between text-[10px] font-mono border-b border-slate-300/70 dark:border-slate-700/60 pb-1 mb-1">
                      <span className={isBull ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        {isBull ? 'BULL' : 'BEAR'}
                      </span>
                      <span className="text-slate-400 tabular-nums">{fc.time}</span>
                    </div>

                    {/* Bid Vol x Ask Vol Ladder Cells */}
                    <div className="space-y-0.5 flex-1">
                      {fc.levels.map((lvl) => {
                        const buyDom = lvl.delta >= 0;
                        return (
                          <div
                            key={`${fc.index}-${lvl.price}`}
                            title={`Price ${lvl.price.toFixed(dec)} | Bid ${lvl.bidVolume} x Ask ${lvl.askVolume} | Delta ${lvl.delta}`}
                            className={`grid grid-cols-2 text-[10px] font-mono tabular-nums rounded-sm px-1 py-0.5 border ${
                              lvl.isPoc
                                ? 'border-blue-400/90 bg-blue-950/30 font-bold'
                                : buyDom
                                ? 'border-emerald-950/70 bg-emerald-950/30'
                                : 'border-rose-950/70 bg-rose-950/30'
                            }`}
                          >
                            <span
                              className={`text-left ${
                                lvl.isImbalanceBid ? 'text-rose-300 font-bold underline' : 'text-rose-400'
                              }`}
                            >
                              {lvl.bidVolume}
                            </span>
                            <span
                              className={`text-right ${
                                lvl.isImbalanceAsk
                                  ? 'text-emerald-300 font-bold underline'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {lvl.askVolume}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Delta Footer */}
                    <div className="mt-1.5 pt-1 border-t border-slate-300/70 dark:border-slate-700/60 text-[10px] font-mono tabular-nums text-center">
                      <div className={fc.delta >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        Δ {fc.delta >= 0 ? '+' : ''}
                        {fc.delta}
                      </div>
                      <div className="text-slate-500 text-[9px]">
                        Σ {fc.cumulativeDelta >= 0 ? '+' : ''}
                        {fc.cumulativeDelta}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Explanatory Footprint Mechanics Key */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] font-mono text-slate-300 pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60">
        <div>
          <span className="text-rose-400 font-semibold">Bid Volume (Left)</span>: Aggressive selling hitting passive bid liquidity.
        </div>
        <div>
          <span className="text-emerald-400 font-semibold">Ask Volume (Right)</span>: Aggressive buying lifting passive ask liquidity.
        </div>
        <div>
          <span className="text-blue-300 font-semibold">POC Box &amp; Delta</span>: Highest-volume price node per bar; Delta = Ask − Bid.
        </div>
      </div>
    </div>
  );
};

interface CumulativeDepthAndBookWalkChartProps {
  snapshot: MicrostructureSuiteSnapshot;
  orderBook: { bids: readonly OrderBookEntry[]; asks: readonly OrderBookEntry[] };
}

export const CumulativeDepthAndBookWalkChart: React.FC<CumulativeDepthAndBookWalkChartProps> = ({
  snapshot,
  orderBook,
}) => {
  const defaultWalkQty = useMemo(() => {
    const avgSide = Math.max(0.5, (snapshot.totalBidDepth + snapshot.totalAskDepth) / 4);
    return Number(avgSide.toFixed(2));
  }, [snapshot.totalBidDepth, snapshot.totalAskDepth]);

  const [walkSide, setWalkSide] = useState<'BUY' | 'SELL'>('BUY');
  const [walkQtyInput, setWalkQtyInput] = useState<string>(() => String(defaultWalkQty));
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    setWalkQtyInput(String(defaultWalkQty));
    setHoveredIdx(null);
  }, [snapshot.symbol, defaultWalkQty]);

  const dec = Math.min(6, Math.max(2, snapshot.decimals));
  const points = snapshot.cumulativeDepthCurve;
  const parsedWalkQty = Number(walkQtyInput);
  const effectiveWalkQty =
    Number.isFinite(parsedWalkQty) && parsedWalkQty > 0 ? parsedWalkQty : defaultWalkQty;

  const bookWalk = useMemo(
    () => simulateOrderBookWalk(orderBook, walkSide, effectiveWalkQty, snapshot.midPrice),
    [orderBook, walkSide, effectiveWalkQty, snapshot.midPrice]
  );

  if (points.length === 0) {
    return (
      <div className="py-6 border-y border-slate-300/70 dark:border-slate-700/60 text-center text-xs font-mono text-slate-400">
        No L2 order book depth levels available for {snapshot.symbol}.
      </div>
    );
  }

  const width = 680;
  const height = 220;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minPx = points[0].price;
  const maxPx = points[points.length - 1].price;
  const pxSpan = maxPx - minPx || 1;
  const maxCum = Math.max(...points.map((p) => p.cumulativeSize), 1);

  const xForPx = (px: number) => padL + ((px - minPx) / pxSpan) * plotW;
  const yForQty = (qty: number) => padT + plotH - (qty / maxCum) * plotH;

  const bidPts = points.filter((p) => p.side === 'BID');
  const askPts = points.filter((p) => p.side === 'ASK');

  const buildStepPath = (pts: typeof points, side: 'BID' | 'ASK') => {
    if (pts.length === 0) return { line: '', area: '' };
    const baselineY = padT + plotH;
    let d = '';
    if (side === 'BID') {
      d = `M ${xForPx(pts[0].price)} ${yForQty(pts[0].cumulativeSize)}`;
      for (let i = 1; i < pts.length; i++) {
        const prevY = yForQty(pts[i - 1].cumulativeSize);
        const curX = xForPx(pts[i].price);
        const curY = yForQty(pts[i].cumulativeSize);
        d += ` L ${curX} ${prevY} L ${curX} ${curY}`;
      }
      const area = `${d} L ${xForPx(pts[pts.length - 1].price)} ${baselineY} L ${xForPx(
        pts[0].price
      )} ${baselineY} Z`;
      return { line: d, area };
    } else {
      d = `M ${xForPx(pts[0].price)} ${yForQty(pts[0].cumulativeSize)}`;
      for (let i = 1; i < pts.length; i++) {
        const curX = xForPx(pts[i].price);
        const prevY = yForQty(pts[i - 1].cumulativeSize);
        const curY = yForQty(pts[i].cumulativeSize);
        d += ` L ${curX} ${prevY} L ${curX} ${curY}`;
      }
      const area = `${d} L ${xForPx(pts[pts.length - 1].price)} ${baselineY} L ${xForPx(
        pts[0].price
      )} ${baselineY} Z`;
      return { line: d, area };
    }
  };

  const bidSvg = buildStepPath(bidPts, 'BID');
  const askSvg = buildStepPath(askPts, 'ASK');
  const midX = xForPx(snapshot.midPrice);
  const inspectedPt = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="space-y-4">
      {/* Order Book Anatomy Summary Strip (Best Bid / Spread Area / Best Ask / Microprice) */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
        <div className="p-2.5">
          <div className="text-[11px] text-slate-400">Best Bid (Buyers)</div>
          <div className="text-sm font-bold text-emerald-400 mt-0.5">${snapshot.bestBid.toFixed(dec)}</div>
          <div className="text-[10px] text-slate-500">Depth {snapshot.totalBidDepth.toFixed(2)}</div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-slate-400">Spread Area &amp; Mid</div>
          <div className="text-sm font-bold text-slate-100 mt-0.5">${snapshot.midPrice.toFixed(dec)}</div>
          <div className="text-[10px] text-blue-300">
            ${snapshot.spreadAbs.toFixed(dec)} ({snapshot.spreadBps} bps)
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-slate-400">Best Ask (Sellers)</div>
          <div className="text-sm font-bold text-rose-400 mt-0.5">${snapshot.bestAsk.toFixed(dec)}</div>
          <div className="text-[10px] text-slate-500">Depth {snapshot.totalAskDepth.toFixed(2)}</div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-slate-400">Microprice &amp; Walls</div>
          <div className="text-sm font-bold text-blue-300 mt-0.5">
            ${snapshot.microprice.toFixed(Math.min(6, dec + 2))}
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            {snapshot.thickBidWallPrice
              ? `Bid Wall $${snapshot.thickBidWallPrice.toFixed(dec)}`
              : 'Balanced Book'}
          </div>
        </div>
      </div>

      {/* Stepped Cumulative Bid / Ask Depth Chart */}
      <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono tabular-nums">
          <span className="text-slate-200 font-semibold">
            Cumulative L2 Orderbook Depth ({snapshot.symbol})
          </span>
          <span className="text-slate-400">
            {inspectedPt
              ? `${inspectedPt.side} $${inspectedPt.price.toFixed(dec)} · Level ${inspectedPt.levelSize} · Cum ${inspectedPt.cumulativeSize}${
                  inspectedPt.isThickWall ? ' · THICK WALL' : ''
                }`
              : `${snapshot.bookProvenance} · Hover nodes to inspect cumulative depth`}
          </span>
        </div>

        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[210px] select-none overflow-visible">
          {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
            const y = padT + pct * plotH;
            const qtyLabel = ((1 - pct) * maxCum).toFixed(1);
            return (
              <g key={pct}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="rgba(51, 65, 85, 0.35)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {qtyLabel}
                </text>
              </g>
            );
          })}

          {bidSvg.area && <path d={bidSvg.area} fill="rgba(16, 185, 129, 0.18)" />}
          {bidSvg.line && <path d={bidSvg.line} fill="none" stroke="#10b981" strokeWidth="2" />}

          {askSvg.area && <path d={askSvg.area} fill="rgba(244, 63, 94, 0.18)" />}
          {askSvg.line && <path d={askSvg.line} fill="none" stroke="#f43f5e" strokeWidth="2" />}

          <line
            x1={midX}
            y1={padT}
            x2={midX}
            y2={padT + plotH}
            stroke="#3b82f6"
            strokeDasharray="4 3"
            strokeWidth="1.2"
          />

          {points.map((pt, idx) => {
            const cx = xForPx(pt.price);
            const cy = yForQty(pt.cumulativeSize);
            return (
              <circle
                key={`${pt.side}-${pt.price}-${idx}`}
                cx={cx}
                cy={cy}
                r={pt.isThickWall ? 4.5 : 3}
                fill={pt.side === 'BID' ? '#10b981' : '#f43f5e'}
                stroke={pt.isThickWall ? '#facc15' : '#020617'}
                strokeWidth={pt.isThickWall ? 1.5 : 1}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-crosshair"
              />
            );
          })}

          {/* Price Axis Ticks */}
          {[minPx, snapshot.bestBid, snapshot.bestAsk, maxPx].map((px, i) => (
            <text
              key={`${i}-${px}`}
              x={xForPx(px)}
              y={height - 6}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              ${px.toFixed(dec)}
            </text>
          ))}
        </svg>
      </div>

      {/* Discrete Level-by-Level Book Walk Simulator */}
      <div className="pt-3.5 border-t border-slate-300/70 dark:border-slate-700/60 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
          <div>
            <div className="text-xs font-semibold text-slate-100">
              Discrete Order Book Walk &amp; Market Impact Simulator
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Simulates sequential level exhaustion without mutating order state.
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono">
            <div className="flex items-center gap-1 p-0.5 atlas-segmented-group rounded-lg">
              <button
                type="button"
                onClick={() => setWalkSide('BUY')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  walkSide === 'BUY'
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Buy (Lift Asks)
              </button>
              <button
                type="button"
                onClick={() => setWalkSide('SELL')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  walkSide === 'SELL'
                    ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Sell (Hit Bids)
              </button>
            </div>

            <label className="flex items-center gap-1.5 text-slate-300">
              <span>Qty</span>
              <input
                type="number"
                min="0.01"
                step="0.5"
                value={walkQtyInput}
                onChange={(e) => setWalkQtyInput(e.target.value)}
                aria-label="Order book walk target quantity"
                className="w-20 px-2 py-1 atlas-input rounded-lg tabular-nums"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-4 text-xs font-mono tabular-nums text-slate-300">
          <span>
            Filled: <strong className="text-slate-100">{bookWalk.filledQty}</strong> / {bookWalk.requestedQty}
          </span>
          <span>·</span>
          <span>
            VWAP Fill: <strong className="text-blue-300">${bookWalk.vwapPrice.toFixed(dec)}</strong>
          </span>
          <span>·</span>
          <span>
            Est. Slippage:{' '}
            <strong className={bookWalk.slippageBps > 8 ? 'text-blue-300' : 'text-emerald-400'}>
              {bookWalk.slippageBps} bps
            </strong>
          </span>
          <span>·</span>
          <span>Levels Swept: {bookWalk.levelsConsumed}</span>
          {bookWalk.unfilledQty > 0 && (
            <>
              <span>·</span>
              <span className="text-rose-400 font-semibold">
                Unfilled Remainder: {bookWalk.unfilledQty}
              </span>
            </>
          )}
        </div>

        <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
              <tr>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Level</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Price</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Available</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Consumed</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Remaining After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {bookWalk.steps.map((s) => (
                <tr key={s.levelIndex} className="hover:bg-blue-500/5 transition-colors">
                  <td className="py-2.5 px-3.5 text-slate-400">L{s.levelIndex}</td>
                  <td className="py-2.5 px-3.5 text-slate-100">${s.price.toFixed(dec)}</td>
                  <td className="py-2.5 px-3.5 text-right text-slate-300">{s.availableSize}</td>
                  <td
                    className={`py-2.5 px-3.5 text-right font-semibold ${
                      walkSide === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    -{s.consumedSize}
                  </td>
                  <td className="py-2.5 px-3.5 text-right text-blue-300">{s.remainingAfter}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface VerticalDomLadderProps {
  snapshot: MicrostructureSuiteSnapshot;
  onQuickOrderSide?: (side: 'BUY' | 'SELL') => void;
}

export const VerticalDomLadder: React.FC<VerticalDomLadderProps> = ({
  snapshot,
  onQuickOrderSide,
}) => {
  const dec = Math.min(6, Math.max(2, snapshot.decimals));
  const maxRowSize = Math.max(
    1,
    ...snapshot.verticalDomRows.map((r) => Math.max(r.bidSize, r.askSize))
  );

  return (
    <div className="space-y-2.5">
      {/* Aggressive Buyer / Seller Flow Pressure Header */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
        <div className="p-2.5">
          <div className="text-[10px] text-slate-400">Aggressive Sellers (Hit Bid)</div>
          <div className="text-rose-400 font-bold">{snapshot.aggressiveSellSharePct}% of Tape</div>
        </div>
        <div className="p-2.5">
          <div className="text-[10px] text-slate-400">Aggressive Buyers (Lift Ask)</div>
          <div className="text-emerald-400 font-bold">{snapshot.aggressiveBuySharePct}% of Tape</div>
        </div>
      </div>

      {/* Stacked BID | PRICE | ASK Institutional Price Ladder */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden">
        <div className="grid grid-cols-3 text-[11px] font-mono font-semibold text-slate-400 bg-slate-500/[0.04] border-b border-slate-300/70 dark:border-slate-700/60 px-2 py-1.5">
          <span className="text-left text-emerald-400">BID (Passive)</span>
          <span className="text-center text-slate-200">PRICE</span>
          <span className="text-right text-rose-400">ASK (Passive)</span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-[340px] overflow-y-auto text-xs font-mono tabular-nums">
          {snapshot.verticalDomRows.map((row, idx) => {
            if (row.isInsideSpread) {
              return (
                <div
                  key={`spread-${idx}`}
                  className="grid grid-cols-3 items-center px-2 py-1 bg-blue-950/30 border-y border-blue-500/40 text-[11px]"
                >
                  <span className="text-slate-400">Spread</span>
                  <span className="text-center font-bold text-blue-300">
                    ${row.price.toFixed(dec)}
                  </span>
                  <span className="text-right text-blue-300">{snapshot.spreadBps} bps</span>
                </div>
              );
            }

            const bidPct = (row.bidSize / maxRowSize) * 100;
            const askPct = (row.askSize / maxRowSize) * 100;

            return (
              <div
                key={`${row.passiveRole}-${row.price}-${idx}`}
                className={`grid grid-cols-3 items-center px-2 py-1 ${
                  row.isBestBid
                    ? 'bg-emerald-950/30'
                    : row.isBestAsk
                    ? 'bg-rose-950/30'
                    : 'hover:bg-blue-500/5'
                }`}
              >
                {/* BID Column */}
                <div className="relative pr-2 text-left">
                  {row.bidSize > 0 ? (
                    <>
                      <svg
                        viewBox="0 0 100 10"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <rect
                          x="0"
                          y="0"
                          width={Math.min(100, Math.max(0, bidPct))}
                          height="10"
                          fill="var(--status-green)"
                          fillOpacity="0.18"
                        />
                      </svg>
                      <span className="relative z-10 text-[var(--status-green)] font-semibold">
                        {row.bidSize.toFixed(3)}
                        {row.isThickWall ? ' · WALL' : ''}
                      </span>
                    </>
                  ) : (
                    <span className="text-[var(--text-muted)]">—</span>
                  )}
                </div>

                {/* PRICE Column */}
                <div
                  className={`text-center font-semibold ${
                    row.isBestBid
                      ? 'text-[var(--status-green)]'
                      : row.isBestAsk
                      ? 'text-[var(--status-red)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  ${row.price.toFixed(dec)}
                </div>

                {/* ASK Column */}
                <div className="relative pl-2 text-right">
                  {row.askSize > 0 ? (
                    <>
                      <svg
                        viewBox="0 0 100 10"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <rect
                          x={100 - Math.min(100, Math.max(0, askPct))}
                          y="0"
                          width={Math.min(100, Math.max(0, askPct))}
                          height="10"
                          fill="var(--status-red)"
                          fillOpacity="0.18"
                        />
                      </svg>
                      <span className="relative z-10 text-[var(--status-red)] font-semibold">
                        {row.isThickWall ? 'WALL · ' : ''}
                        {row.askSize.toFixed(3)}
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {onQuickOrderSide && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onQuickOrderSide('BUY')}
            className="flex-1 py-1.5 px-3 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors whitespace-nowrap"
          >
            Buy @ Best Ask (${snapshot.bestAsk.toFixed(dec)})
          </button>
          <button
            type="button"
            onClick={() => onQuickOrderSide('SELL')}
            className="flex-1 py-1.5 px-3 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded transition-colors whitespace-nowrap"
          >
            Sell @ Best Bid (${snapshot.bestBid.toFixed(dec)})
          </button>
        </div>
      )}
    </div>
  );
};

interface TickBidAskMidChartProps {
  snapshot: MicrostructureSuiteSnapshot;
}

export const TickBidAskMidChart: React.FC<TickBidAskMidChartProps> = ({ snapshot }) => {
  const [hoveredTick, setHoveredTick] = useState<TickQuotePoint | null>(null);
  const series = snapshot.tickSeries;
  const dec = Math.min(6, Math.max(2, snapshot.decimals));

  if (series.length === 0) {
    return (
      <div className="py-6 border-y border-slate-300/70 dark:border-slate-700/60 text-center text-xs font-mono text-slate-400">
        No L1 Bid/Ask tick sequence recorded for {snapshot.symbol}.
      </div>
    );
  }

  const activeTick = hoveredTick ?? series[series.length - 1];
  const isFallback = series.every((pt) => pt.isSyntheticFallback);

  const width = 680;
  const height = 240;
  const padL = 16;
  const padR = 72;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minPx = Math.min(...series.map((t) => t.bid));
  const maxPx = Math.max(...series.map((t) => t.ask));
  const pxSpan = maxPx - minPx || 1;

  const xForIdx = (i: number) =>
    series.length > 1 ? padL + (i / (series.length - 1)) * plotW : padL + plotW / 2;
  const yForPx = (px: number) => padT + plotH - ((px - minPx) / pxSpan) * plotH;

  const buildStepLine = (getter: (pt: TickQuotePoint) => number) => {
    if (series.length === 0) return '';
    let d = `M ${xForIdx(0)} ${yForPx(getter(series[0]))}`;
    for (let i = 1; i < series.length; i++) {
      const x = xForIdx(i);
      const prevY = yForPx(getter(series[i - 1]));
      const curY = yForPx(getter(series[i]));
      d += ` L ${x} ${prevY} L ${x} ${curY}`;
    }
    return d;
  };

  const askPath = buildStepLine((t) => t.ask);
  const midPath = buildStepLine((t) => t.mid);
  const bidPath = buildStepLine((t) => t.bid);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono border-y border-slate-300/70 dark:border-slate-700/60 py-2 tabular-nums">
        <div className="flex items-center flex-wrap gap-2 text-slate-300">
          <span className={isFallback ? 'text-blue-300 font-semibold' : 'text-emerald-400 font-semibold'}>
            {isFallback ? 'BOOK_INTERPOLATED_FALLBACK' : 'LIVE_TICK_STREAM'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Seq #{activeTick.seq}</span>
          <span aria-hidden="true">·</span>
          <span>{activeTick.tsLabel}</span>
          <span aria-hidden="true">·</span>
          <span>
            Bid <strong className="text-emerald-400">${activeTick.bid.toFixed(dec)}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Mid <strong className="text-blue-300">${activeTick.mid.toFixed(dec)}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Ask <strong className="text-rose-400">${activeTick.ask.toFixed(dec)}</strong>
          </span>
        </div>
        <div className="text-slate-400">
          Spread <strong className="text-slate-100">{activeTick.spreadBps} bps</strong> · {activeTick.venue}
        </div>
      </div>

      <div className="pt-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[230px] select-none overflow-visible">
          {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
            const y = padT + pct * plotH;
            const px = maxPx - pct * pxSpan;
            return (
              <g key={pct}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="rgba(51, 65, 85, 0.35)"
                  strokeDasharray="3 3"
                />
                <text
                  x={width - padR + 8}
                  y={y + 3}
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  ${px.toFixed(dec)}
                </text>
              </g>
            );
          })}

          {askPath && <path d={askPath} fill="none" stroke="#f43f5e" strokeWidth="1.75" />}
          {midPath && (
            <path
              d={midPath}
              fill="none"
              stroke="#3b82f6"
              strokeWidth="1.35"
              strokeDasharray="4 2"
            />
          )}
          {bidPath && <path d={bidPath} fill="none" stroke="#10b981" strokeWidth="1.75" />}

          {series.map((pt, i) => {
            const x = xForIdx(i);
            return (
              <g
                key={`${pt.seq}-${i}`}
                onMouseEnter={() => setHoveredTick(pt)}
                onMouseLeave={() => setHoveredTick(null)}
                className="cursor-crosshair"
              >
                <circle cx={x} cy={yForPx(pt.ask)} r={2.8} fill="#f43f5e" />
                <circle cx={x} cy={yForPx(pt.bid)} r={2.8} fill="#10b981" />
              </g>
            );
          })}

          {/* Timestamp labels (start / mid / end) */}
          {[0, Math.floor((series.length - 1) / 2), series.length - 1]
            .filter((idx, pos, arr) => arr.indexOf(idx) === pos)
            .map((idx) => (
              <text
                key={`ts-${idx}`}
                x={xForIdx(idx)}
                y={height - 6}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {series[idx].tsLabel}
              </text>
            ))}
        </svg>

        <div className="flex items-center gap-4 text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-300/70 dark:border-slate-700/60">
          <span className="text-rose-400">Ask Quote (Offer)</span>
          <span className="text-blue-300">Mid Reference</span>
          <span className="text-emerald-400">Bid Quote</span>
          <span className="ml-auto text-slate-500">N={series.length} stepped ticks</span>
        </div>
      </div>
    </div>
  );
};

interface MicrostructureSuiteProps {
  asset: MarketAsset;
  candles: readonly Candle[];
  orderBook: { bids: readonly OrderBookEntry[]; asks: readonly OrderBookEntry[] };
  recentTrades: readonly TradeTick[];
  recentTicks?: readonly NormalizedTickRecord[];
  timeframe: string;
  onQuickOrderSide?: (side: 'BUY' | 'SELL') => void;
}

export const MicrostructureSuite: React.FC<MicrostructureSuiteProps> = ({
  asset,
  candles,
  orderBook,
  recentTrades,
  recentTicks = [],
  timeframe,
  onQuickOrderSide,
}) => {
  const [view, setView] = useState<MicrostructureViewMode>('FOOTPRINT');

  const snapshot = useMemo(
    () =>
      buildMicrostructureSuiteSnapshot({
        asset,
        candles,
        orderBook,
        recentTrades,
        recentTicks,
      }),
    [asset, candles, orderBook, recentTrades, recentTicks]
  );

  const tabs: Array<{ id: MicrostructureViewMode; label: string; icon: React.ReactNode }> = [
    {
      id: 'FOOTPRINT',
      label: 'Footprint & Vol Profile',
      icon: <BarChart2 className="w-3.5 h-3.5" />,
    },
    {
      id: 'DEPTH_WALK',
      label: 'Depth Curve & Book Walk',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'DOM_LADDER',
      label: 'Vertical DOM Ladder',
      icon: <Activity className="w-3.5 h-3.5" />,
    },
    {
      id: 'TICK_SPREAD',
      label: 'Bid / Ask / Mid Ticks',
      icon: <TrendingUp className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <MasterChartRegistry
      title={`L2 Microstructure, Footprint & Order Book Anatomy (${asset.symbol})`}
      source={`${snapshot.bookProvenance} · ${snapshot.footprintProvenance}`}
      timeframe={timeframe}
      version="Microstructure-v1.0"
      freshness={asset.feedSource === 'LIVE_PUBLIC_API' ? 'LIVE PUBLIC L2' : 'SYNTHETIC / OHLCV APPROX'}
      asOfIso={asset.lastExternalSyncIso ?? 'Session Runtime'}
      rightSlot={
        <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id)}
              className={`px-2.5 py-1 text-xs rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                view === tab.id
                  ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                  : 'text-slate-400 hover:text-slate-200 font-medium border border-transparent'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      }
    >
      {view === 'FOOTPRINT' && <FootprintOrderFlowChart snapshot={snapshot} />}
      {view === 'DEPTH_WALK' && (
        <CumulativeDepthAndBookWalkChart snapshot={snapshot} orderBook={orderBook} />
      )}
      {view === 'DOM_LADDER' && (
        <VerticalDomLadder snapshot={snapshot} onQuickOrderSide={onQuickOrderSide} />
      )}
      {view === 'TICK_SPREAD' && <TickBidAskMidChart snapshot={snapshot} />}
    </MasterChartRegistry>
  );
};
