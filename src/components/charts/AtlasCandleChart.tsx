import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle } from '../../types/atlas';
import type { ChartOverlayAnnotation } from '../../domain/mccTelemetry';
import {
  analyzeCandlesForChart,
  type AnalyzedCandleBar,
  type CandlePurposeColorMode,
  type CandleStructuralRole,
  type CandleStyleMode,
} from '../../domain/candleVisualAnalysis';
import { CandleAnatomyGuideDiagram } from './AtlasSystemDiagrams';

export interface AtlasCandleChartProps {
  symbol: string;
  timeframe: string;
  candles: Candle[];
  decimals?: number;
  lastPrice?: number;
  variant?: 'compact' | 'standard' | 'full';
  height?: number;
  maxBars?: number;
  externalOverlays?: ChartOverlayAnnotation[];
  defaultStyle?: CandleStyleMode;
  defaultColorMode?: CandlePurposeColorMode;
  onHoverBar?: (bar: AnalyzedCandleBar | null) => void;
}

const STYLE_OPTIONS: Array<{ id: CandleStyleMode; label: string }> = [
  { id: 'STANDARD', label: 'Standard' },
  { id: 'HOLLOW', label: 'Hollow' },
  { id: 'HEIKIN_ASHI', label: 'Heikin-Ashi' },
];

const COLOR_MODE_OPTIONS: Array<{ id: CandlePurposeColorMode; label: string }> = [
  { id: 'DIRECTION', label: 'Direction' },
  { id: 'CONVICTION', label: 'Conviction' },
  { id: 'FLOW_REJECTION', label: 'Flow' },
];

const ROLE_LABELS: Record<CandleStructuralRole, string> = {
  DISPLACEMENT_BULL: 'Bullish Displacement',
  DISPLACEMENT_BEAR: 'Bearish Displacement',
  LIQUIDITY_SWEEP_SSL: 'SSL Sweep & Reclaim',
  LIQUIDITY_SWEEP_BSL: 'BSL Sweep & Reject',
  REJECTION_PIN_BULL: 'Lower Rejection Pin',
  REJECTION_PIN_BEAR: 'Upper Rejection Pin',
  EXHAUSTION_DOJI: 'Exhaustion Doji',
  STANDARD: 'Balanced Auction',
};

function roleTextClass(role: CandleStructuralRole): string {
  switch (role) {
    case 'DISPLACEMENT_BULL':
    case 'REJECTION_PIN_BULL':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'DISPLACEMENT_BEAR':
    case 'REJECTION_PIN_BEAR':
      return 'text-rose-600 dark:text-rose-400';
    case 'LIQUIDITY_SWEEP_SSL':
    case 'LIQUIDITY_SWEEP_BSL':
      return 'text-amber-600 dark:text-amber-300';
    case 'EXHAUSTION_DOJI':
      return 'text-blue-600 dark:text-blue-300';
    default:
      return 'text-slate-600 dark:text-slate-300';
  }
}

