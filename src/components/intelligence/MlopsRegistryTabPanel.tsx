import React, { useMemo, useState } from 'react';
import { AlertTriangle, Cpu, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import type { EnsembleAlphaWeights, QuantOverviewPayload } from '../../domain/quantAnalytics';

export interface MlopsRegistryTabPanelProps {
  quantData: QuantOverviewPayload;
  weightDraft: EnsembleAlphaWeights;
  setWeightDraft: React.Dispatch<React.SetStateAction<EnsembleAlphaWeights>>;
  weightsFeedback: string | null;
  onApplyWeights: () => void;
  registryBusyId: string | null;
  onModelAction: (
    modelId: string,
    action: 'PROMOTE_CHAMPION' | 'DEMOTE_SHADOW' | 'RECALIBRATE' | 'SIMULATE_DRIFT_SPIKE'
  ) => void;
}

const DEFAULT_WEIGHTS: EnsembleAlphaWeights = {
  statArb: 35,
  microstructureMm: 30,
  macroTrend: 20,
  volSurfaceArb: 15,
};

const WEIGHT_META: Array<{
  key: keyof EnsembleAlphaWeights;
  label: string;
  color: string;
}> = [
  { key: 'statArb', label: 'OU Stat-Arb Mean Reversion', color: 'var(--accent-cyan)' },
  { key: 'microstructureMm', label: 'L2 Microstructure & OFI', color: 'var(--accent-blue)' },
  { key: 'macroTrend', label: 'EMA Trend & Macro Flow', color: 'var(--status-green)' },
  { key: 'volSurfaceArb', label: 'Volatility Term Surface VRP', color: 'var(--brand-gold)' },
];

export const MlopsRegistryTabPanel: React.FC<MlopsRegistryTabPanelProps> = ({
  quantData,
  weightDraft,
  setWeightDraft,
  weightsFeedback,
  onApplyWeights: handleApplyWeights,
  registryBusyId,
  onModelAction: handleModelAction,
}) => {
  const [driftFilter, setDriftFilter] = useState<'ALL' | 'ALERT_WATCH'>('ALL');

  const normalized = useMemo(() => {
    const sum =
      weightDraft.statArb +
      weightDraft.microstructureMm +
      weightDraft.macroTrend +
      weightDraft.volSurfaceArb;
    if (sum <= 0) {
      return { statArb: 25, microstructureMm: 25, macroTrend: 25, volSurfaceArb: 25 };
    }
    return {
      statArb: (weightDraft.statArb / sum) * 100,
      microstructureMm: (weightDraft.microstructureMm / sum) * 100,
      macroTrend: (weightDraft.macroTrend / sum) * 100,
      volSurfaceArb: (weightDraft.volSurfaceArb / sum) * 100,
    };
  }, [weightDraft]);

  const summary = useMemo(() => {
    const champions = quantData.models.filter((m) => m.stage === 'CHAMPION').length;
    const challengers = quantData.models.filter((m) => m.stage === 'CHALLENGER').length;
    const driftedModels = quantData.models.filter((m) => m.maxPsiDrift >= 0.2).length;
    const driftAlerts = quantData.featureDrift.filter((f) => f.status === 'DRIFT_ALERT').length;
    const watchFeatures = quantData.featureDrift.filter((f) => f.status === 'WATCH').length;
    return { champions, challengers, driftedModels, driftAlerts, watchFeatures };
  }, [quantData.models, quantData.featureDrift]);

  const visibleFeatures = useMemo(() => {
    if (driftFilter === 'ALL') return quantData.featureDrift;
    return quantData.featureDrift.filter((f) => f.status !== 'NOMINAL');
  }, [quantData.featureDrift, driftFilter]);

  let stackCursor = 0;

  return (
    <div className="space-y-5">
      {/* Compact Fleet & Drift Summary Row */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[var(--border-subtle)]">
        <div className="p-3.5">
          <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
            Active Champions
          </div>
          <div className="text-xl font-bold font-mono text-[var(--status-green)] tabular-nums mt-1">
            {summary.champions}
          </div>
          <div className="text-[10px] font-mono text-[var(--text-secondary)]">
            {quantData.models.length} total registered
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
            Challenger Models
          </div>
          <div className="text-xl font-bold font-mono text-[var(--accent-cyan)] tabular-nums mt-1">
            {summary.challengers}
          </div>
          <div className="text-[10px] font-mono text-[var(--text-secondary)]">
            Shadow evaluation lane
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
            Drifted Models
          </div>
          <div
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              summary.driftedModels > 0 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
            }`}
          >
            {summary.driftedModels}
          </div>
          <div className="text-[10px] font-mono text-[var(--text-secondary)]">
            Threshold: PSI ≥ 0.20
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
            Feature Alerts / Watch
          </div>
          <div
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              summary.driftAlerts > 0
                ? 'text-[var(--status-red)]'
                : summary.watchFeatures > 0
                ? 'text-[var(--status-amber)]'
                : 'text-[var(--status-green)]'
            }`}
          >
            {summary.driftAlerts} / {summary.watchFeatures}
          </div>
          <div className="text-[10px] font-mono text-[var(--text-secondary)]">
            {quantData.featureDrift.length} monitored features
          </div>
        </div>
      </div>

      {/* Model Registry Governance Table */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Champion / Challenger Model Registry
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            P3 MLOps Governance · Live Server State
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono">
            <thead>
              <tr className="text-left">
                <th className="whitespace-nowrap">Model</th>
                <th className="whitespace-nowrap">Architecture</th>
                <th className="whitespace-nowrap">Stage</th>
                <th className="text-right whitespace-nowrap">Sharpe (OOS)</th>
                <th className="text-right whitespace-nowrap">IC</th>
                <th className="text-right whitespace-nowrap min-w-[140px]">Max PSI Drift</th>
                <th className="text-right whitespace-nowrap">P95 Latency</th>
                <th className="text-right whitespace-nowrap">Governance Action</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {quantData.models.map((m) => {
                const psiPct = Math.min(100, Math.max(2, (m.maxPsiDrift / 0.35) * 100));
                const isDrift = m.maxPsiDrift >= 0.2;
                const isWatch = m.maxPsiDrift >= 0.12 && !isDrift;
                const psiColor = isDrift
                  ? 'var(--status-red)'
                  : isWatch
                  ? 'var(--status-amber)'
                  : 'var(--status-green)';
                return (
                  <tr key={m.modelId}>
                    <td>
                      <div className="font-semibold text-[var(--text-primary)]">{m.name}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {m.modelId} · {m.version}
                      </div>
                    </td>
                    <td className="text-[var(--text-secondary)]">{m.architecture}</td>
                    <td
                      className={`font-semibold whitespace-nowrap ${
                        m.stage === 'CHAMPION'
                          ? 'text-[var(--status-green)]'
                          : m.stage === 'CHALLENGER'
                          ? 'text-[var(--accent-cyan)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {m.stage}
                    </td>
                    <td className="text-right text-[var(--text-primary)] font-semibold">
                      {m.sharpeOos.toFixed(2)}
                    </td>
                    <td className="text-right text-[var(--text-secondary)]">
                      {m.informationCoefficient.toFixed(3)}
                    </td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <svg viewBox="0 0 100 8" className="w-16 h-2 shrink-0 overflow-visible" aria-hidden="true">
                          <rect x="0" y="2" width="100" height="4" rx="2" fill="var(--bg-elevated)" />
                          <rect x="0" y="2" width={psiPct} height="4" rx="2" fill={psiColor} />
                          <line x1="57" y1="0" x2="57" y2="8" stroke="var(--status-red)" strokeWidth="0.9" strokeDasharray="1.5 1" />
                        </svg>
                        <span
                          className={`font-semibold w-11 text-right ${
                            isDrift
                              ? 'text-[var(--status-red)]'
                              : isWatch
                              ? 'text-[var(--status-amber)]'
                              : 'text-[var(--status-green)]'
                          }`}
                        >
                          {m.maxPsiDrift.toFixed(3)}
                        </span>
                      </div>
                    </td>
                    <td className="text-right text-[var(--text-secondary)]">{m.latencyP95Ms}ms</td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {m.stage !== 'CHAMPION' ? (
                          <button
                            type="button"
                            disabled={registryBusyId === m.modelId}
                            onClick={() => void handleModelAction(m.modelId, 'PROMOTE_CHAMPION')}
                            className="px-2.5 py-1 rounded-md border border-[var(--status-green)]/35 bg-[var(--status-green)]/10 hover:bg-[var(--status-green)]/20 text-[var(--status-green)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            Promote
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={registryBusyId === m.modelId}
                            onClick={() => void handleModelAction(m.modelId, 'DEMOTE_SHADOW')}
                            className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            Demote
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={registryBusyId === m.modelId}
                          onClick={() => void handleModelAction(m.modelId, 'RECALIBRATE')}
                          className="px-2.5 py-1 rounded-md border border-[var(--accent-cyan)]/35 bg-[var(--accent-cyan)]/10 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Recalibrate
                        </button>
                        <button
                          type="button"
                          disabled={registryBusyId === m.modelId}
                          onClick={() => void handleModelAction(m.modelId, 'SIMULATE_DRIFT_SPIKE')}
                          className="px-2.5 py-1 rounded-md border border-[var(--status-red)]/35 bg-[var(--status-red)]/10 hover:bg-[var(--status-red)]/20 text-[var(--status-red)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Test Drift
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Ensemble Alpha Weight Allocator */}
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Ensemble Alpha Weight Allocator
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setWeightDraft(DEFAULT_WEIGHTS)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4 flex-1">
            {/* Live Normalized Allocation Stacked SVG Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                <span>Normalized Ensemble Mix</span>
                <span className="tabular-nums">100.0%</span>
              </div>
              <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="w-full h-3 rounded overflow-hidden" aria-label="Normalized alpha weight allocation bar">
                <rect x="0" y="0" width="100" height="10" fill="var(--bg-elevated)" />
                {WEIGHT_META.map((item) => {
                  const width = normalized[item.key];
                  const x = stackCursor;
                  stackCursor += width;
                  return (
                    <rect key={item.key} x={x} y="0" width={width} height="10" fill={item.color}>
                      <title>{`${item.label}: ${width.toFixed(1)}%`}</title>
                    </rect>
                  );
                })}
              </svg>
            </div>

            <div className="space-y-3 text-xs font-mono">
              {WEIGHT_META.map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-[var(--text-secondary)] tabular-nums">
                    <span className="flex items-center gap-2">
                      <svg viewBox="0 0 8 8" className="w-2 h-2 shrink-0" aria-hidden="true">
                        <circle cx="4" cy="4" r="3.5" fill={item.color} />
                      </svg>
                      <span>{item.label}</span>
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {normalized[item.key].toFixed(1)}%
                      <span className="text-[var(--text-muted)] font-normal ml-1.5">
                        (raw {weightDraft[item.key]})
                      </span>
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={weightDraft[item.key]}
                    onChange={(e) =>
                      setWeightDraft((prev) => ({
                        ...prev,
                        [item.key]: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[var(--accent-cyan)] cursor-pointer"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)] flex-wrap">
              <button
                type="button"
                onClick={() => void handleApplyWeights()}
                className="atlas-btn-primary px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                Apply Ensemble Weights
              </button>
              {weightsFeedback && (
                <span className="text-[11px] font-mono text-[var(--status-green)]">{weightsFeedback}</span>
              )}
            </div>
          </div>
        </div>

        {/* Feature Store PSI Drift Monitor */}
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--status-green)] shrink-0" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Feature Store Drift Monitor (PSI / KS)
              </h3>
            </div>
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)]">
              <button
                type="button"
                onClick={() => setDriftFilter('ALL')}
                className={`px-2 py-0.5 text-[10px] font-mono rounded-md cursor-pointer ${
                  driftFilter === 'ALL'
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                All ({quantData.featureDrift.length})
              </button>
              <button
                type="button"
                onClick={() => setDriftFilter('ALERT_WATCH')}
                className={`px-2 py-0.5 text-[10px] font-mono rounded-md cursor-pointer ${
                  driftFilter === 'ALERT_WATCH'
                    ? 'bg-[var(--bg-elevated)] text-[var(--status-amber)] font-semibold'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Flagged ({summary.driftAlerts + summary.watchFeatures})
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] text-xs font-mono tabular-nums flex-1">
            {visibleFeatures.length === 0 ? (
              <div className="p-8 text-center text-[var(--text-muted)]">
                All monitored features are within nominal PSI bounds (&lt; 0.20).
              </div>
            ) : (
              visibleFeatures.map((f) => {
                const isAlert = f.status === 'DRIFT_ALERT';
                const isWatch = f.status === 'WATCH';
                const color = isAlert
                  ? 'var(--status-red)'
                  : isWatch
                  ? 'var(--status-amber)'
                  : 'var(--status-green)';
                const barPct = Math.min(100, Math.max(2, (f.psi / 0.35) * 100));
                return (
                  <div key={f.featureName} className="px-4 py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[var(--text-primary)] font-semibold truncate">
                          {f.featureName}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {f.plane} · KS {f.ksStat.toFixed(3)} · Mean shift {f.meanShiftSigma >= 0 ? '+' : ''}
                          {f.meanShiftSigma}σ
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold" style={{ color }}>
                          PSI {f.psi.toFixed(3)} · {f.status}
                        </div>
                        {isAlert && (
                          <div className="text-[10px] text-[var(--status-red)] flex items-center justify-end gap-1 mt-0.5">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Recalibration required</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <svg viewBox="0 0 100 6" className="w-full h-1.5 overflow-visible" aria-hidden="true">
                      <rect x="0" y="1" width="100" height="4" rx="2" fill="var(--bg-elevated)" />
                      <rect x="0" y="1" width={barPct} height="4" rx="2" fill={color} />
                      <line x1="57" y1="0" x2="57" y2="6" stroke="var(--status-red)" strokeWidth="0.9" strokeDasharray="1.5 1" />
                    </svg>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
