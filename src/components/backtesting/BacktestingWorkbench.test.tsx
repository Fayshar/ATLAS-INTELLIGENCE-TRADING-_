import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { runStrategyResearchExperiment } from '../../domain/strategyBacktester';
import type { Strategy } from '../../types/atlas';
import { BacktestWorkbench } from './BacktestWorkbench';
import { SimulatedTradeBlotter } from './SimulatedTradeBlotter';
import { BacktestComparePanel } from './BacktestComparePanel';
import { MonteCarloFanPanel } from './MonteCarloFanPanel';
import { SensitivityHeatmapPanel } from './SensitivityHeatmapPanel';

const SAMPLE_STRATEGY: Strategy = {
  id: 'STRAT-1',
  name: 'OU Stat-Arb BTC/ETH',
  type: 'STAT_ARB',
  stage: 'BACKTEST',
  targetAsset: 'BTC/USD',
  capitalAllocated: 500000,
  pnlTotal: 42500,
  pnlPercent: 8.5,
  sharpe: 1.85,
  maxDrawdown: 6.2,
  winRate: 61,
  status: 'ACTIVE',
  parameters: {
    lookbackDays: 90,
    stopLossBps: 45,
    takeProfitBps: 90,
    maxLeverage: 2.0,
    kellyMultiplier: 0.35,
  },
};

describe('Backtesting Modular Workbench SSR Contracts', () => {
  const baselineExp = runStrategyResearchExperiment({
    strategyId: SAMPLE_STRATEGY.id,
    strategyName: SAMPLE_STRATEGY.name,
    strategyType: SAMPLE_STRATEGY.type,
    asset: SAMPLE_STRATEGY.targetAsset,
    lookbackDays: 90,
    stopLossBps: 45,
    takeProfitBps: 90,
    maxLeverage: 2.0,
    kellyMultiplier: 0.35,
    feeBps: 3.5,
    slippageBps: 2.0,
    forceSynthetic: true,
    nowIso: '2026-12-01T00:00:00.000Z',
  });

  const candidateExp = runStrategyResearchExperiment({
    strategyId: SAMPLE_STRATEGY.id,
    strategyName: SAMPLE_STRATEGY.name,
    strategyType: SAMPLE_STRATEGY.type,
    asset: SAMPLE_STRATEGY.targetAsset,
    lookbackDays: 90,
    stopLossBps: 35,
    takeProfitBps: 85,
    maxLeverage: 2.0,
    kellyMultiplier: 0.35,
    feeBps: 8.0,
    slippageBps: 5.0,
    forceSynthetic: true,
    nowIso: '2026-12-02T00:00:00.000Z',
  });

  it('renders BacktestWorkbench with tear sheet, replay controls, and monthly return matrix', () => {
    const html = renderToStaticMarkup(
      <BacktestWorkbench
        selectedStrategy={SAMPLE_STRATEGY}
        lookbackDays={90}
        onLookbackDaysChange={() => {}}
        stopLossBps={45}
        onStopLossBpsChange={() => {}}
        takeProfitBps={90}
        onTakeProfitBpsChange={() => {}}
        maxLeverage={2.0}
        onMaxLeverageChange={() => {}}
        kellyMultiplier={0.35}
        onKellyMultiplierChange={() => {}}
        feeBps={3.5}
        onFeeBpsChange={() => {}}
        slippageBps={2.0}
        onSlippageBpsChange={() => {}}
        initialCapital={1000000}
        onInitialCapitalChange={() => {}}
        walkForwardSplitPct={70}
        onWalkForwardSplitPctChange={() => {}}
        forceSynthetic={true}
        onToggleForceSynthetic={() => {}}
        datasets={[]}
        isRunningBacktest={false}
        isGuestPreviewMode={true}
        experiment={baselineExp}
        onRunBacktest={() => {}}
        onToggleStrategyStatus={() => {}}
        onOpenPromoteDialog={() => {}}
      />
    );

    expect(html).toContain('OU Stat-Arb BTC/ETH');
    expect(html).toContain('Monthly Compounded Returns Matrix');
    expect(html).toContain('Replay Curve');
    expect(html).toContain('Walk-Forward Equity Trajectory');
  });

  it('renders SimulatedTradeBlotter with trade rows and forensic excursion columns', () => {
    const html = renderToStaticMarkup(
      <SimulatedTradeBlotter experiment={baselineExp} onRunBacktest={() => {}} />
    );

    expect(html).toContain('Simulated Trade Blotter');
    expect(html).toContain(baselineExp.experimentId);
    expect(html).toContain('TRD-0');
    expect(html).toContain('Export CSV');
  });

  it('renders BacktestComparePanel with baseline vs candidate delta metrics', () => {
    const html = renderToStaticMarkup(
      <BacktestComparePanel
        runs={[baselineExp, candidateExp]}
        baselineId={baselineExp.experimentId}
        candidateId={candidateExp.experimentId}
        onSelectBaseline={() => {}}
        onSelectCandidate={() => {}}
        onRunBacktest={() => {}}
      />
    );

    expect(html).toContain('Experiment Delta Comparator');
    expect(html).toContain('Out-of-Sample Sharpe');
    expect(html).toContain('Fee + Slippage Drag');
  });

  it('renders MonteCarloFanPanel and SensitivityHeatmapPanel cleanly', () => {
    const mcHtml = renderToStaticMarkup(
      <MonteCarloFanPanel experiment={baselineExp} onRunBacktest={() => {}} />
    );
    expect(mcHtml).toContain('1,000-Path Bootstrap Monte Carlo');
    expect(mcHtml).toContain('Ruin Risk');

    const gridHtml = renderToStaticMarkup(
      <SensitivityHeatmapPanel
        experiment={baselineExp}
        stopLossBps={45}
        takeProfitBps={90}
        onApplyCell={() => {}}
        onRunBacktest={() => {}}
      />
    );
    expect(gridHtml).toContain('Stop-Loss × Take-Profit Parameter Sensitivity Plateau');
    expect(gridHtml).toContain('Profit Factor');
  });
});
