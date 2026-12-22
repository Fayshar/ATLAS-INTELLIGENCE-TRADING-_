import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  Lock,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { formatUsd } from '../lib/formatters';
import type {
  AtlasCeiSnapshot,
  CeiStressScenarioKey,
} from '../domain/atlasCeiIntelligence';

interface CapitalExposureWorkspaceProps {
  cei: AtlasCeiSnapshot | null | undefined;
  isAuthenticated: boolean;
  onSimulateStressScenario?: (scenarioId: CeiStressScenarioKey | null) => Promise<void> | void;
  stressBusy?: boolean;
  activeStressScenario?: CeiStressScenarioKey | null;
  subViewTrigger?: { key?: string; ts: number } | null;
}

type CeiHierarchyTab = 'FACTOR' | 'INSTRUMENT' | 'STRATEGY' | 'ASSET_CLASS' | 'SIZING';

const fmtUsd = formatUsd;

export const CapitalExposureWorkspace: React.FC<CapitalExposureWorkspaceProps> = ({
  cei,
  isAuthenticated,
  onSimulateStressScenario,
  stressBusy = false,
  activeStressScenario = null,
  subViewTrigger = null,
}) => {
  const [hierarchyTab, setHierarchyTab] = useState<CeiHierarchyTab>('FACTOR');

  React.useEffect(() => {
    const k = subViewTrigger?.key;
    if (!k) return;
    if (k === 'KELLY_SIZING') setHierarchyTab('SIZING');
    else if (k === 'CEI_BUCKETS') setHierarchyTab('ASSET_CLASS');
    else if (k === 'CONCENTRATION' || k === 'CONTINUOUS_MONITOR') setHierarchyTab('FACTOR');
    else if (k === 'STOP_GEOMETRY') setHierarchyTab('INSTRUMENT');
    else if (k === 'VOL_SHOCK') setHierarchyTab('STRATEGY');
  }, [subViewTrigger]);

  if (!isAuthenticated || !cei) {
    return (
      <section className="order-4 atlas-glass-panel rounded-xl p-5 space-y-2">
        <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
              Region 6B · Capital &amp; Exposure Intelligence (ATLAS-CEI)
            </h2>
          </div>
          <span className="text-xs font-mono text-blue-300">AUTH REQUIRED FOR PORTFOLIO CEI</span>
        </div>
        <p className="text-xs font-mono text-slate-400">
          Sign in to inspect capital segregation buckets, hierarchical factor exposure, stress correlation warnings, Capital Survival FSM, and Risk Guardian CEI decision traces.
        </p>
      </section>
    );
  }

  const budget = cei.totalPortfolioRiskBudget;
  const survival = cei.survivalMonitor;

  return (
    <section className="order-4 atlas-glass-panel rounded-xl p-5 space-y-5">
      {/* Header & Survival Monitor Banner */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-400 shrink-0" />
            <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
              Region 6B · Capital &amp; Exposure Intelligence (ATLAS-CEI)
            </h2>
          </div>
          <p className="text-xs font-mono text-slate-400">
            News/Event Risk + Stress Correlation Monitor · Total Portfolio Budget · Asset-Class / Factor / Instrument / Strategy Hierarchy · Risk Guardian Authority
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
          <span
            className={`font-semibold ${
              survival.currentState === 'NORMAL'
                ? 'text-emerald-300'
                : survival.currentState === 'CAUTION'
                ? 'text-blue-300'
                : 'text-rose-300'
            }`}
          >
            SURVIVAL FSM: {survival.currentState} ({survival.riskBudgetMultiplier}x Risk)
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-300 inline-flex items-center gap-1">
            <Lock className="w-3 h-3 text-blue-300" />
            <span>{cei.operatingPosture}</span>
          </span>
        </div>
      </div>

      {/* Total Portfolio Risk Budget KPIs */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 divide-x divide-y xl:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
        <div className="p-3">
          <div className="text-[11px] text-slate-400">Account Equity</div>
          <div className="text-slate-100 font-bold mt-0.5">{fmtUsd(budget.equityUsd)}</div>
        </div>
        <div className="p-3">
          <div className="text-[11px] text-slate-400">Gross / Net Notional</div>
          <div className="text-slate-100 font-semibold mt-0.5">{fmtUsd(budget.grossNotionalUsd)}</div>
          <div className="text-[10px] text-slate-400">Net {fmtUsd(budget.netNotionalUsd)}</div>
        </div>
        <div className="p-3">
          <div className="text-[11px] text-slate-400">Stop-Defined Risk</div>
          <div className="text-blue-300 font-bold mt-0.5">{budget.stopDefinedRiskPct}%</div>
          <div className="text-[10px] text-slate-400">{fmtUsd(budget.stopDefinedRiskUsd)}</div>
        </div>
        <div className="p-3">
          <div className="text-[11px] text-slate-400">Margin &amp; Liquidity</div>
          <div className="text-slate-100 font-semibold mt-0.5">
            {budget.marginUtilizationPct}% ({budget.marginUtilizationHealth})
          </div>
          <div className="text-[10px] text-emerald-300">
            Reserve {budget.liquidityReservePct}% ({fmtUsd(budget.liquidityReserveUsd)})
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11px] text-slate-400">Portfolio Ann. Vol</div>
          <div className="text-slate-100 font-semibold mt-0.5">{budget.portfolioAnnualizedVolPct}%</div>
        </div>
        <div className="p-3">
          <div className="text-[11px] text-slate-400">VaR 99% / CVaR 99%</div>
          <div className="text-slate-100 font-semibold mt-0.5">{fmtUsd(budget.var99Usd)}</div>
          <div className="text-[10px] text-blue-300">
            CVaR {fmtUsd(budget.cvar99Usd)} ({budget.cvar99Pct}%)
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11px] text-slate-400">Worst Stress Loss</div>
          <div className="text-rose-300 font-bold mt-0.5">-{fmtUsd(budget.stressExposureUsd)}</div>
        </div>
      </div>

      {/* Capital Segregation Architecture (5 Buckets) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
          <span className="text-slate-200 font-semibold uppercase tracking-wider">
            Capital Segregation Architecture (Live Capital Access Strictly Locked)
          </span>
          <span className="text-slate-400">Experimental models blocked from active trading reserve</span>
        </div>
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden grid grid-cols-1 md:grid-cols-3 2xl:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
          {cei.capitalSegregation.map((b) => {
            const pct = Math.min(100, Math.max(0, Math.round(b.utilizationPct)));
            return (
              <div key={b.bucketId} className="p-3.5 space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[var(--text-primary)] font-semibold text-[11px]">{b.label}</span>
                  <span className="text-[var(--accent-cyan)] tabular-nums">{b.targetSharePct}%</span>
                </div>
                <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">{fmtUsd(b.amountUsd)}</div>
                <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                  Utilized: {fmtUsd(b.utilizedUsd)} ({b.utilizationPct}%)
                </div>
                <svg viewBox="0 0 100 6" className="w-full h-1.5 overflow-visible" aria-hidden="true">
                  <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                  <rect
                    x="0"
                    y="0"
                    width={Math.max(pct > 0 ? 2 : 0, pct)}
                    height="6"
                    rx="3"
                    fill={pct > 85 ? 'var(--status-red)' : pct > 65 ? 'var(--status-amber)' : 'var(--accent-cyan)'}
                  />
                </svg>
                <p className="text-[10px] font-sans text-[var(--text-secondary)] leading-snug">{b.ruleSummary}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Hierarchical Exposure + Sizing Benchmark Tabs */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="atlas-segmented-group rounded-lg overflow-x-auto">
            {(
              [
                { id: 'FACTOR', label: 'Currency / Risk Factors' },
                { id: 'INSTRUMENT', label: 'Instrument Risk vs Allocation' },
                { id: 'ASSET_CLASS', label: 'Asset-Class Budgets' },
                { id: 'STRATEGY', label: 'Strategy Efficiency & Lifecycle' },
                { id: 'SIZING', label: 'Position Sizing Comparison' },
              ] as { id: CeiHierarchyTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setHierarchyTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  hierarchyTab === t.id
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono text-blue-300">
            {cei.correlationAndConcentration.fullKellyPolicyNote}
          </span>
        </div>

        <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
          {hierarchyTab === 'FACTOR' && (
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                <tr>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Currency / Macro Risk Factor</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Gross Exposure</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Net Exposure</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">% Equity</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Stop Risk ($)</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Members &amp; Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                {cei.hierarchy.byCurrencyAndFactor.map((f) => (
                  <tr key={f.factorId} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5 font-sans text-slate-100 font-semibold">{f.label}</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200">{fmtUsd(f.grossExposureUsd)}</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">{fmtUsd(f.netExposureUsd)}</td>
                    <td className="py-2.5 px-3.5 text-right text-blue-300">{f.equityPct}%</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200">{fmtUsd(f.stopDefinedRiskUsd)}</td>
                    <td className="py-2.5 px-3.5">
                      <span
                        className={
                          f.concentrationStatus === 'OVERWEIGHT_WARNING'
                            ? 'text-rose-300 font-semibold'
                            : f.concentrationStatus === 'ELEVATED'
                            ? 'text-blue-300'
                            : 'text-emerald-300'
                        }
                      >
                        {f.concentrationStatus}
                      </span>
                      <div className="text-[10px] font-sans text-slate-400">
                        {f.memberSymbols.length > 0 ? f.memberSymbols.join(', ') : 'No open positions'}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {hierarchyTab === 'INSTRUMENT' && (
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                <tr>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Instrument</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Side &amp; Notional</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Notional Allocation %</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Stop-Defined Equity Risk %</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Vol Contribution %</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Unrealized PnL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                {cei.hierarchy.byInstrument.map((r) => (
                  <tr key={r.symbol} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5">
                      <div className="text-slate-100 font-semibold">{r.symbol}</div>
                      <div className="text-[10px] font-sans text-slate-400">{r.assetClass}</div>
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200">
                      <span className={r.side === 'LONG' ? 'text-emerald-300' : 'text-rose-300'}>
                        {r.side}
                      </span>{' '}
                      {fmtUsd(r.grossNotionalUsd)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">{r.equityAllocationPct}%</td>
                    <td className="py-2.5 px-3.5 text-right text-blue-300 font-semibold">
                      {r.stopDefinedRiskPct}% ({fmtUsd(r.stopDefinedRiskUsd)})
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">{r.portfolioVolContributionPct}%</td>
                    <td className={`py-2.5 px-3.5 text-right ${r.unrealizedPnlUsd >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {fmtUsd(r.unrealizedPnlUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {hierarchyTab === 'ASSET_CLASS' && (
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                <tr>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Asset Class</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Gross Exposure</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Risk Budget Cap</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Utilization %</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Positions</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                {cei.hierarchy.byAssetClass.map((a) => (
                  <tr key={a.assetClass} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5 font-sans text-slate-100 font-semibold">{a.label}</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200">{fmtUsd(a.grossExposureUsd)}</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">{fmtUsd(a.capUsd)}</td>
                    <td className="py-2.5 px-3.5 text-right text-blue-300">{a.utilizationPct}%</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">{a.positionsCount}</td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <span className={a.breached ? 'text-rose-300 font-semibold' : 'text-emerald-300'}>
                        {a.breached ? 'CAP BREACHED' : 'WITHIN BUDGET'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {hierarchyTab === 'STRATEGY' && (
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                <tr>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Strategy</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">8-Stage Lifecycle</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Allocated Cap</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Sharpe / MaxDD</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">ROAC % / Efficiency</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Live Capital</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                {cei.hierarchy.byStrategy.map((s) => (
                  <tr key={s.strategyId} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5">
                      <div className="text-slate-100 font-semibold">{s.strategyId}</div>
                      <div className="text-[10px] font-sans text-slate-400">{s.strategyName}</div>
                    </td>
                    <td className="py-2.5 px-3.5 text-blue-300 whitespace-nowrap">{s.lifecycleStage}</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200">
                      {fmtUsd(s.allocatedCapitalUsd)} ({s.utilizationPct}%)
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">
                      {s.sharpe} · {s.maxDrawdownPct}% DD
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-emerald-300">
                      +{s.returnOnAllocatedCapitalPct}% · Score {s.capitalEfficiencyScore}
                    </td>
                    <td className="py-2.5 px-3.5 text-blue-300 whitespace-nowrap">
                      {s.liveBudgetEligible ? 'ELIGIBLE' : 'PAPER_ONLY'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {hierarchyTab === 'SIZING' && (
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                <tr>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Sizing Method</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Stop Risk % Equity</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Implied Notional Alloc %</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Max Notional ($)</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Policy &amp; Survival Safeguard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                {cei.sizingComparison.map((sz) => (
                  <tr key={sz.methodId} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5 font-sans text-slate-100 font-semibold">{sz.label}</td>
                    <td className="py-2.5 px-3.5 text-right text-blue-300 font-bold">{sz.recommendedStopRiskPct}%</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">{sz.impliedNotionalAllocationPct}%</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200">{fmtUsd(sz.recommendedNotionalUsd)}</td>
                    <td className="py-2.5 px-3.5 font-sans text-slate-300">{sz.policyNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Bottom 3-Column Grid: Correlation Concentration + Survival FSM + Stress & Guardian Trace */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
        {/* Pairwise Correlation & Stress Convergence */}
        <div className="xl:col-span-4 p-4 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
            <span className="text-slate-200 font-semibold">Correlation &amp; Concentration Monitor</span>
            <span className={cei.correlationAndConcentration.anyOverlapWarning ? 'text-blue-300' : 'text-emerald-300'}>
              {cei.correlationAndConcentration.anyOverlapWarning ? 'OVERLAP WARNING' : 'DIVERSIFIED'}
            </span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-56 overflow-y-auto pr-1">
            {cei.correlationAndConcentration.pairwiseWarnings.slice(0, 8).map((p) => (
              <div key={p.pairLabel} className="py-2 space-y-0.5">
                <div className="flex items-center justify-between tabular-nums">
                  <span className="text-slate-100 font-semibold">{p.pairLabel}</span>
                  <span className={p.overlapWarning ? 'text-rose-300' : 'text-blue-300'}>
                    ρ {p.rollingCorrelation} → Stress {p.stressCorrelation}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Combined {fmtUsd(p.combinedExposureUsd)} · {p.note}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Capital Survival Monitor FSM Rules */}
        <div className="xl:col-span-4 p-4 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
            <span className="text-slate-200 font-semibold">Capital Survival Monitor FSM</span>
            <span className="text-emerald-300 text-[11px]">Exits Always Unlocked</span>
          </div>
          <div className="text-[11px] text-slate-300">
            Active Triggers: {survival.activeTriggers.join(' · ')}
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50">
            {survival.transitionRules.map((tr) => (
              <div
                key={tr.state}
                className={`p-2.5 text-[11px] transition-colors ${
                  tr.state === survival.currentState
                    ? 'bg-blue-500/12 text-slate-100'
                    : 'hover:bg-slate-500/[0.04] text-slate-400'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{tr.state}</span>
                  <span>{tr.riskMultiplier}</span>
                </div>
                <div className="text-[10px] text-slate-400">{tr.triggerThreshold}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Interactive Stress Scenarios & Risk Guardian Trace */}
        <div className="xl:col-span-4 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
            <span className="text-slate-200 font-semibold flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
              <span>CEI Stress &amp; Guardian Trace</span>
            </span>
            {activeStressScenario && onSimulateStressScenario && (
              <button
                type="button"
                onClick={() => void onSimulateStressScenario(null)}
                className="text-[11px] text-blue-300 hover:underline whitespace-nowrap shrink-0"
              >
                Reset Baseline
              </button>
            )}
          </div>

          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-44 overflow-y-auto">
            {cei.stressScenarios.map((sc) => (
              <div
                key={sc.scenarioId}
                className={`p-2.5 text-[11px] flex items-center justify-between gap-2 transition-colors ${
                  activeStressScenario === sc.scenarioId
                    ? 'bg-rose-500/12'
                    : 'hover:bg-slate-500/[0.04]'
                }`}
              >
                <div>
                  <div className="text-slate-100 font-semibold">{sc.label}</div>
                  <div className="text-[10px] text-slate-400 tabular-nums">
                    -{fmtUsd(sc.projectedLossUsd)} ({sc.projectedDrawdownPct}% DD) →{' '}
                    <span
                      className={
                        sc.riskGuardianAction === 'REJECT'
                          ? 'text-rose-300'
                          : sc.riskGuardianAction === 'REDUCE'
                          ? 'text-blue-300'
                          : 'text-emerald-300'
                      }
                    >
                      {sc.riskGuardianAction}
                    </span>
                  </div>
                </div>
                {onSimulateStressScenario && (
                  <button
                    type="button"
                    disabled={stressBusy}
                    onClick={() => void onSimulateStressScenario(sc.scenarioId)}
                    className="atlas-glass-subnode px-2.5 py-1 rounded-md hover:border-blue-500/50 text-blue-300 text-[10px] whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    Simulate
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1.5">
            <div className="text-[11px] text-slate-400 font-semibold">
              Risk Guardian Decision Trace (Authorize / Reduce / Reject)
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {cei.guardianDecisionTraces.map((tr) => (
                <div key={tr.traceId} className="py-2 text-[10px] space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-200 font-semibold">{tr.scope}</span>
                    <span
                      className={`font-bold flex items-center gap-1 ${
                        tr.decision === 'AUTHORIZE'
                          ? 'text-emerald-300'
                          : tr.decision === 'REDUCE'
                          ? 'text-blue-300'
                          : 'text-rose-300'
                      }`}
                    >
                      {tr.decision === 'AUTHORIZE' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : tr.decision === 'REDUCE' ? (
                        <AlertTriangle className="w-3 h-3" />
                      ) : (
                        <ShieldAlert className="w-3 h-3" />
                      )}
                      <span>{tr.decision} ({tr.sizeMultiplier}x)</span>
                    </span>
                  </div>
                  <div className="text-slate-400">{tr.rationale}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
