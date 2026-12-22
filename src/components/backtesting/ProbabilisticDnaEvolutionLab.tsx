import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Dna,
  FastForward,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { Strategy } from '../../types/atlas';
import {
  DEFAULT_CAUSAL_CONTEXT,
  GENE_BOUNDS,
  createDefaultEvolutionConfig,
  runDnaEvolutionGeneration,
  type DnaCausalContext,
  type DnaEvolutionLabState,
  type DnaGateStatus,
  type EvaluatedGenome,
  type GenerationSummary,
} from '../../domain/probabilisticDnaEvolution';
import { authorizedFetch, safeParseJson } from '../../lib/apiClient';
import { useAuth } from '../../contexts/AuthContext';

interface ProbabilisticDnaEvolutionLabProps {
  defaultAsset?: string;
  defaultStrategyType?: Strategy['type'];
  availableAssets?: string[];
  onRecordResearchAudit?: (action: string, details: string) => void;
}

const STRATEGY_TYPES: Strategy['type'][] = [
  'MOMENTUM',
  'STAT_ARB',
  'VOL_ARB',
  'MARKET_MAKING',
  'PREDICTION_ARB',
];

function verdictTone(verdict: EvaluatedGenome['verdict']): string {
  if (verdict === 'PASSED_SHADOW_GATE') {
    return 'bg-[#22C55E]/12 border-[#22C55E]/35 text-[#4ADE80]';
  }
  if (verdict === 'CAUTION_LOW_SAMPLE') {
    return 'bg-[#F59E0B]/12 border-[#F59E0B]/35 text-[#FBBF24]';
  }
  return 'bg-[#EF4444]/12 border-[#EF4444]/35 text-[#FCA5A5]';
}

function originTone(origin: EvaluatedGenome['origin']): string {
  switch (origin) {
    case 'ELITE':
      return 'bg-[#22D3EE]/12 border-[#22D3EE]/35 text-[#22D3EE]';
    case 'CROSSOVER':
      return 'bg-[#3B82F6]/15 border-[#3B82F6]/35 text-[#60A5FA]';
    case 'MUTATION':
      return 'bg-[#C9A227]/12 border-[#C9A227]/35 text-[#EAB308]';
    default:
      return 'bg-[#64748B]/15 border-[#64748B]/35 text-[#CBD5E1]';
  }
}

function gateIcon(status: DnaGateStatus) {
  if (status === 'PASS') return <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />;
  if (status === 'CAUTION') return <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />;
  return <XCircle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />;
}

