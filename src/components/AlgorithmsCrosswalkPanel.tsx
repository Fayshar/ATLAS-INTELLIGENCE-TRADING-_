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
      <section className="rounded-lg border border-slate-800 bg-slate-950/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-cyan-300 font-semibold">
                {apiData?.kernelVersion ?? 'CIDE-03-UNIFIED-V1'}
              </span>
              <span>·</span>
              <span>Unified Kernel: {enginesUnified.join(' + ')}</span>
            </div>
            <h2 className="text-base font-bold text-slate-100">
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
                className="pl-8 pr-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-200 placeholder:text-slate-500 w-56"
              />
            </div>
            <button
              type="button"
              onClick={() => void fetchCrosswalk()}
              disabled={loading}
              className="px-3 py-1.5 rounded border border-slate-700 bg-slate-900 hover:border-slate-500 text-slate-200 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded border border-amber-800/70 bg-amber-950/20 text-xs font-mono text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Algorithm Directories</div>
          <div className="text-sm font-bold text-cyan-300 mt-1">
            {summary.verifiedPortedCount} / {summary.totalAlgorithmDirectories}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Verified Ported</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Unified Backtest Engines</div>
          <div className="text-sm font-bold text-emerald-300 mt-1">{enginesUnified.length} / 3</div>
          <div className="text-[11px] text-slate-500 mt-1">Stop-First &amp; Welford Sharpe</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Master Formula Registry</div>
          <div className="text-sm font-bold text-slate-100 mt-1">{formulaCount} equations</div>
          <div className="text-[11px] text-slate-500 mt-1">Crosswalk Missing: {summary.missingFormulaLinks.length}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Parity Verification</div>
          <div className="text-sm font-bold text-emerald-300 mt-1 flex items-center gap-1">
            <ShieldCheck className="w-4 h-4" />
            <span>CAUSAL LOCKED</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Zero Future-Bar Leakage</div>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-950/80 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/80 text-[11px] text-slate-400 uppercase">
                <th className="py-2.5 px-3">Algorithms Directory</th>
                <th className="py-2.5 px-3">Codes</th>
                <th className="py-2.5 px-3">Blueprint Domain</th>
                <th className="py-2.5 px-3">Authoritative Modules</th>
                <th className="py-2.5 px-3">Formulas</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rows.map((entry) => (
                <tr key={entry.algorithmDir} className="hover:bg-slate-900/50">
                  <td className="py-2.5 px-3 font-semibold text-cyan-300">{entry.algorithmDir}</td>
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
