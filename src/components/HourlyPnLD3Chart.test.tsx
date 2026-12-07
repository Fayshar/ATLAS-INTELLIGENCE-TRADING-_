import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  HourlyPnLD3Chart,
  computeHourlyPnLD3Layout,
  formatCompactUsd,
} from './HourlyPnLD3Chart.tsx';
import { RiskDesk } from './RiskDesk.tsx';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  createSeededPaperState,
  markPositionsAndComputeRisk,
} from '../domain/paperTradingEngine.ts';
import { AuthProvider } from '../contexts/AuthContext.tsx';
import type { HourlyPnLPoint } from '../types/atlas.ts';

const SAMPLE_SERIES: HourlyPnLPoint[] = [
  { hour: '08:00', cumulativePnL: 650, hourlyDelta: 650, highWaterMark: 650, isCurrentHour: false },
  { hour: '09:00', cumulativePnL: 1850, hourlyDelta: 1200, highWaterMark: 1850, isCurrentHour: false },
  { hour: '10:00', cumulativePnL: 1120, hourlyDelta: -730, highWaterMark: 1850, isCurrentHour: false },
  { hour: '11:00', cumulativePnL: -340, hourlyDelta: -1460, highWaterMark: 1850, isCurrentHour: true },
];

describe('HourlyPnLD3Chart', () => {
  it('computes responsive D3 bar geometry anchored on zero baseline with cumulative and HWM paths', () => {
    const layout = computeHourlyPnLD3Layout(SAMPLE_SERIES, 800, 300);
    expect(layout.bars).toHaveLength(4);
    expect(layout.cumLinePath.startsWith('M')).toBe(true);
    expect(layout.cumAreaPath.startsWith('M')).toBe(true);
    expect(layout.hwmLinePath.startsWith('M')).toBe(true);
    expect(layout.drawdownAreaPath.startsWith('M')).toBe(true);

    // Positive hourly delta bars sit above zeroDeltaY; negative bars extend downward from zeroDeltaY
    const posBar = layout.bars[1];
    const negBar = layout.bars[3];
    expect(posBar.barY).toBeLessThan(layout.zeroDeltaY);
    expect(posBar.barY + posBar.barHeight).toBeCloseTo(layout.zeroDeltaY, 1);
    expect(negBar.barY).toBeCloseTo(layout.zeroDeltaY, 1);
    expect(negBar.barY + negBar.barHeight).toBeGreaterThan(layout.zeroDeltaY);

    // Non-finite numbers are safely coerced to 0 without NaN SVG paths
    const badLayout = computeHourlyPnLD3Layout(
      [
        {
          hour: '12:00',
          cumulativePnL: Number.NaN,
          hourlyDelta: Number.POSITIVE_INFINITY,
          highWaterMark: Number.NEGATIVE_INFINITY,
          isCurrentHour: true,
        },
      ],
      640,
      260
    );
    expect(badLayout.cumLinePath).not.toContain('NaN');
    expect(badLayout.bars[0].barHeight).toBeGreaterThan(0);
    expect(formatCompactUsd(-1460)).toBe('-$1.5k');
    expect(formatCompactUsd(650)).toBe('+$650');
  });

  it('renders responsive D3 SVG bars, trend lines, and inspection telemetry', () => {
    const html = renderToStaticMarkup(
      <HourlyPnLD3Chart data={SAMPLE_SERIES} mode="HWM" dailyPnL={-340} />
    );
    expect(html).toContain('role="img"');
    expect(html).toContain('11:00 UTC-8');
    expect(html).toContain('-$1,460.00');
    expect(html).toContain('-$340.00');
    expect(html).toContain('+$1,850.00');
    expect(html).toContain('Giveback:');
  });

  it('renders a clean empty state when hourlyPnLSeries is empty', () => {
    const html = renderToStaticMarkup(
      <HourlyPnLD3Chart data={[]} mode="DELTA" dailyPnL={0} />
    );
    expect(html).toContain('No intraday hourly P&amp;L intervals recorded yet');
  });

  it('renders inside RiskDesk alongside live P&L drag diagnostics', () => {
    const { positions, snapshot } = markPositionsAndComputeRisk(
      createSeededPaperState(INITIAL_ASSETS),
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS
    );

    const html = renderToStaticMarkup(
      <AuthProvider>
        <RiskDesk
          killSwitchActive={false}
          onToggleKillSwitch={vi.fn()}
          dailyPnL={-340}
          hourlyPnLSeries={SAMPLE_SERIES}
          assets={INITIAL_ASSETS}
          positions={positions}
          portfolioSnapshot={snapshot}
          riskLimits={DEFAULT_PAPER_RISK_LIMITS}
          paperFills={[]}
          onUpdateRiskLimits={vi.fn()}
          onNavigateToExecution={vi.fn()}
        />
      </AuthProvider>
    );

    expect(html).toContain('Intraday Hourly Delta &amp; Cumulative P&amp;L Progression (D3)');
    expect(html).toContain('Gross Trading P&amp;L (Ex-Fees)');
    expect(html).toContain('Cumulative Fee &amp; Slippage Drag');
    expect(html).toContain('HWM Drawdown Giveback');
    expect(html).toContain('Diagnostic:');
  });
});