const FitnessTrajectoryChart: React.FC<{ generations: GenerationSummary[] }> = ({ generations }) => {
  const w = 520;
  const h = 190;
  const padL = 42;
  const padR = 44;
  const padT = 18;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const allFits = generations.flatMap((g) => [g.bestFitness, g.medianFitness, g.worstFitness]);
  const minFit = Math.min(...allFits, 0);
  const maxFit = Math.max(...allFits, 25);
  const fitSpan = Math.max(10, maxFit - minFit);

  const maxSr0 = Math.max(...generations.map((g) => g.srStar0Benchmark), 0.15);

  const xOf = (idx: number) =>
    generations.length <= 1 ? padL + innerW / 2 : padL + (idx / (generations.length - 1)) * innerW;
  const yFit = (val: number) => padT + innerH - ((val - minFit) / fitSpan) * innerH;
  const ySr0 = (val: number) => padT + innerH - (val / maxSr0) * innerH;

  const linePts = (fn: (g: GenerationSummary) => number, yFn: (v: number) => number) =>
    generations.map((g, i) => `${xOf(i).toFixed(1)},${yFn(fn(g)).toFixed(1)}`).join(' ');

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-auto block"
      role="img"
      aria-label="Generation fitness and DSR benchmark SR star zero trajectory"
    >
      {/* Gridlines */}
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + innerH * t;
        const label = (maxFit - fitSpan * t).toFixed(0);
        return (
          <g key={t}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="rgba(148,163,184,0.12)"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={y + 3}
              textAnchor="end"
              fill="#5F7085"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {label}
            </text>
          </g>
        );
      })}

      {/* Median fitness */}
      <polyline
        points={linePts((g) => g.medianFitness, yFit)}
        fill="none"
        stroke="#3B82F6"
        strokeWidth="1.5"
        strokeDasharray="4 3"
      />

      {/* Best fitness */}
      <polyline
        points={linePts((g) => g.bestFitness, yFit)}
        fill="none"
        stroke="#22C55E"
        strokeWidth="2.2"
      />

      {/* Rising DSR multiple-testing hurdle SR*0 (right axis) */}
      <polyline
        points={linePts((g) => g.srStar0Benchmark, ySr0)}
        fill="none"
        stroke="#F59E0B"
        strokeWidth="1.75"
      />

      {generations.map((g, i) => (
        <g key={g.generation}>
          <circle cx={xOf(i)} cy={yFit(g.bestFitness)} r="3.2" fill="#22C55E" />
          <circle cx={xOf(i)} cy={ySr0(g.srStar0Benchmark)} r="2.6" fill="#F59E0B" />
          <text
            x={xOf(i)}
            y={h - 9}
            textAnchor="middle"
            fill="#93A4B8"
            fontSize="9"
            fontFamily="JetBrains Mono, monospace"
          >
            G{g.generation}
          </text>
        </g>
      ))}

      {/* Right axis label for SR*0 */}
      <text
        x={w - padR + 6}
        y={padT + 4}
        fill="#F59E0B"
        fontSize="8.5"
        fontFamily="JetBrains Mono, monospace"
      >
        {maxSr0.toFixed(2)}
      </text>
      <text
        x={w - padR + 6}
        y={padT + innerH + 2}
        fill="#F59E0B"
        fontSize="8.5"
        fontFamily="JetBrains Mono, monospace"
      >
        0.00
      </text>
    </svg>
  );
};

