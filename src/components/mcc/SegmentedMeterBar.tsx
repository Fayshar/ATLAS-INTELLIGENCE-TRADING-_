import React from 'react';

export interface SegmentedMeterBarProps {
  /** Percentage filled (0–100) for continuous ratio meters. Ignored when `completed` and `total` are passed. */
  value?: number;
  /** Exact number of satisfied conditions (e.g. 9 in 9/9). */
  completed?: number;
  /** Exact total number of conditions/segments (e.g. 9 in 9/9, 30 in N/30). */
  total?: number;
  /** Number of discrete tick segments when using percentage `value` mode. Defaults to 10. */
  segments?: number;
  /** CSS fill color for active segments (use muted CSS tokens). */
  fill: string;
  /** Optional vertical height class. */
  heightClass?: string;
  /** Accessible label for screen readers. */
  label: string;
  /** Optional threshold marker position (0–100), e.g., 30% reserve floor. */
  markerPct?: number;
  /** Marker color when markerPct is specified. */
  markerColor?: string;
}

/**
 * Split discrete meter bar:
 * - In exact count mode (`completed` / `total`), renders exactly `total` broken
 *   lines and fills exactly `completed` of them (e.g. 9/9 draws 9 full segments).
 * - In ratio mode (`value`), renders `segments` clean decimal ticks (default 10,
 *   so each segment = 10% for effortless visual reading).
 */
export const SegmentedMeterBar: React.FC<SegmentedMeterBarProps> = ({
  value = 0,
  completed,
  total,
  segments = 10,
  fill,
  heightClass = 'h-1.5',
  label,
  markerPct,
  markerColor = 'var(--status-amber-fill)',
}) => {
  const isCountMode =
    typeof completed === 'number' &&
    typeof total === 'number' &&
    Number.isFinite(completed) &&
    Number.isFinite(total) &&
    total > 0;

  const count = isCountMode
    ? Math.max(1, Math.min(40, Math.round(total)))
    : Math.max(2, Math.min(40, Math.round(segments)));

  const safeRatio = isCountMode
    ? Math.max(0, Math.min(1, completed / total))
    : Number.isFinite(value)
      ? Math.max(0, Math.min(1, value / 100))
      : 0;

  const exactActive = isCountMode
    ? Math.max(0, Math.min(count, Math.round((completed / total) * count)))
    : Math.floor(safeRatio * count);

  const partialFraction = isCountMode ? 0 : safeRatio * count - exactActive;
  const hasPartial = !isCountMode && partialFraction > 0.05 && exactActive < count;

  const unitW = 100 / count;
  const gap = Math.min(unitW * 0.26, count >= 24 ? 0.8 : 1.5);
  const segW = Math.max(0.5, unitW - gap);

  const ariaMax = isCountMode ? total : 100;
  const ariaNow = isCountMode
    ? Math.max(0, Math.min(total, completed))
    : Math.round(safeRatio * 100);

  return (
    <svg
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={ariaMax}
      aria-valuenow={ariaNow}
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      className={`w-full ${heightClass} block overflow-visible`}
    >
      {Array.from({ length: count }).map((_, idx) => {
        const isFull = idx < exactActive;
        const isPartial = hasPartial && idx === exactActive;
        return (
          <rect
            key={idx}
            x={idx * unitW + gap / 2}
            y="0.5"
            width={segW}
            height="3"
            rx="0.6"
            fill={isFull || isPartial ? fill : 'var(--status-track)'}
            fillOpacity={isFull ? 0.92 : isPartial ? 0.45 : 1}
          />
        );
      })}
      {typeof markerPct === 'number' && Number.isFinite(markerPct) && (
        <line
          x1={Math.max(0, Math.min(100, markerPct))}
          y1="0"
          x2={Math.max(0, Math.min(100, markerPct))}
          y2="4"
          stroke={markerColor}
          strokeWidth="0.7"
        />
      )}
    </svg>
  );
};
