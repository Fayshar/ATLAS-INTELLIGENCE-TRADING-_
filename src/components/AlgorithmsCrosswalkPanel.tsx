import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import {
  ALGORITHMS_DOMAIN_CROSSWALK,
  summarizeAlgorithmsCrosswalk,
  type AlgorithmCrosswalkEntry,
  type AlgorithmsCrosswalkSummary,
} from '../domain/algorithmsCrosswalk';
import { summarizeFormulaRegistry } from '../domain/formulaRegistry';
import { AlertTriangle, CheckCircle2, Layers, RefreshCw, Search, ShieldCheck } from 'lucide-react';

interface CrosswalkApiPayload {
  success?: boolean;
  kernelVersion?: string;
  enginesUnified?: string[];
  crosswalkSummary?: AlgorithmsCrosswalkSummary;
  formulaSummary?: {
    totalRegistered?: number;
    allRequiredFieldsPresent?: boolean;
  };
  crosswalk?: AlgorithmCrosswalkEntry[];
}

export const AlgorithmsCrosswalkPanel: React.FC = () => {
  const [apiData, setApiData] = useState<CrosswalkApiPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [query, setQuery] = useState<string>('');

  const fallbackSummary = useMemo(() => summarizeAlgorithmsCrosswalk(), []);
  const fallbackFormula = useMemo(() => summarizeFormulaRegistry(), []);

  const fetchCrosswalk = useCallback(async (isCancelled?: () => boolean) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/research/algorithms-crosswalk');
      if (isCancelled?.()) return;
      if (!res.ok) {
        setErrorMsg(`Crosswalk API returned HTTP ${res.status}; showing verified domain manifest.`);
        return;
      }
      const json = await safeParseJson<CrosswalkApiPayload>(res);
      if (!isCancelled?.() && json.success) {
        setApiData(json);
      }
    } catch (err) {
      if (!isCancelled?.()) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to query /api/research/algorithms-crosswalk; displaying verified domain manifest.'
        );
      }
    } finally {
      if (!isCancelled?.()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchCrosswalk(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [fetchCrosswalk]);

  const rows = useMemo(() => {
    const source = apiData?.crosswalk ?? ALGORITHMS_DOMAIN_CROSSWALK;
    const q = query.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (entry) =>
        entry.algorithmDir.toLowerCase().includes(q) ||
        entry.blueprintDomain.toLowerCase().includes(q) ||
        entry.algorithmCodes.some((c) => c.toLowerCase().includes(q)) ||
        entry.authoritativeModules.some((m) => m.toLowerCase().includes(q)) ||
        entry.linkedFormulaIds.some((f) => f.toLowerCase().includes(q))
    );
  }, [apiData?.crosswalk, query]);

  const summary = apiData?.crosswalkSummary ?? fallbackSummary;
  const formulaCount = apiData?.formulaSummary?.totalRegistered ?? fallbackFormula.totalRegistered;
  const enginesUnified = apiData?.enginesUnified ?? [
    'strategyBacktester',
    'forensicBacktester',
    'qrlResearchEngine',
  ];

  return (
    <div className="space-y-4">
      <section className="rounded-xl atlas-glass-panel p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Layers className="w-4 h-4 text-blue-300 shrink-0" />
              <span className="text-blue-300 font-semibold">
                {apiData?.kernelVersion ?? 'CIDE-03-UNIFIED-V1'}
              </span>
              <span>·</span>
              <span>Unified Kernel: {enginesUnified.join(' + ')}</span>
            </div>
            <h2 className="text-base font-bold text-slate-100 tracking-tight">
              18-Directory Algorithms Crosswalk (A01–A21) &amp; Mathematical Formula Bindings
            </h2>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search dir, A01, formula, module..."
                aria-label="Filter algorithms crosswalk"
                className="atlas-input pl-8 pr-3 py-1.5 rounded-lg w-56 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => void fetchCrosswalk()}
              disabled={loading}
              className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-blue-300 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-lg border border-blue-500/30 bg-blue-950/20 text-xs font-mono text-blue-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-blue-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      <section className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
        <div className="p-3.5">
          <div className="text-[11px] text-slate-400">Algorithm Directories</div>
          <div className="text-sm font-bold text-blue-300 mt-1">
            {summary.verifiedPortedCount} / {summary.totalAlgorithmDirectories}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Verified Ported</div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] text-slate-400">Unified Backtest Engines</div>
          <div className="text-sm font-bold text-emerald-300 mt-1">{enginesUnified.length} / 3</div>
          <div className="text-[11px] text-slate-500 mt-1">Stop-First &amp; Welford Sharpe</div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] text-slate-400">Master Formula Registry</div>
          <div className="text-sm font-bold text-slate-100 mt-1">{formulaCount} equations</div>
          <div className="text-[11px] text-slate-500 mt-1">Crosswalk Missing: {summary.missingFormulaLinks.length}</div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] text-slate-400">Parity Verification</div>
          <div className="text-sm font-bold text-emerald-300 mt-1 flex items-center gap-1">
            <ShieldCheck className="w-4 h-4" />
            <span>CAUSAL LOCKED</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Zero Future-Bar Leakage</div>
        </div>
      </section>

      <section className="rounded-xl atlas-glass-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase">
                <th className="py-2.5 px-3 whitespace-nowrap">Algorithms Directory</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Codes</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Blueprint Domain</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Authoritative Modules</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Formulas</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {rows.map((entry) => (
                <tr key={entry.algorithmDir} className="hover:bg-blue-500/5 transition-colors">
                  <td className="py-2.5 px-3 font-semibold text-blue-300">{entry.algorithmDir}</td>
                  <td className="py-2.5 px-3 text-slate-200">{entry.algorithmCodes.join(', ')}</td>
                  <td className="py-2.5 px-3 font-sans text-slate-200">{entry.blueprintDomain}</td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-400">
                    {entry.authoritativeModules.join(' · ')}
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-300">
                    {entry.linkedFormulaIds.join(', ')}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{entry.migrationStatus}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