export const AtlasCandleChart: React.FC<AtlasCandleChartProps> = ({
  symbol,
  timeframe,
  candles,
  decimals = 2,
  lastPrice,
  variant = 'full',
  height,
  maxBars,
  externalOverlays = [],
  defaultStyle = 'STANDARD',
  defaultColorMode = 'DIRECTION',
  onHoverBar,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(variant === 'compact' ? 360 : 680);
  const [styleMode, setStyleMode] = useState<CandleStyleMode>(defaultStyle);
  const [colorMode, setColorMode] = useState<CandlePurposeColorMode>(defaultColorMode);
  const [showVolume, setShowVolume] = useState<boolean>(true);
  const [showVwap, setShowVwap] = useState<boolean>(variant !== 'compact');
  const [showEma, setShowEma] = useState<boolean>(variant === 'full');
  const [showFvg, setShowFvg] = useState<boolean>(variant === 'full');
  const [showSweeps, setShowSweeps] = useState<boolean>(variant !== 'compact');
  const [showGuide, setShowGuide] = useState<boolean>(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pointerY, setPointerY] = useState<number | null>(null);

  const effectiveDecimals = Math.min(5, Math.max(0, decimals));
  const chartHeight = height ?? (variant === 'compact' ? 196 : variant === 'standard' ? 268 : 316);
  const barLimit = maxBars ?? (variant === 'compact' ? 34 : variant === 'standard' ? 48 : 64);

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
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setHoveredIdx(null);
    setPointerY(null);
  }, [symbol, timeframe]);

  const analysis = useMemo(
    () =>
      analyzeCandlesForChart(candles, {
        symbol,
        timeframe,
        style: styleMode,
      }),
    [candles, symbol, timeframe, styleMode]
  );

  const startOffset = Math.max(0, analysis.bars.length - barLimit);
  const visibleBars = useMemo(() => analysis.bars.slice(startOffset), [analysis.bars, startOffset]);

  const activeBar =
    hoveredIdx !== null && visibleBars[hoveredIdx]
      ? visibleBars[hoveredIdx]
      : visibleBars[visibleBars.length - 1] ?? null;

  const padLeft = 10;
  const padRight = variant === 'compact' ? 58 : 74;
  const padTop = 14;
  const volBandH = showVolume ? (variant === 'compact' ? 28 : 42) : 0;
  const padBottom = 22;
  const plotW = Math.max(100, chartWidth - padLeft - padRight);
  const pricePlotH = Math.max(80, chartHeight - padTop - padBottom - volBandH);
  const volBottomY = chartHeight - padBottom;

  const bounds = useMemo(() => {
    let minP = Infinity;
    let maxP = -Infinity;
    let maxVol = 1;
    for (const b of visibleBars) {
      if (b.displayLow < minP) minP = b.displayLow;
      if (b.displayHigh > maxP) maxP = b.displayHigh;
      if (showEma) {
        if (b.ema9 !== null && b.ema9 < minP) minP = b.ema9;
        if (b.ema9 !== null && b.ema9 > maxP) maxP = b.ema9;
        if (b.ema21 !== null && b.ema21 < minP) minP = b.ema21;
        if (b.ema21 !== null && b.ema21 > maxP) maxP = b.ema21;
      }
      if (showVwap && b.vwap !== null) {
        if (b.vwap < minP) minP = b.vwap;
        if (b.vwap > maxP) maxP = b.vwap;
      }
      if (b.volume > maxVol) maxVol = b.volume;
    }
    for (const ov of externalOverlays) {
      if (Number.isFinite(ov.priceLow) && ov.priceLow > 0 && ov.priceLow < minP) minP = ov.priceLow;
      if (Number.isFinite(ov.priceHigh) && ov.priceHigh > 0 && ov.priceHigh > maxP) maxP = ov.priceHigh;
    }
    if (typeof lastPrice === 'number' && Number.isFinite(lastPrice) && lastPrice > 0) {
      if (lastPrice < minP) minP = lastPrice;
      if (lastPrice > maxP) maxP = lastPrice;
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
      const ref = typeof lastPrice === 'number' && lastPrice > 0 ? lastPrice : 1;
      return { minP: ref * 0.99, maxP: ref * 1.01, maxVol: 1 };
    }
    const span = Math.max(1e-6, maxP - minP);
    return {
      minP: minP - span * 0.06,
      maxP: maxP + span * 0.06,
      maxVol,
    };
  }, [visibleBars, showEma, showVwap, externalOverlays, lastPrice]);

  const yOf = (price: number) =>
    padTop + ((bounds.maxP - price) / Math.max(1e-9, bounds.maxP - bounds.minP)) * pricePlotH;
  const priceOfY = (y: number) =>
    bounds.maxP - ((y - padTop) / Math.max(1, pricePlotH)) * (bounds.maxP - bounds.minP);

  const stepX = visibleBars.length > 0 ? plotW / visibleBars.length : plotW;
  const candleW = Math.max(2.5, Math.min(variant === 'compact' ? 8 : 13, stepX * 0.64));
  const xCenterOf = (idx: number) => padLeft + idx * stepX + stepX / 2;

  const ema9Path = useMemo(() => {
    if (!showEma) return '';
    return visibleBars
      .map((b, i) => (b.ema9 !== null ? `${xCenterOf(i).toFixed(1)},${yOf(b.ema9).toFixed(1)}` : null))
      .filter(Boolean)
      .join(' ');
  }, [showEma, visibleBars, stepX, bounds]);

  const ema21Path = useMemo(() => {
    if (!showEma) return '';
    return visibleBars
      .map((b, i) => (b.ema21 !== null ? `${xCenterOf(i).toFixed(1)},${yOf(b.ema21).toFixed(1)}` : null))
      .filter(Boolean)
      .join(' ');
  }, [showEma, visibleBars, stepX, bounds]);

  const vwapPath = useMemo(() => {
    if (!showVwap) return '';
    return visibleBars
      .map((b, i) => (b.vwap !== null ? `${xCenterOf(i).toFixed(1)},${yOf(b.vwap).toFixed(1)}` : null))
      .filter(Boolean)
      .join(' ');
  }, [showVwap, visibleBars, stepX, bounds]);

  const visibleFvgs = useMemo(() => {
    if (!showFvg) return [];
    return analysis.activeFvgs.filter(
      (fvg) => fvg.upper >= bounds.minP && fvg.lower <= bounds.maxP
    );
  }, [showFvg, analysis.activeFvgs, bounds]);

  const livePriceRef =
    typeof lastPrice === 'number' && Number.isFinite(lastPrice) && lastPrice > 0
      ? lastPrice
      : visibleBars[visibleBars.length - 1]?.close ?? null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (visibleBars.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const relX = x - padLeft;
    if (relX < 0 || relX > plotW) {
      setHoveredIdx(null);
      setPointerY(null);
      onHoverBar?.(null);
      return;
    }
    const idx = Math.max(0, Math.min(visibleBars.length - 1, Math.floor(relX / stepX)));
    setHoveredIdx(idx);
    setPointerY(y >= padTop && y <= padTop + pricePlotH ? y : null);
    onHoverBar?.(visibleBars[idx] ?? null);
  };

  const handleMouseLeave = () => {
    setHoveredIdx(null);
    setPointerY(null);
    onHoverBar?.(null);
  };

  const resolveCandlePaint = (b: AnalyzedCandleBar) => {
    const bull = b.displayClose >= b.displayOpen;
    if (colorMode === 'FLOW_REJECTION') {
      if (b.role === 'LIQUIDITY_SWEEP_SSL') {
        return { stroke: '#38bdf8', fill: '#38bdf8', opacity: 1, highlight: true };
      }
      if (b.role === 'LIQUIDITY_SWEEP_BSL') {
        return { stroke: '#f59e0b', fill: '#f59e0b', opacity: 1, highlight: true };
      }
      if (b.role === 'REJECTION_PIN_BULL' || b.role === 'REJECTION_PIN_BEAR') {
        const c = b.role === 'REJECTION_PIN_BULL' ? '#10b981' : '#f43f5e';
        return { stroke: c, fill: c, opacity: 0.92, highlight: false };
      }
      return {
        stroke: bull ? '#64748b' : '#475569',
        fill: bull ? '#64748b' : '#475569',
        opacity: 0.42,
        highlight: false,
      };
    }

    const baseColor =
      styleMode === 'HOLLOW'
        ? b.closeAbovePriorClose
          ? '#10b981'
          : '#f43f5e'
        : bull
        ? '#10b981'
        : '#f43f5e';

    if (colorMode === 'CONVICTION') {
      const isDisp = b.role === 'DISPLACEMENT_BULL' || b.role === 'DISPLACEMENT_BEAR';
      return {
        stroke: baseColor,
        fill: baseColor,
        opacity: isDisp ? 1 : b.convictionOpacity * 0.72,
        highlight: isDisp,
      };
    }

    return { stroke: baseColor, fill: baseColor, opacity: 1, highlight: false };
  };

  const hoveredBar = hoveredIdx !== null ? visibleBars[hoveredIdx] ?? null : null;
  const xTickIndices =
    visibleBars.length >= 3
      ? [0, Math.floor(visibleBars.length * 0.33), Math.floor(visibleBars.length * 0.66), visibleBars.length - 1]
      : visibleBars.map((_, i) => i);

  return (
    <div className="space-y-2.5">
      {/* Purpose-Aware Controls Toolbar (standard & full variants) */}
      {variant !== 'compact' && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-2">
            {/* Candle Rendering Style */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg atlas-segmented-group">
              {STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStyleMode(opt.id)}
                  className={`px-2 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    styleMode === opt.id
                      ? 'bg-blue-500/20 text-blue-700 dark:text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Color Purpose Mode */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg atlas-segmented-group">
              {COLOR_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setColorMode(opt.id)}
                  title={
                    opt.id === 'CONVICTION'
                      ? 'Emphasize displacement impulses and fade quiet chop'
                      : opt.id === 'FLOW_REJECTION'
                      ? 'Highlight SSL/BSL liquidity sweeps and rejection wicks'
                      : 'Color bars by directional open/close bias'
                  }
                  className={`px-2 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    colorMode === opt.id
                      ? 'bg-blue-500/20 text-blue-700 dark:text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Analytical Layer Toggles */}
          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: 'vwap', label: 'VWAP', active: showVwap, toggle: () => setShowVwap((v) => !v) },
              { id: 'ema', label: 'EMA 9/21', active: showEma, toggle: () => setShowEma((v) => !v) },
              { id: 'fvg', label: 'FVG', active: showFvg, toggle: () => setShowFvg((v) => !v) },
              { id: 'sweeps', label: 'Sweeps', active: showSweeps, toggle: () => setShowSweeps((v) => !v) },
              { id: 'vol', label: 'Vol', active: showVolume, toggle: () => setShowVolume((v) => !v) },
            ].map((layer) => (
              <button
                key={layer.id}
                type="button"
                onClick={layer.toggle}
                className={`px-2 py-1 rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                  layer.active
                    ? 'border-blue-500/40 bg-blue-500/12 text-blue-700 dark:text-blue-200 font-semibold'
                    : 'border-slate-300/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {layer.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              title="Toggle illustrated candlestick anatomy, FVG, and liquidity sweep guide"
              className={`px-2 py-1 rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                showGuide
                  ? 'border-blue-500/40 bg-blue-500/12 text-blue-700 dark:text-blue-200 font-semibold'
                  : 'border-slate-300/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Guide
            </button>
          </div>
        </div>
      )}

      {/* Compact Live OHLC Readout (standard/compact) */}
      {variant !== 'full' && activeBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 px-0.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="text-slate-700 dark:text-slate-300 font-semibold">{activeBar.time}</span>
            <span>O {activeBar.open.toFixed(effectiveDecimals)}</span>
            <span>H {activeBar.high.toFixed(effectiveDecimals)}</span>
            <span>L {activeBar.low.toFixed(effectiveDecimals)}</span>
            <span className={activeBar.isBullishBody ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
              C {activeBar.close.toFixed(effectiveDecimals)}
            </span>
          </div>
          <span className={`font-semibold ${roleTextClass(activeBar.role)}`}>
            {ROLE_LABELS[activeBar.role]}
          </span>
        </div>
      )}

      {/* Responsive SVG Candlestick Canvas */}
      <div
        ref={containerRef}
        className="w-full rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] overflow-hidden"
        style={{ height: chartHeight }}
      >
        {visibleBars.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs font-mono text-slate-500 dark:text-slate-400">
            Awaiting closed OHLCV bars for {symbol} ({timeframe})
          </div>
        ) : (
          <svg
            width="100%"
            height={chartHeight}
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            className="cursor-crosshair select-none block"
            role="img"
            aria-label={`${symbol} ${timeframe} ${styleMode.toLowerCase()} candlestick chart`}
          >
            {/* Horizontal Price Grid */}
            {[0.15, 0.4, 0.65, 0.9].map((ratio) => {
              const p = bounds.maxP - ratio * (bounds.maxP - bounds.minP);
              const y = yOf(p);
              return (
                <g key={ratio}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartWidth - padRight}
                    y2={y}
                    stroke="rgba(100, 116, 139, 0.16)"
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
                    {p.toFixed(Math.min(4, effectiveDecimals))}
                  </text>
                </g>
              );
            })}

            {/* External Epistemic Overlay Bands & Lines (MccMarketChart compatibility) */}
            {externalOverlays.map((ov) => {
              const yHigh = yOf(ov.priceHigh);
              const yLow = yOf(ov.priceLow);
              const topY = Math.min(yHigh, yLow);
              const boxH = Math.max(2, Math.abs(yLow - yHigh));
              const ovColor =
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
                    fill={ovColor}
                    fillOpacity={ov.validityStatus === 'HYPOTHESIS' ? 0.08 : 0.05}
                    stroke={ovColor}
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
                  : ovColor;
              return (
                <g key={ov.overlayId}>
                  <line
                    x1={padLeft}
                    y1={midY}
                    x2={chartWidth - padRight}
                    y2={midY}
                    stroke={lineColor}
                    strokeWidth={ov.category === 'ORDER_FILL' || ov.category === 'STOP_TARGET' ? 1.5 : 1.15}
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
                      {midPrice.toFixed(Math.min(4, effectiveDecimals))}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Active Fair Value Gap (FVG) Imbalance Zones */}
            {visibleFvgs.map((fvg) => {
              const localStartIdx = Math.max(0, fvg.formedAtBarIndex - startOffset);
              const x1 = padLeft + localStartIdx * stepX;
              const width = Math.max(12, chartWidth - padRight - x1);
              const yTop = yOf(Math.min(bounds.maxP, fvg.upper));
              const yBot = yOf(Math.max(bounds.minP, fvg.lower));
              const boxH = Math.max(3, yBot - yTop);
              const yCe = yOf(fvg.midpointCe);
              const isBull = fvg.direction === 'BULLISH_FVG';
              const color = isBull ? '#10b981' : '#f43f5e';
              return (
                <g key={fvg.fvgId}>
                  <rect
                    x={x1}
                    y={yTop}
                    width={width}
                    height={boxH}
                    fill={color}
                    fillOpacity={0.09}
                    stroke={color}
                    strokeOpacity={0.38}
                    strokeWidth={0.8}
                    strokeDasharray="3 2"
                  />
                  <line
                    x1={x1}
                    y1={yCe}
                    x2={chartWidth - padRight}
                    y2={yCe}
                    stroke={color}
                    strokeOpacity={0.45}
                    strokeWidth={0.75}
                    strokeDasharray="2 3"
                  />
                </g>
              );
            })}

            {/* Separator line above Volume Histogram */}
            {showVolume && (
              <line
                x1={padLeft}
                y1={padTop + pricePlotH + 4}
                x2={chartWidth - padRight}
                y2={padTop + pricePlotH + 4}
                stroke="rgba(100, 116, 139, 0.16)"
                strokeWidth={1}
              />
            )}

            {/* Volume Histogram */}
            {showVolume &&
              visibleBars.map((b, i) => {
                const x = xCenterOf(i);
                const volH = Math.max(1.5, (b.volume / bounds.maxVol) * (volBandH - 8));
                const isBull = b.displayClose >= b.displayOpen;
                return (
                  <rect
                    key={`vol-${b.index}`}
                    x={x - candleW / 2}
                    y={volBottomY - volH}
                    width={candleW}
                    height={volH}
                    fill={isBull ? '#10b981' : '#f43f5e'}
                    fillOpacity={hoveredIdx === i ? 0.55 : 0.24}
                    rx={0.5}
                  />
                );
              })}

            {/* VWAP Line */}
            {showVwap && vwapPath && (
              <polyline
                fill="none"
                stroke="#f59e0b"
                strokeWidth={1.3}
                strokeDasharray="4 3"
                points={vwapPath}
              />
            )}

            {/* EMA 9 & EMA 21 Lines */}
            {showEma && ema21Path && (
              <polyline fill="none" stroke="#a78bfa" strokeWidth={1.2} points={ema21Path} />
            )}
            {showEma && ema9Path && (
              <polyline fill="none" stroke="#38bdf8" strokeWidth={1.25} points={ema9Path} />
            )}

            {/* Candlesticks (Standard / Hollow / Heikin-Ashi) */}
            {visibleBars.map((b, i) => {
              const x = xCenterOf(i);
              const yHigh = yOf(b.displayHigh);
              const yLow = yOf(b.displayLow);
              const yOpen = yOf(b.displayOpen);
              const yClose = yOf(b.displayClose);
              const bodyY = Math.min(yOpen, yClose);
              const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
              const paint = resolveCandlePaint(b);
              const isHollowBody =
                styleMode === 'HOLLOW' && b.displayClose >= b.displayOpen;
              const isHovered = hoveredIdx === i;

              return (
                <g key={`c-${b.index}`} opacity={isHovered ? 1 : paint.opacity}>
                  <line
                    x1={x}
                    y1={yHigh}
                    x2={x}
                    y2={yLow}
                    stroke={paint.stroke}
                    strokeWidth={paint.highlight || isHovered ? 1.5 : 1.15}
                  />
                  <rect
                    x={x - candleW / 2}
                    y={bodyY}
                    width={candleW}
                    height={bodyH}
                    fill={isHollowBody ? 'transparent' : paint.fill}
                    stroke={paint.highlight ? '#f8fafc' : paint.stroke}
                    strokeWidth={isHollowBody ? 1.25 : paint.highlight ? 0.9 : 0}
                    strokeOpacity={paint.highlight ? 0.65 : 1}
                    rx={0.8}
                  />

                  {/* Liquidity Sweep Marker Triangle */}
                  {showSweeps && b.role === 'LIQUIDITY_SWEEP_SSL' && (
                    <polygon
                      points={`${x},${Math.min(padTop + pricePlotH - 2, yLow + 5)} ${x - 3.5},${Math.min(padTop + pricePlotH + 2, yLow + 11)} ${x + 3.5},${Math.min(padTop + pricePlotH + 2, yLow + 11)}`}
                      fill="#38bdf8"
                    />
                  )}
                  {showSweeps && b.role === 'LIQUIDITY_SWEEP_BSL' && (
                    <polygon
                      points={`${x},${Math.max(padTop + 2, yHigh - 5)} ${x - 3.5},${Math.max(padTop - 2, yHigh - 11)} ${x + 3.5},${Math.max(padTop - 2, yHigh - 11)}`}
                      fill="#f59e0b"
                    />
                  )}
                </g>
              );
            })}

            {/* Live Current Price Line + Axis Tag */}
            {livePriceRef !== null && (
              <g>
                <line
                  x1={padLeft}
                  y1={yOf(livePriceRef)}
                  x2={chartWidth - padRight}
                  y2={yOf(livePriceRef)}
                  stroke="#38bdf8"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <rect
                  x={chartWidth - padRight + 2}
                  y={yOf(livePriceRef) - 8}
                  width={padRight - 4}
                  height={16}
                  rx={3}
                  fill="#0284c7"
                />
                <text
                  x={chartWidth - padRight + 6}
                  y={yOf(livePriceRef) + 3.5}
                  fill="#f8fafc"
                  fontSize="9.5"
                  fontWeight="bold"
                  fontFamily="ui-monospace, monospace"
                >
                  {livePriceRef.toFixed(Math.min(4, effectiveDecimals))}
                </text>
              </g>
            )}

            {/* Time Axis Labels */}
            {xTickIndices.map((idx) => {
              const bar = visibleBars[idx];
              if (!bar) return null;
              return (
                <text
                  key={`tx-${idx}`}
                  x={xCenterOf(idx)}
                  y={chartHeight - 6}
                  textAnchor={idx === 0 ? 'start' : idx === visibleBars.length - 1 ? 'end' : 'middle'}
                  fill="#94a3b8"
                  fontSize="9.5"
                  fontFamily="ui-monospace, monospace"
                >
                  {bar.time}
                </text>
              );
            })}

            {/* Interactive Crosshair */}
            {hoveredIdx !== null && hoveredBar && (
              <g pointerEvents="none">
                <line
                  x1={xCenterOf(hoveredIdx)}
                  y1={padTop}
                  x2={xCenterOf(hoveredIdx)}
                  y2={volBottomY}
                  stroke="rgba(148, 163, 184, 0.45)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {pointerY !== null && (
                  <>
                    <line
                      x1={padLeft}
                      y1={pointerY}
                      x2={chartWidth - padRight}
                      y2={pointerY}
                      stroke="rgba(148, 163, 184, 0.45)"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    <rect
                      x={chartWidth - padRight + 2}
                      y={pointerY - 8}
                      width={padRight - 4}
                      height={16}
                      rx={3}
                      fill="#334155"
                    />
                    <text
                      x={chartWidth - padRight + 6}
                      y={pointerY + 3.5}
                      fill="#f1f5f9"
                      fontSize="9.5"
                      fontFamily="ui-monospace, monospace"
                    >
                      {priceOfY(pointerY).toFixed(Math.min(4, effectiveDecimals))}
                    </text>
                  </>
                )}
              </g>
            )}
          </svg>
        )}
      </div>

      {/* Full Bar Anatomy & Purpose Decomposition Strip */}
      {variant === 'full' && activeBar && (
        <div className="p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] space-y-2 font-mono text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-slate-100">{activeBar.time}</span>
              <span>O {activeBar.open.toFixed(effectiveDecimals)}</span>
              <span>H {activeBar.high.toFixed(effectiveDecimals)}</span>
              <span>L {activeBar.low.toFixed(effectiveDecimals)}</span>
              <span
                className={
                  activeBar.isBullishBody
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-rose-600 dark:text-rose-400 font-semibold'
                }
              >
                C {activeBar.close.toFixed(effectiveDecimals)}
              </span>
              <span>Vol {activeBar.volume.toLocaleString()}</span>
            </div>
            <span className={`font-semibold ${roleTextClass(activeBar.role)}`}>
              {ROLE_LABELS[activeBar.role]}
            </span>
          </div>

          {/* Stacked Wick / Body Anatomy Proportion Bar */}
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 100 6" className="flex-1 h-2 overflow-hidden rounded-full" aria-label="Candle wick and body anatomy proportion">
              <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
              <rect
                x="0"
                y="0"
                width={Math.max(0, Math.min(100, activeBar.lowerWickPct))}
                height="6"
                fill="var(--accent-cyan)"
                fillOpacity="0.85"
              >
                <title>{`Lower wick ${activeBar.lowerWickPct}%`}</title>
              </rect>
              <rect
                x={Math.max(0, Math.min(100, activeBar.lowerWickPct))}
                y="0"
                width={Math.max(0, Math.min(100, activeBar.bodyPct))}
                height="6"
                fill={activeBar.isBullishBody ? 'var(--status-green)' : 'var(--status-red)'}
              >
                <title>{`Body ${activeBar.bodyPct}%`}</title>
              </rect>
              <rect
                x={Math.max(0, Math.min(100, activeBar.lowerWickPct + activeBar.bodyPct))}
                y="0"
                width={Math.max(0, Math.min(100, activeBar.upperWickPct))}
                height="6"
                fill="var(--status-amber)"
                fillOpacity="0.85"
              >
                <title>{`Upper wick ${activeBar.upperWickPct}%`}</title>
              </rect>
            </svg>
            <div className="text-[10px] text-[var(--text-muted)] whitespace-nowrap shrink-0 tabular-nums">
              LW {activeBar.lowerWickPct.toFixed(0)}% · Body {activeBar.bodyPct.toFixed(0)}% · UW{' '}
              {activeBar.upperWickPct.toFixed(0)}%
            </div>
          </div>

          {/* Purpose Explanation & Structural Metrics */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-600 dark:text-slate-300 font-sans">
              {activeBar.purposeSummary}
            </span>
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              CLV {activeBar.clv >= 0 ? '+' : ''}
              {activeBar.clv.toFixed(2)} · R {activeBar.rangeAtr.toFixed(2)}x ATR · RVOL{' '}
              {activeBar.rvol.toFixed(2)}x · EVR {activeBar.evr.toFixed(2)}
            </span>
          </div>

          {/* Series Summary Line */}
          <div className="pt-1.5 border-t border-slate-300/60 dark:border-slate-700/50 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
            <span>
              Displacements: {analysis.displacementCount} · Sweeps: {analysis.sweepCount} · Active
              FVGs: {analysis.activeFvgs.length} · ATR(14):{' '}
              {analysis.atr14.toFixed(effectiveDecimals)}
            </span>
            <span>{analysis.epistemicNote}</span>
          </div>
        </div>
      )}

      {/* Collapsible Illustrated Candlestick Anatomy Guide */}
      {variant !== 'compact' && showGuide && <CandleAnatomyGuideDiagram />}
    </div>
  );
};
