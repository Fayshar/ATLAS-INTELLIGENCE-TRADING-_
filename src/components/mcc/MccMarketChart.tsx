import React, { useEffect, useRef, useState } from 'react';
import type { Candle } from '../../types/atlas';
import type { ChartOverlayAnnotation, OverlayValidityStatus } from '../../domain/mccTelemetry';
import { MasterChartRegistry } from '../charts/MasterChartRegistry';

interface MccChartPositionSummary {
  symbol: string;
  quantity: number;
  avgEntryPrice: number;
  markPrice: number;
  unrealizedPnlUsd: number;
}

interface MccMarketChartProps {
  symbol: string;
  timeframe: string;
  feedSource: string;
  freshness: string;
  asOfIso: string;
  candles: Candle[];
  overlays: ChartOverlayAnnotation[];
  lastPrice: number;
  decimals: number;
  openPositions?: MccChartPositionSummary[];
}

const VALIDITY_STYLES: Record<OverlayValidityStatus, string> = {
  CONFIRMED_OBSERVATION: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300',
  PROVISIONAL_CALCULATION: 'border-blue-700/60 bg-blue-950/40 text-blue-300',
  HYPOTHESIS: 'border-blue-700/60 bg-blue-950/40 text-blue-300',
};

const VALIDITY_LABEL: Record<OverlayValidityStatus, string> = {
  CONFIRMED_OBSERVATION: 'CONFIRMED',
  PROVISIONAL_CALCULATION: 'PROVISIONAL',
  HYPOTHESIS: 'HYPOTHESIS',
};

