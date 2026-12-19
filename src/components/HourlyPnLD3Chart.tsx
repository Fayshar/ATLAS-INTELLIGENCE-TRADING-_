import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { HourlyPnLPoint } from '../types/atlas';

export interface HourlyPnLD3ChartProps {
  data: HourlyPnLPoint[];
  mode: 'DELTA' | 'HWM';
  dailyPnL: number;
}

export interface SanitizedHourlyPoint {
  hour: string;
  cumulativePnL: number;
  hourlyDelta: number;
  highWaterMark: number;
  isCurrentHour: boolean;
}

export interface HourlyBarDatum {
  point: SanitizedHourlyPoint;
  index: number;
  x: number;
  width: number;
  barY: number;
  barHeight: number;
  cumX: number;
  cumY: number;
  hwmY: number;
}

export interface HourlyPnLD3Layout {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  innerWidth: number;
  innerHeight: number;
  bars: HourlyBarDatum[];
  zeroDeltaY: number;
  zeroCumY: number;
  deltaTicks: Array<{ value: number; y: number; label: string }>;
  cumTicks: Array<{ value: number; y: number; label: string }>;
  xTickStep: number;
  cumLinePath: string;
  cumAreaPath: string;
  hwmLinePath: string;
  drawdownAreaPath: string;
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export function formatCompactUsd(value: number): string {
  const safe = finiteOrZero(value);
  const abs = Math.abs(safe);
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  if (abs >= 100) return `${sign}$${Math.round(abs)}`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatDetailedUsd(value: number): string {
  const safe = finiteOrZero(value);
  const sign = safe >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(safe).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function sanitizeHourlySeries(series: HourlyPnLPoint[]): SanitizedHourlyPoint[] {
  return series.map((pt, idx) => ({
    hour: typeof pt.hour === 'string' && pt.hour.trim() ? pt.hour : `${String(idx).padStart(2, '0')}:00`,
    cumulativePnL: finiteOrZero(pt.cumulativePnL),
    hourlyDelta: finiteOrZero(pt.hourlyDelta),
    highWaterMark: finiteOrZero(pt.highWaterMark),
    isCurrentHour: Boolean(pt.isCurrentHour),
  }));
}

export function computeHourlyPnLD3Layout(
  series: HourlyPnLPoint[],
  width: number,
  height: number
): HourlyPnLD3Layout {
  const safeWidth = Math.max(320, Number.isFinite(width) ? width : 840);
  const safeHeight = Math.max(220, Number.isFinite(height) ? height : 300);
  const margin = { top: 24, right: 64, bottom: 32, left: 64 };
  const innerWidth = Math.max(80, safeWidth - margin.left - margin.right);
  const innerHeight = Math.max(80, safeHeight - margin.top - margin.bottom);

  const points = sanitizeHourlySeries(series);
  if (points.length === 0) {
    return {
      width: safeWidth,
      height: safeHeight,
      margin,
      innerWidth,
      innerHeight,
      bars: [],
      zeroDeltaY: innerHeight / 2,
      zeroCumY: innerHeight / 2,
      deltaTicks: [],
      cumTicks: [],
      xTickStep: 1,
      cumLinePath: '',
      cumAreaPath: '',
      hwmLinePath: '',
      drawdownAreaPath: '',
    };
  }

  const xScale = d3
    .scaleBand<string>()
    .domain(points.map((p) => p.hour))
    .range([0, innerWidth])
    .padding(0.28);

  const deltaMinRaw = d3.min(points, (d) => d.hourlyDelta) ?? 0;
  const deltaMaxRaw = d3.max(points, (d) => d.hourlyDelta) ?? 0;
  const deltaSpan = Math.max(100, deltaMaxRaw - deltaMinRaw);
  const deltaPad = deltaSpan * 0.16;
  const deltaDomainMin = Math.min(0, deltaMinRaw - deltaPad);
  const deltaDomainMax = Math.max(0, deltaMaxRaw + deltaPad);

  const yDeltaScale = d3
    .scaleLinear()
    .domain([deltaDomainMin, deltaDomainMax])
    .nice(5)
    .range([innerHeight, 0]);

  const cumValues = points.flatMap((p) => [p.cumulativePnL, p.highWaterMark, 0]);
  const cumMinRaw = d3.min(cumValues) ?? 0;
  const cumMaxRaw = d3.max(cumValues) ?? 0;
  const cumSpan = Math.max(100, cumMaxRaw - cumMinRaw);
  const cumPad = cumSpan * 0.14;

  const yCumScale = d3
    .scaleLinear()
    .domain([Math.min(0, cumMinRaw - cumPad), Math.max(0, cumMaxRaw + cumPad)])
    .nice(5)
    .range([innerHeight, 0]);

  const zeroDeltaY = yDeltaScale(0);
  const zeroCumY = yCumScale(0);
  const bandwidth = xScale.bandwidth();

  const bars: HourlyBarDatum[] = points.map((point, index) => {
    const x = xScale(point.hour) ?? 0;
    const valY = yDeltaScale(point.hourlyDelta);
    const barY = point.hourlyDelta >= 0 ? valY : zeroDeltaY;
    const rawHeight = Math.abs(valY - zeroDeltaY);
    const barHeight = point.hourlyDelta === 0 ? 1.5 : Math.max(2, rawHeight);

    return {
      point,
      index,
      x,
      width: Math.max(2, bandwidth),
      barY,
      barHeight,
      cumX: x + bandwidth / 2,
      cumY: yCumScale(point.cumulativePnL),
      hwmY: yCumScale(point.highWaterMark),
    };
  });

  const cumLineGen = d3
    .line<HourlyBarDatum>()
    .x((d) => d.cumX)
    .y((d) => d.cumY)
    .curve(d3.curveMonotoneX);

  const cumAreaGen = d3
    .area<HourlyBarDatum>()
    .x((d) => d.cumX)
    .y0(zeroCumY)
    .y1((d) => d.cumY)
    .curve(d3.curveMonotoneX);

  const hwmLineGen = d3
    .line<HourlyBarDatum>()
    .x((d) => d.cumX)
    .y((d) => d.hwmY)
    .curve(d3.curveStepAfter);

  const drawdownAreaGen = d3
    .area<HourlyBarDatum>()
    .x((d) => d.cumX)
    .y0((d) => d.hwmY)
    .y1((d) => Math.max(d.hwmY, d.cumY))
    .curve(d3.curveMonotoneX);

  const deltaTicks = yDeltaScale.ticks(5).map((value) => ({
    value,
    y: yDeltaScale(value),
    label: formatCompactUsd(value),
  }));

  const cumTicks = yCumScale.ticks(5).map((value) => ({
    value,
    y: yCumScale(value),
    label: formatCompactUsd(value),
  }));

  const maxVisibleLabels = Math.max(3, Math.floor(innerWidth / 58));
  const xTickStep = Math.max(1, Math.ceil(points.length / maxVisibleLabels));

  return {
    width: safeWidth,
    height: safeHeight,
    margin,
    innerWidth,
    innerHeight,
    bars,
    zeroDeltaY,
    zeroCumY,
    deltaTicks,
    cumTicks,
    xTickStep,
    cumLinePath: cumLineGen(bars) ?? '',
    cumAreaPath: cumAreaGen(bars) ?? '',
    hwmLinePath: hwmLineGen(bars) ?? '',
    drawdownAreaPath: drawdownAreaGen(bars) ?? '',
  };
}

export const HourlyPnLD3Chart: React.FC<HourlyPnLD3ChartProps> = ({
  data,
  mode,
  dailyPnL,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(840);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rectWidth = el.getBoundingClientRect().width;
      if (rectWidth > 0) {
        setChartWidth(Math.round(rectWidth));
      }
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => measure());
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const chartHeight = 300;

  const layout = useMemo(
    () => computeHourlyPnLD3Layout(data, chartWidth, chartHeight),
    [data, chartWidth]
  );

  const activeDatum =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < layout.bars.length
      ? layout.bars[hoveredIndex]
      : null;

  const latestDatum = layout.bars.length > 0 ? layout.bars[layout.bars.length - 1] : null;
  const inspected = activeDatum ?? latestDatum;
  const isCumNetPositive = (latestDatum?.point.cumulativePnL ?? dailyPnL) >= 0;
  const cumStrokeColor = isCumNetPositive ? '#10b981' : '#fb7185';
  const cumGradId = isCumNetPositive ? 'd3AtlasCumGradPos' : 'd3AtlasCumGradNeg';

  if (layout.bars.length === 0) {
    return (
      <div className="h-[300px] w-full flex flex-col items-center justify-center border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg p-6 text-center space-y-1.5">
        <p className="text-xs font-mono text-slate-300 font-semibold">
          No intraday hourly P&amp;L intervals recorded yet
        </p>
        <p className="text-[11px] font-mono text-slate-400">
          Hourly bars and cumulative curve populate automatically as mark-to-market stream snapshots arrive.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Live Inspection Readout Strip (Always accessible, zero clipping on mobile/desktop) */}
      {inspected && (
        <div className="flex items-center justify-between flex-wrap gap-3 px-3 py-2 border-y border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] font-mono tabular-nums">
          <div className="flex items-center gap-2 text-slate-300">
            <span className="font-bold text-slate-100">{inspected.point.hour} UTC-8</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-400">
              {activeDatum
                ? 'Selected Interval'
                : inspected.point.isCurrentHour
                ? 'Live Hour'
                : 'Latest Interval'}
            </span>
          </div>

          <div className="flex items-center flex-wrap gap-4">
            <span>
              <span className="text-slate-500">Hourly Δ: </span>
              <span
                className={`font-semibold ${
                  inspected.point.hourlyDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatDetailedUsd(inspected.point.hourlyDelta)}
              </span>
            </span>
            <span>
              <span className="text-slate-500">Cumulative: </span>
              <span
                className={`font-semibold ${
                  inspected.point.cumulativePnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatDetailedUsd(inspected.point.cumulativePnL)}
              </span>
            </span>
            <span>
              <span className="text-slate-500">HWM: </span>
              <span className="text-sky-300 font-semibold">
                {formatDetailedUsd(inspected.point.highWaterMark)}
              </span>
            </span>
            <span>
              <span className="text-slate-500">Giveback: </span>
              <span
                className={
                  inspected.point.highWaterMark - inspected.point.cumulativePnL > 0.01
                    ? 'text-blue-300 font-semibold'
                    : 'text-slate-400'
                }
              >
                -$
                {Math.max(
                  0,
                  inspected.point.highWaterMark - inspected.point.cumulativePnL
                ).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </span>
          </div>
        </div>
      )}

      {/* Responsive D3 SVG Canvas */}
      <div
        ref={containerRef}
        className="relative w-full min-w-0 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg p-2"
      >
        <svg
          role="img"
          aria-label="Responsive D3 intraday hourly delta bar chart with cumulative P&L trend"
          width="100%"
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block overflow-visible select-none"
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <defs>
            <linearGradient id="d3AtlasCumGradPos" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="d3AtlasCumGradNeg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.05} />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.26} />
            </linearGradient>
            <linearGradient id="d3AtlasDrawdownGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.18} />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.08} />
            </linearGradient>
          </defs>

          {/* Axis Headers */}
          <text
            x={layout.margin.left}
            y={13}
            textAnchor="start"
            className="fill-slate-400 text-[10px] font-mono"
          >
            Hourly Δ Bars ($)
          </text>
          <text
            x={layout.width - layout.margin.right}
            y={13}
            textAnchor="end"
            className="fill-sky-400 text-[10px] font-mono"
          >
            Cumulative &amp; HWM ($)
          </text>

          <g transform={`translate(${layout.margin.left},${layout.margin.top})`}>
            {/* Horizontal Gridlines from Hourly Delta Y-Scale */}
            {layout.deltaTicks.map((tick) => (
              <g key={`d-tick-${tick.value}`}>
                <line
                  x1={0}
                  x2={layout.innerWidth}
                  y1={tick.y}
                  y2={tick.y}
                  stroke={
                    Math.abs(tick.value) < 1e-6
                      ? 'rgba(148, 163, 184, 0.35)'
                      : 'rgba(56, 189, 248, 0.08)'
                  }
                  strokeDasharray={Math.abs(tick.value) < 1e-6 ? undefined : '3 3'}
                />
                <text
                  x={-8}
                  y={tick.y}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {tick.label}
                </text>
              </g>
            ))}

            {/* Right Y-Axis Ticks for Cumulative PnL & HWM */}
            {layout.cumTicks.map((tick) => (
              <text
                key={`c-tick-${tick.value}`}
                x={layout.innerWidth + 8}
                y={tick.y}
                dy="0.32em"
                textAnchor="start"
                className="fill-sky-300/80 text-[10px] font-mono"
              >
                {tick.label}
              </text>
            ))}

            {/* Axis Spines */}
            <line
              x1={0}
              x2={layout.innerWidth}
              y1={layout.innerHeight}
              y2={layout.innerHeight}
              stroke="#334155"
            />
            <line
              x1={0}
              x2={layout.innerWidth}
              y1={layout.zeroDeltaY}
              y2={layout.zeroDeltaY}
              stroke="#64748b"
              strokeWidth={1}
            />

            {/* Cumulative Area Under Trend Curve */}
            <path d={layout.cumAreaPath} fill={`url(#${cumGradId})`} />

            {/* HWM Giveback Band in HWM Mode */}
            {mode === 'HWM' && layout.drawdownAreaPath && (
              <path d={layout.drawdownAreaPath} fill="url(#d3AtlasDrawdownGrad)" />
            )}

            {/* Hourly Delta Bars (always visible as primary bar chart) */}
            {layout.bars.map((bar) => {
              const isPos = bar.point.hourlyDelta >= 0;
              const isHovered = hoveredIndex === bar.index;
              const fillColor = bar.point.isCurrentHour
                ? isPos
                  ? '#3b82f6'
                  : '#fb7185'
                : isPos
                ? mode === 'DELTA'
                  ? 'rgba(16, 185, 129, 0.72)'
                  : 'rgba(16, 185, 129, 0.38)'
                : mode === 'DELTA'
                ? 'rgba(244, 63, 94, 0.78)'
                : 'rgba(244, 63, 94, 0.45)';

              return (
                <rect
                  key={`bar-${bar.point.hour}-${bar.index}`}
                  x={bar.x}
                  y={bar.barY}
                  width={bar.width}
                  height={bar.barHeight}
                  rx={2}
                  fill={fillColor}
                  stroke={isHovered ? '#e2e8f0' : bar.point.isCurrentHour ? '#3b82f6' : 'none'}
                  strokeWidth={isHovered ? 1.4 : bar.point.isCurrentHour ? 1 : 0}
                  className="transition-opacity duration-150"
                  opacity={hoveredIndex !== null && !isHovered ? 0.55 : 1}
                />
              );
            })}

            {/* Cumulative P&L Trend Line */}
            <path
              d={layout.cumLinePath}
              fill="none"
              stroke={cumStrokeColor}
              strokeWidth={2.2}
              strokeLinecap="round"
            />

            {/* High-Water Mark Trend Line */}
            <path
              d={layout.hwmLinePath}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={mode === 'HWM' ? 1.8 : 1.1}
              strokeDasharray="4 4"
              opacity={mode === 'HWM' ? 0.95 : 0.45}
            />

            {/* Cumulative Point Markers */}
            {layout.bars.map((bar) => {
              const isHovered = hoveredIndex === bar.index;
              if (!isHovered && !bar.point.isCurrentHour && layout.bars.length > 18) return null;
              return (
                <circle
                  key={`dot-${bar.point.hour}-${bar.index}`}
                  cx={bar.cumX}
                  cy={bar.cumY}
                  r={isHovered ? 4.5 : bar.point.isCurrentHour ? 3.5 : 2.2}
                  fill={bar.point.isCurrentHour ? '#3b82f6' : cumStrokeColor}
                  stroke="#0f172a"
                  strokeWidth={1.5}
                />
              );
            })}

            {/* Active Crosshair Rule */}
            {activeDatum && (
              <line
                x1={activeDatum.cumX}
                x2={activeDatum.cumX}
                y1={0}
                y2={layout.innerHeight}
                stroke="rgba(34, 211, 238, 0.5)"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
            )}

            {/* X-Axis Hour Labels */}
            {layout.bars.map((bar) => {
              const showLabel =
                bar.index % layout.xTickStep === 0 || bar.index === layout.bars.length - 1;
              if (!showLabel) return null;
              return (
                <text
                  key={`x-tick-${bar.point.hour}-${bar.index}`}
                  x={bar.cumX}
                  y={layout.innerHeight + 18}
                  textAnchor="middle"
                  className={`text-[10px] font-mono ${
                    hoveredIndex === bar.index || bar.point.isCurrentHour
                      ? 'fill-amber-300 font-semibold'
                      : 'fill-slate-400'
                  }`}
                >
                  {bar.point.hour}
                </text>
              );
            })}

            {/* Interactive Hover / Focus Columns */}
            {layout.bars.map((bar) => (
              <rect
                key={`hit-${bar.point.hour}-${bar.index}`}
                x={bar.x}
                y={0}
                width={bar.width}
                height={layout.innerHeight}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${bar.point.hour} UTC-8: Hourly delta ${formatDetailedUsd(
                  bar.point.hourlyDelta
                )}, Cumulative P&L ${formatDetailedUsd(
                  bar.point.cumulativePnL
                )}, High-Water Mark ${formatDetailedUsd(bar.point.highWaterMark)}`}
                className="cursor-crosshair focus:outline-none"
                onMouseEnter={() => setHoveredIndex(bar.index)}
                onFocus={() => setHoveredIndex(bar.index)}
                onBlur={() => setHoveredIndex(null)}
              />
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
};