const DsrPboQuadrantChart: React.FC<{
  genomes: EvaluatedGenome[];
  dsrThreshold: number;
  pboThreshold: number;
  selectedGenomeId: string | null;
  onSelectGenome: (id: string) => void;
}> = ({ genomes, dsrThreshold, pboThreshold, selectedGenomeId, onSelectGenome }) => {
  const w = 440;
  const h = 190;
  const padL = 40;
  const padR = 16;
  const padT = 14;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const xOf = (pbo: number) => padL + Math.max(0, Math.min(1, pbo)) * innerW;
  const yOf = (dsr: number) => padT + innerH - Math.max(0, Math.min(1, dsr)) * innerH;

  const safeW = xOf(pboThreshold) - padL;
  const safeH = yOf(dsrThreshold) - padT;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-auto block"
      role="img"
      aria-label="DSR probability versus CSCV PBO overfit quadrant"
    >
      {/* Safe gate quadrant shading (low PBO, high DSR) */}
      <rect
        x={padL}
        y={padT}
        width={Math.max(0, safeW)}
        height={Math.max(0, safeH)}
        fill="#22C55E"
        fillOpacity="0.09"
      />

      {/* Threshold crosshairs */}
      <line
        x1={xOf(pboThreshold)}
        y1={padT}
        x2={xOf(pboThreshold)}
        y2={padT + innerH}
        stroke="#EF4444"
        strokeWidth="1"
        strokeDasharray="4 3"
        opacity="0.65"
      />
      <line
        x1={padL}
        y1={yOf(dsrThreshold)}
        x2={w - padR}
        y2={yOf(dsrThreshold)}
        stroke="#22D3EE"
        strokeWidth="1"
        strokeDasharray="4 3"
        opacity="0.7"
      />

      {/* Outer axes */}
      <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} stroke="rgba(148,163,184,0.28)" />
      <line
        x1={padL}
        y1={padT + innerH}
        x2={w - padR}
        y2={padT + innerH}
        stroke="rgba(148,163,184,0.28)"
      />

      <text
        x={padL + 6}
        y={padT + 11}
        fill="#4ADE80"
        fontSize="8.5"
        fontFamily="JetBrains Mono, monospace"
      >
        PASS ZONE (PBO&lt;{(pboThreshold * 100).toFixed(0)}%, DSR≥{(dsrThreshold * 100).toFixed(0)}%)
      </text>

      {/* Axis labels */}
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <text
          key={`x-${t}`}
          x={xOf(t)}
          y={h - 9}
          textAnchor="middle"
          fill="#5F7085"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
        >
          {(t * 100).toFixed(0)}%
        </text>
      ))}
      {[0, 0.5, 1].map((t) => (
        <text
          key={`y-${t}`}
          x={padL - 5}
          y={yOf(t) + 3}
          textAnchor="end"
          fill="#5F7085"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
        >
          {(t * 100).toFixed(0)}%
        </text>
      ))}

      {/* Genome points */}
      {genomes.map((g) => {
        const cx = xOf(g.metrics.cscvPbo);
        const cy = yOf(g.metrics.dsrProbability);
        const isSel = g.genomeId === selectedGenomeId;
        const fill =
          g.verdict === 'PASSED_SHADOW_GATE'
            ? '#22C55E'
            : g.verdict === 'CAUTION_LOW_SAMPLE'
            ? '#F59E0B'
            : '#EF4444';
        return (
          <g
            key={g.genomeId}
            onClick={() => onSelectGenome(g.genomeId)}
            className="cursor-pointer"
          >
            {isSel && (
              <circle cx={cx} cy={cy} r="9" fill="none" stroke="#22D3EE" strokeWidth="1.75" />
            )}
            <circle cx={cx} cy={cy} r="5.2" fill={fill} fillOpacity="0.9" stroke="#070B12" strokeWidth="1" />
            <text
              x={cx + 7}
              y={cy + 3}
              fill={isSel ? '#E6EDF7' : '#93A4B8'}
              fontSize="8"
              fontFamily="JetBrains Mono, monospace"
            >
              {g.genomeId.split('-')[1] ?? g.genomeId}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const AlleleMeter: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
}> = ({ label, value, min, max, unit = '' }) => {
  const pct = Math.max(2, Math.min(100, ((value - min) / Math.max(1e-6, max - min)) * 100));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] font-mono">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="text-[var(--text-primary)] tabular-nums font-semibold">
          {value}
          {unit}
        </span>
      </div>
      <svg width="100%" height="5" className="block rounded overflow-hidden">
        <rect x="0" y="0" width="100%" height="5" rx="2.5" fill="rgba(148,163,184,0.16)" />
        <rect x="0" y="0" width={`${pct}%`} height="5" rx="2.5" fill="#22D3EE" />
      </svg>
    </div>
  );
};

export const ProbabilisticDnaEvolutionLab: React.FC<ProbabilisticDnaEvolutionLabProps> = ({
  defaultAsset = 'BTC/USD',
  defaultStrategyType = 'MOMENTUM',
  availableAssets = ['BTC/USD', 'ETH/USD', 'SOL/USD', 'EUR/USD', 'NVDA', 'SPY', 'GOLD'],
  onRecordResearchAudit,
}) => {
  const { isAuthenticated } = useAuth();
  const [asset, setAsset] = useState(defaultAsset);
  const [strategyType, setStrategyType] = useState<Strategy['type']>(defaultStrategyType);
  const [populationSize, setPopulationSize] = useState(8);
  const [mutationRate, setMutationRate] = useState(0.35);
  const [strictInstitutional, setStrictInstitutional] = useState(false);

  const [labState, setLabState] = useState<DnaEvolutionLabState | null>(null);
  const [causalContext, setCausalContext] = useState<DnaCausalContext>(DEFAULT_CAUSAL_CONTEXT);
  const [availableDatasets, setAvailableDatasets] = useState<string[]>([]);
  const [originLabel, setOriginLabel] = useState<'SERVER_LEDGER' | 'LOCAL_SHADOW_SANDBOX'>('LOCAL_SHADOW_SANDBOX');
  const [activeGenIndex, setActiveGenIndex] = useState<number>(0);
  const [selectedGenomeId, setSelectedGenomeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const dsrMinThreshold = strictInstitutional ? 0.95 : 0.7;

  const hydrateFromServer = useCallback(async () => {
    try {
      const res = await fetch('/api/strategy/evolution');
      const json = await safeParseJson<{
        success?: boolean;
        state?: DnaEvolutionLabState | null;
        causalContext?: DnaCausalContext;
        availableDatasetSymbols?: string[];
      }>(res);
      if (res.ok && json?.success) {
        if (json.causalContext) setCausalContext(json.causalContext);
        if (json.availableDatasetSymbols) setAvailableDatasets(json.availableDatasetSymbols);
        if (json.state) {
          setLabState(json.state);
          setOriginLabel('SERVER_LEDGER');
          const lastIdx = Math.max(0, json.state.generations.length - 1);
          setActiveGenIndex(lastIdx);
          setSelectedGenomeId(json.state.generations[lastIdx]?.championGenomeId ?? null);
          return;
        }
      }
    } catch {
      // Honest offline fallback handled in step
    }
  }, []);

  useEffect(() => {
    void hydrateFromServer();
  }, [hydrateFromServer]);

  const runSteps = useCallback(
    async (steps: number, forceFresh = false) => {
      setBusy(true);
      setStatusNote(null);
      const resetIfConfigChanged =
        forceFresh ||
        Boolean(
          labState &&
            (labState.config.asset.toUpperCase() !== asset.toUpperCase() ||
              labState.config.strategyType !== strategyType)
        );

      try {
        if (isAuthenticated) {
          const res = await authorizedFetch('/api/strategy/evolution/step', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              steps,
              asset,
              strategyType,
              populationSize,
              mutationRate,
              dsrMinThreshold,
              pboMaxThreshold: 0.5,
              resetIfConfigChanged,
            }),
          });
          const json = await safeParseJson<{
            success?: boolean;
            state?: DnaEvolutionLabState;
            usedHistoricalDataset?: boolean;
          }>(res);
          if (res.ok && json?.state) {
            setLabState(json.state);
            setOriginLabel('SERVER_LEDGER');
            const lastIdx = json.state.generations.length - 1;
            setActiveGenIndex(lastIdx);
            setSelectedGenomeId(json.state.generations[lastIdx]?.championGenomeId ?? null);
            setStatusNote(
              `Ran ${steps} shadow generation(s) on server ledger (${
                json.usedHistoricalDataset ? 'persisted historical OHLCV' : 'synthetic series'
              }).`
            );
            onRecordResearchAudit?.(
              'DNA_EVOLUTION_SHADOW_STEP',
              `Gen ${json.state.generations[lastIdx].generation} · K=${json.state.cumulativeTrialsK} · SHADOW_ONLY`
            );
            return;
          }
        }

        // Pure-domain local shadow sandbox fallback (identical math, zero live effects)
        let current: DnaEvolutionLabState | null = resetIfConfigChanged ? null : labState;
        const cfg = createDefaultEvolutionConfig({
          asset,
          strategyType,
          populationSize,
          mutationRate,
          dsrMinThreshold,
          pboMaxThreshold: 0.5,
          seed: resetIfConfigChanged ? 20261222 : labState?.config.seed ?? 20261222,
        });
        for (let i = 0; i < steps; i++) {
          current = runDnaEvolutionGeneration({
            prevState: current,
            configOverrides: i === 0 ? cfg : undefined,
            causalContext,
            nowIso: new Date().toISOString(),
          });
        }
        setLabState(current!);
        setOriginLabel('LOCAL_SHADOW_SANDBOX');
        const lastIdx = current!.generations.length - 1;
        setActiveGenIndex(lastIdx);
        setSelectedGenomeId(current!.generations[lastIdx]?.championGenomeId ?? null);
        setStatusNote(
          isAuthenticated
            ? 'Server step unavailable — executed identically in local pure-domain shadow sandbox.'
            : 'Read-only guest mode — executed identically in local pure-domain shadow sandbox (sign in to audit on server ledger).'
        );
      } finally {
        setBusy(false);
      }
    },
    [asset, strategyType, populationSize, mutationRate, dsrMinThreshold, isAuthenticated, labState, causalContext, onRecordResearchAudit]
  );

  const handleReset = useCallback(async () => {
    setBusy(true);
    try {
      if (isAuthenticated) {
        await authorizedFetch('/api/strategy/evolution/reset', { method: 'POST' });
      }
      setLabState(null);
      setActiveGenIndex(0);
      setSelectedGenomeId(null);
      setStatusNote('Shadow evolution lab reset to Generation 0.');
    } finally {
      setBusy(false);
    }
  }, [isAuthenticated]);

  const activeGen = useMemo(() => {
    if (!labState || labState.generations.length === 0) return null;
    return labState.generations[Math.min(activeGenIndex, labState.generations.length - 1)];
  }, [labState, activeGenIndex]);

  const selectedGenome = useMemo(() => {
    if (!activeGen) return null;
    return (
      activeGen.genomes.find((g) => g.genomeId === selectedGenomeId) ??
      activeGen.genomes[0] ??
      null
    );
  }, [activeGen, selectedGenomeId]);

  const assetChoices = useMemo(
    () => Array.from(new Set([...availableDatasets, ...availableAssets])),
    [availableDatasets, availableAssets]
  );

  return (
    <div className="space-y-4">
      {/* Hard-Locked Shadow-Only Governance Banner */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-[8px] border border-[#22D3EE]/35 bg-[#22D3EE]/12 text-[#22D3EE] flex items-center justify-center shrink-0">
            <Dna className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)] tracking-tight">
                Probabilistic DNA Evolution Lab
              </h3>
              <span className="text-[10px] font-mono uppercase tracking-[0.06em] px-2 py-0.5 rounded border border-[#22C55E]/35 bg-[#22C55E]/10 text-[#4ADE80] inline-flex items-center gap-1">
                <Lock className="w-2.5 h-2.5" />
                SHADOW_ONLY
              </span>
              <span className="text-[10px] font-mono uppercase tracking-[0.06em] px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)]">
                {originLabel}
              </span>
            </div>
            <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5">
              Mutates bounded strategy chromosomes against live Purged Walk-Forward, cumulative-trial DSR, CSCV PBO, PSI drift, Block Bootstrap CI, and Causal Scorecard gates. Zero live promotion or execution permissions.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[10.5px] font-mono text-[#22C55E] shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Risk Guardian Firewall Active</span>
        </div>
      </div>

      {/* Interactive Control Deck */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <label className="space-y-1">
            <span className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)] block">
              Instrument
            </span>
            <select
              value={asset}
              onChange={(e) => setAsset(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[12px] font-mono text-[var(--text-primary)]"
            >
              {assetChoices.map((sym) => (
                <option key={sym} value={sym}>
                  {sym} {availableDatasets.includes(sym) ? '(OHLCV)' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)] block">
              Archetype
            </span>
            <select
              value={strategyType}
              onChange={(e) => setStrategyType(e.target.value as Strategy['type'])}
              className="w-full px-2.5 py-1.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[12px] font-mono text-[var(--text-primary)]"
            >
              {STRATEGY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)] flex justify-between">
              <span>Population</span>
              <span className="font-mono text-[var(--text-primary)]">{populationSize}</span>
            </span>
            <input
              type="range"
              min={6}
              max={14}
              step={2}
              value={populationSize}
              onChange={(e) => setPopulationSize(Number(e.target.value))}
              className="w-full accent-[#22D3EE]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)] flex justify-between">
              <span>Mutation σ</span>
              <span className="font-mono text-[var(--text-primary)]">{(mutationRate * 100).toFixed(0)}%</span>
            </span>
            <input
              type="range"
              min={0.1}
              max={0.8}
              step={0.05}
              value={mutationRate}
              onChange={(e) => setMutationRate(Number(e.target.value))}
              className="w-full accent-[#22D3EE]"
            />
          </label>

          <div className="space-y-1">
            <span className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)] block">
              DSR Gate Strictness
            </span>
            <button
              type="button"
              onClick={() => setStrictInstitutional((p) => !p)}
              className={`w-full px-2.5 py-1.5 rounded-[7px] border text-[11.5px] font-mono font-semibold transition-colors ${
                strictInstitutional
                  ? 'border-[#C9A227]/50 bg-[#C9A227]/15 text-[#FDE047]'
                  : 'border-[#3B82F6]/40 bg-[#3B82F6]/12 text-[#93C5FD]'
              }`}
            >
              {strictInstitutional ? 'STRICT (DSR ≥ 95%)' : 'SHADOW (DSR ≥ 70%)'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-subtle)]/70">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runSteps(1, !labState)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] border border-[#22D3EE]/50 bg-[#22D3EE]/15 hover:bg-[#22D3EE]/25 text-[#22D3EE] text-[12px] font-semibold transition-colors disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{labState ? 'Evolve +1 Gen' : 'Seed & Run Gen 0'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runSteps(3, !labState)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] border border-[#3B82F6]/40 bg-[#3B82F6]/12 hover:bg-[#3B82F6]/22 text-[#93C5FD] text-[12px] font-medium transition-colors disabled:opacity-50"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>Run 3 Gens</span>
            </button>
            <button
              type="button"
              disabled={busy || !labState}
              onClick={() => void handleReset()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] text-[12px] disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          {statusNote && (
            <span className="text-[11px] font-mono text-[var(--text-secondary)]">
              {statusNote}
            </span>
          )}
        </div>
      </div>

      {/* Empty State Prompt */}
      {!labState || !activeGen ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-shell)]/60 p-8 text-center space-y-2">
          <Dna className="w-8 h-8 text-[#22D3EE] mx-auto opacity-80" />
          <div className="text-[14px] font-semibold text-[var(--text-primary)]">
            No evolution generations executed yet
          </div>
          <p className="text-[12px] text-[var(--text-secondary)] max-w-lg mx-auto">
            Click <span className="font-mono text-[#22D3EE]">Seed &amp; Run Gen 0</span> to spawn an initial population, run every chromosome through ATLAS&apos;s real backtester and anti-overfit gates, and watch cumulative trial penalty <span className="font-mono text-[#F59E0B]">SR*₀</span> tighten as generations evolve.
          </p>
          <div className="text-[11px] font-mono text-[var(--text-muted)] pt-1">
            Live Causal Context: {causalContext.status} · Closed Fills {causalContext.closedFillsCount}/{causalContext.requiredOosSample} · ECE {causalContext.bestEce.toFixed(4)}
          </div>
        </div>
      ) : (
        <>
          {/* 4-Card Telemetry Strip */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3">
              <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Generation / Trials K
              </div>
              <div className="text-[21px] font-semibold tabular-nums text-[var(--text-primary)] mt-1">
                G{activeGen.generation} <span className="text-[13px] font-mono text-[#22D3EE]">· K={activeGen.cumulativeTrialsK}</span>
              </div>
              <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
                {labState.dataSourceLabel === 'PERSISTED_HISTORICAL_OHLCV'
                  ? 'HISTORICAL OHLCV'
                  : 'SYNTHETIC SERIES'}
              </div>
            </div>

            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3">
              <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                DSR Hurdle (SR*₀)
              </div>
              <div className="text-[21px] font-semibold tabular-nums text-[#F59E0B] mt-1">
                {activeGen.srStar0Benchmark.toFixed(3)}
              </div>
              <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
                Trial Var σ²={activeGen.trialSharpeVariance.toFixed(4)}
              </div>
            </div>

            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3">
              <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Best DSR / Lowest PBO
              </div>
              <div className="text-[21px] font-semibold tabular-nums text-[var(--text-primary)] mt-1">
                <span className={activeGen.bestDsr >= labState.config.dsrMinThreshold ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                  {(activeGen.bestDsr * 100).toFixed(1)}%
                </span>
                <span className="text-[var(--text-muted)] mx-1.5 text-[14px]">/</span>
                <span className={activeGen.bestPbo < labState.config.pboMaxThreshold ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                  {(activeGen.bestPbo * 100).toFixed(0)}%
                </span>
              </div>
              <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
                Req DSR≥{(labState.config.dsrMinThreshold * 100).toFixed(0)}% · PBO&lt;50%
              </div>
            </div>

            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3">
              <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Gate Survival
              </div>
              <div className="text-[21px] font-semibold tabular-nums mt-1 flex items-baseline gap-2">
                <span className="text-[#22C55E]">{activeGen.passedCount}P</span>
                <span className="text-[#F59E0B] text-[15px]">{activeGen.cautionCount}C</span>
                <span className="text-[#EF4444] text-[15px]">{activeGen.rejectedCount}R</span>
              </div>
              <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
                Causal: {labState.causalContext.status}
              </div>
            </div>
          </div>

          {/* Generation History Selector Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {labState.generations.map((g, idx) => (
              <button
                key={g.generation}
                type="button"
                onClick={() => {
                  setActiveGenIndex(idx);
                  setSelectedGenomeId(g.championGenomeId);
                }}
                className={`px-2.5 py-1 rounded-[6px] border text-[11px] font-mono whitespace-nowrap transition-colors ${
                  idx === activeGenIndex
                    ? 'border-[#22D3EE]/50 bg-[#22D3EE]/12 text-[#22D3EE] font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                G{g.generation} · Fit {g.bestFitness.toFixed(1)} · {g.passedCount}/{g.populationSize}
              </button>
            ))}
          </div>

          {/* Dual Analytical Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[12.5px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#22C55E]" />
                  <span>Fitness vs Multiple-Testing Hurdle (SR*₀)</span>
                </div>
                <div className="flex items-center gap-3 text-[10px] font-mono text-[var(--text-muted)]">
                  <span className="text-[#22C55E]">● Best Fit</span>
                  <span className="text-[#3B82F6]">-- Median</span>
                  <span className="text-[#F59E0B]">● SR*₀</span>
                </div>
              </div>
              <FitnessTrajectoryChart generations={labState.generations} />
            </div>

            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[12.5px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#22D3EE]" />
                  <span>G{activeGen.generation} Overfit Quadrant (DSR vs PBO)</span>
                </div>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  Click dot to inspect DNA
                </span>
              </div>
              <DsrPboQuadrantChart
                genomes={activeGen.genomes}
                dsrThreshold={labState.config.dsrMinThreshold}
                pboThreshold={labState.config.pboMaxThreshold}
                selectedGenomeId={selectedGenome?.genomeId ?? null}
                onSelectGenome={(id) => setSelectedGenomeId(id)}
              />
            </div>
          </div>

          {/* Competition Ledger Table + Right Genome Inspector */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
            <div className="xl:col-span-7 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  G{activeGen.generation} Population Competition ({activeGen.populationSize} genomes)
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  Click row for 6-gate audit
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] font-mono">
                  <thead className="bg-[var(--bg-shell)] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">Genome</th>
                      <th className="text-left px-2 py-2 font-medium">Origin</th>
                      <th className="text-right px-2 py-2 font-medium">OOS SR</th>
                      <th className="text-right px-2 py-2 font-medium">DSR</th>
                      <th className="text-right px-2 py-2 font-medium">PBO</th>
                      <th className="text-right px-2 py-2 font-medium">Fitness</th>
                      <th className="text-center px-3 py-2 font-medium">Gate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]/60">
                    {activeGen.genomes.map((g) => {
                      const isSel = g.genomeId === selectedGenome?.genomeId;
                      return (
                        <tr
                          key={g.genomeId}
                          onClick={() => setSelectedGenomeId(g.genomeId)}
                          className={`cursor-pointer transition-colors ${
                            isSel
                              ? 'bg-[#22D3EE]/10'
                              : 'hover:bg-[var(--bg-elevated)]/80'
                          }`}
                        >
                          <td className="px-3 py-2 text-[var(--text-primary)] font-semibold whitespace-nowrap">
                            {g.genomeId}
                            {g.parentIds.length > 0 && (
                              <span className="block text-[9.5px] font-normal text-[var(--text-muted)]">
                                ← {g.parentIds.join(' × ')}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded border text-[9px] uppercase ${originTone(g.origin)}`}>
                              {g.origin}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums text-[var(--text-primary)]">
                            {g.metrics.outOfSampleSharpe.toFixed(2)}
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">
                            <span className={g.metrics.dsrProbability >= labState.config.dsrMinThreshold ? 'text-[#4ADE80]' : 'text-[#FCA5A5]'}>
                              {(g.metrics.dsrProbability * 100).toFixed(1)}%
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">
                            <span className={g.metrics.cscvPbo < labState.config.pboMaxThreshold ? 'text-[#4ADE80]' : 'text-[#FCA5A5]'}>
                              {(g.metrics.cscvPbo * 100).toFixed(0)}%
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums font-semibold text-[#22D3EE]">
                            {g.metrics.probabilisticFitness.toFixed(1)}
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded border text-[9px] uppercase ${verdictTone(g.verdict)}`}>
                              {g.verdict === 'PASSED_SHADOW_GATE'
                                ? 'PASS'
                                : g.verdict === 'CAUTION_LOW_SAMPLE'
                                ? 'CAUTION'
                                : 'FAIL'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Selected Genome Inspector */}
            {selectedGenome && (
              <div className="xl:col-span-5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[14px] font-semibold font-mono text-[var(--text-primary)]">
                        {selectedGenome.genomeId}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono uppercase ${verdictTone(selectedGenome.verdict)}`}>
                        {selectedGenome.verdict}
                      </span>
                    </div>
                    <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
                      SHA256 {selectedGenome.fingerprintSha256} · {selectedGenome.parentIds.length > 0 ? `Parents: ${selectedGenome.parentIds.join(' × ')}` : 'Anchor Seed'}
                    </div>
                  </div>
                </div>

                {/* Chromosome Alleles */}
                <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-2.5 space-y-2">
                  <div className="text-[10px] font-mono uppercase tracking-[0.06em] text-[#22D3EE]">
                    Chromosome Alleles (Bounded)
                  </div>
                  <AlleleMeter
                    label="Lookback Window"
                    value={selectedGenome.genes.lookbackDays}
                    min={GENE_BOUNDS.lookbackDays.min}
                    max={GENE_BOUNDS.lookbackDays.max}
                    unit="d"
                  />
                  <AlleleMeter
                    label="Stop Loss"
                    value={selectedGenome.genes.stopLossBps}
                    min={GENE_BOUNDS.stopLossBps.min}
                    max={GENE_BOUNDS.stopLossBps.max}
                    unit=" bps"
                  />
                  <AlleleMeter
                    label="Take Profit"
                    value={selectedGenome.genes.takeProfitBps}
                    min={GENE_BOUNDS.takeProfitBps.min}
                    max={GENE_BOUNDS.takeProfitBps.max}
                    unit=" bps"
                  />
                  <AlleleMeter
                    label="Max Leverage"
                    value={selectedGenome.genes.maxLeverage}
                    min={GENE_BOUNDS.maxLeverage.min}
                    max={GENE_BOUNDS.maxLeverage.max}
                    unit="x"
                  />
                  <AlleleMeter
                    label="Kelly Fraction"
                    value={selectedGenome.genes.kellyMultiplier}
                    min={GENE_BOUNDS.kellyMultiplier.min}
                    max={GENE_BOUNDS.kellyMultiplier.max}
                  />
                </div>

                {/* 6-Gate Statistical Matrix */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    6-Gate Statistical Verification
                  </div>
                  {selectedGenome.gates.map((gate) => (
                    <div
                      key={gate.gateId}
                      className="rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/60 px-2.5 py-1.5 flex items-start gap-2"
                    >
                      <div className="mt-0.5">{gateIcon(gate.status)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                          <span className="text-[var(--text-primary)] font-semibold truncate">
                            {gate.label}
                          </span>
                          <span className="text-[var(--text-secondary)] shrink-0">
                            {gate.observed}
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] leading-snug mt-0.5">
                          Req: {gate.threshold} · {gate.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-[7px] border border-[#22C55E]/25 bg-[#22C55E]/8 px-2.5 py-1.5 text-[10px] font-mono text-[var(--text-secondary)] flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-[#22C55E] shrink-0" />
                  <span>
                    SHADOW_RESEARCH_ONLY · Live promotion blocked; requires Risk Guardian + empirical OOS review.
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