export const MccMarketChart: React.FC<MccMarketChartProps> = ({
  symbol,
  timeframe,
  feedSource,
  freshness,
  asOfIso,
  candles,
  overlays,
  lastPrice,
  decimals,
  openPositions = [],
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(640);
  const [visibleOverlayIds, setVisibleOverlayIds] = useState<Record<string, boolean>>({
    'OVL-REGIME-BAND': true,
    'OVL-STRUCTURAL-SWINGS': true,
    'OVL-LIQUIDITY-POC': true,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 120) setChartWidth(w);
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);

  const toggleOverlay = (id: string) => {
    setVisibleOverlayIds((prev) => ({
      ...prev,
      [id]: prev[id] === undefined ? false : !prev[id],
    }));
  };

  const chartHeight = 250;
  const padLeft = 10;
  const padRight = 72;
  const padTop = 16;
  const padBottom = 24;
  const plotW = Math.max(120, chartWidth - padLeft - padRight);
  const plotH = chartHeight - padTop - padBottom;

  const visibleCandles = candles.slice(-48);
  const activeOverlays = overlays.filter((o) => visibleOverlayIds[o.overlayId] !== false);

  const prices: number[] = [];
  for (const c of visibleCandles) {
    prices.push(c.high, c.low);
  }
  for (const ov of activeOverlays) {
    if (Number.isFinite(ov.priceLow) && ov.priceLow > 0) prices.push(ov.priceLow);
    if (Number.isFinite(ov.priceHigh) && ov.priceHigh > 0) prices.push(ov.priceHigh);
  }
  if (Number.isFinite(lastPrice) && lastPrice > 0) prices.push(lastPrice);

  const rawMin = prices.length > 0 ? Math.min(...prices) : 0;
  const rawMax = prices.length > 0 ? Math.max(...prices) : 1;
  const span = Math.max(1e-6, rawMax - rawMin);
  const minP = rawMin - span * 0.06;
  const maxP = rawMax + span * 0.06;
  const yOf = (price: number) =>
    padTop + ((maxP - price) / Math.max(1e-9, maxP - minP)) * plotH;

  const stepX = visibleCandles.length > 0 ? plotW / visibleCandles.length : plotW;
  const candleW = Math.max(3, Math.min(12, stepX * 0.62));

  return (
    <MasterChartRegistry
      title={`${symbol} Price Action & Epistemic Overlay Canvas`}
      source={feedSource}
      timeframe={timeframe}
      version="MCC-CHART-v1.0"
      freshness={freshness}
      asOfIso={asOfIso}
      rightSlot={
        <span className="text-xs font-mono text-slate-200 tabular-nums font-semibold">
          Last: ${lastPrice.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
        </span>
      }
    >
      {/* Overlay Toggles & Epistemic Validity Badges (non-overlapping flow layout) */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {overlays.map((ov) => {
          const enabled = visibleOverlayIds[ov.overlayId] !== false;
          return (
            <button
              key={ov.overlayId}
              type="button"
              onClick={() => toggleOverlay(ov.overlayId)}
              title={ov.explanation}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                enabled
                  ? VALIDITY_STYLES[ov.validityStatus]
                  : 'atlas-glass-subnode text-slate-500'
              }`}
            >
              <span className="font-bold">[{VALIDITY_LABEL[ov.validityStatus]}]</span>
              <span>{ov.label}</span>
            </button>
          );
        })}
      </div>

      {/* Responsive Non-Overlapping SVG Chart Canvas */}
      <div ref={containerRef} className="w-full h-[250px] border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg overflow-hidden">
        <svg
          width="100%"
          height={chartHeight}
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          role="img"
          aria-label={`${symbol} ${timeframe} candlestick chart`}
        >
          {/* Horizontal grid lines */}
          {[0.15, 0.4, 0.65, 0.9].map((ratio) => {
            const p = maxP - ratio * (maxP - minP);
            const y = yOf(p);
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  stroke="rgba(56, 189, 248, 0.08)"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={chartWidth - padRight + 6}
                  y={y + 3}
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="ui-monospace, monospace"
                >
                  {p.toFixed(Math.min(4, decimals))}
                </text>
              </g>
            );
          })}

          {/* Overlay Bands & Levels */}
          {activeOverlays.map((ov) => {
            const yHigh = yOf(ov.priceHigh);
            const yLow = yOf(ov.priceLow);
            const topY = Math.min(yHigh, yLow);
            const boxH = Math.max(2, Math.abs(yLow - yHigh));
            const color =
              ov.validityStatus === 'CONFIRMED_OBSERVATION'
                ? '#10b981'
                : ov.validityStatus === 'PROVISIONAL_CALCULATION'
                ? '#f59e0b'
                : '#2563eb';

            if (ov.category === 'REGIME_BAND' || ov.category === 'HYPOTHESIS_ZONE') {
              return (
                <rect
                  key={ov.overlayId}
                  x={padLeft}
                  y={topY}
                  width={plotW}
                  height={boxH}
                  fill={color}
                  fillOpacity={ov.validityStatus === 'HYPOTHESIS' ? 0.08 : 0.05}
                  stroke={color}
                  strokeOpacity={0.35}
                  strokeDasharray={ov.causalConfirmed ? undefined : '4 4'}
                />
              );
            }
            const midY = (yHigh + yLow) / 2;
            const midPrice = (ov.priceHigh + ov.priceLow) / 2;
            const lineColor =
              ov.category === 'ORDER_FILL'
                ? '#38bdf8'
                : ov.category === 'STOP_TARGET'
                ? ov.label.toLowerCase().includes('stop')
                  ? '#f43f5e'
                  : '#10b981'
                : color;
            return (
              <g key={ov.overlayId}>
                <line
                  x1={padLeft}
                  y1={midY}
                  x2={chartWidth - padRight}
                  y2={midY}
                  stroke={lineColor}
                  strokeWidth={ov.category === 'ORDER_FILL' || ov.category === 'STOP_TARGET' ? 1.5 : 1.25}
                  strokeDasharray={ov.causalConfirmed ? undefined : '5 3'}
                />
                {(ov.category === 'ORDER_FILL' || ov.category === 'STOP_TARGET') && (
                  <text
                    x={chartWidth - padRight + 6}
                    y={midY + 3}
                    fill={lineColor}
                    fontSize="10"
                    fontWeight="bold"
                    fontFamily="ui-monospace, monospace"
                  >
                    {midPrice.toFixed(Math.min(4, decimals))}
                  </text>
                )}
              </g>
            );
          })}

          {/* Candlesticks */}
          {visibleCandles.map((c, idx) => {
            const xCenter = padLeft + idx * stepX + stepX / 2;
            const yOpen = yOf(c.open);
            const yClose = yOf(c.close);
            const yHigh = yOf(c.high);
            const yLow = yOf(c.low);
            const bullish = c.close >= c.open;
            const fill = bullish ? '#10b981' : '#f43f5e';
            const bodyY = Math.min(yOpen, yClose);
            const bodyH = Math.max(2, Math.abs(yClose - yOpen));
            return (
              <g key={`${c.time}-${idx}`}>
                <line x1={xCenter} y1={yHigh} x2={xCenter} y2={yLow} stroke={fill} strokeWidth={1.2} />
                <rect
                  x={xCenter - candleW / 2}
                  y={bodyY}
                  width={candleW}
                  height={bodyH}
                  fill={fill}
                  rx={1}
                />
              </g>
            );
          })}

          {/* Last price reference line */}
          {Number.isFinite(lastPrice) && lastPrice > 0 && (
            <line
              x1={padLeft}
              y1={yOf(lastPrice)}
              x2={chartWidth - padRight}
              y2={yOf(lastPrice)}
              stroke="#38bdf8"
              strokeWidth={1}
              strokeDasharray="2 2"
            />
          )}
        </svg>
      </div>

      {/* Synchronized Open Paper Position Strip for Selected Symbol */}
      <div className="mt-2.5 px-3 py-2 border-y border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] font-mono tabular-nums flex flex-wrap items-center justify-between gap-2">
        {(() => {
          const matching = openPositions.filter((p) => p.symbol === symbol && Math.abs(p.quantity) > 0);
          if (matching.length === 0) {
            return (
              <span className="text-slate-500">
                Chart Terminal Sync ({symbol}): Flat — zero open paper lots on active instrument.
              </span>
            );
          }
          return matching.map((p) => {
            const side = p.quantity >= 0 ? 'LONG' : 'SHORT';
            return (
              <div key={p.symbol} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
                <span className="font-semibold text-blue-300">{p.symbol}</span>
                <span className={side === 'LONG' ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                  {side} {Math.abs(p.quantity)}
                </span>
                <span>Entry {p.avgEntryPrice.toFixed(Math.min(4, decimals))}</span>
                <span>Mark {p.markPrice.toFixed(Math.min(4, decimals))}</span>
                <span className={p.unrealizedPnlUsd >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                  Float {p.unrealizedPnlUsd >= 0 ? '+' : '-'}${Math.abs(p.unrealizedPnlUsd).toFixed(2)}
                </span>
              </div>
            );
          });
        })()}
      </div>
    </MasterChartRegistry>
  );
};
