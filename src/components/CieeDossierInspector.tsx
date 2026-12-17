import React, { useEffect, useState } from 'react';
import { Layers, RefreshCw } from 'lucide-react';
import type { MarketAsset } from '../types/atlas';
import type { CieeConceptFamilySpec } from '../domain/ciee/families';
import type { CIEEDossier } from '../domain/ciee/dossierBuilder';
import type { ElevenStepDecisionResult } from '../domain/ciee/decisionLifecycle';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';

interface CieeDossierInspectorProps {
  selectedAsset: MarketAsset;
  timeframe?: '1M' | '5M' | '15M' | '1H' | '1D';
}

export const CieeDossierInspector: React.FC<CieeDossierInspectorProps> = ({
  selectedAsset,
  timeframe = '1H',
}) => {
  const { isAuthenticated, sessionVersion } = useAuth();
  const [loading, setLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [families, setFamilies] = useState<CieeConceptFamilySpec[]>([]);
  const [decision, setDecision] = useState<ElevenStepDecisionResult | null>(null);
  const [recentDossiers, setRecentDossiers] = useState<CIEEDossier[]>([]);

  const loadCiee = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authorizedFetch(
        `/api/ciee/dossier?symbol=${encodeURIComponent(selectedAsset.symbol)}&timeframe=${encodeURIComponent(timeframe)}`
      );
      if (res.status === 401) {
        setError('Sign in to run & inspect authenticated CIEE 11-step concept dossiers.');
        return;
      }
      const data = await safeParseJson<{
        success?: boolean;
        families?: CieeConceptFamilySpec[];
        latestDecision?: ElevenStepDecisionResult | null;
        dossiers?: CIEEDossier[];
        reason?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setError(data.reason || 'Failed to load CIEE dossier.');
        return;
      }
      if (Array.isArray(data.families)) setFamilies(data.families);
      if (data.latestDecision) setDecision(data.latestDecision);
      if (Array.isArray(data.dossiers)) setRecentDossiers(data.dossiers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach CIEE dossier service.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      void loadCiee();
    } else {
      setError('Sign in to evaluate live 15-family CIEE dossiers and 4-way utility arbitration.');
    }
  }, [selectedAsset.symbol, timeframe, isAuthenticated, sessionVersion]);

  const handleEvaluateNow = async () => {
    setEvaluating(true);
    setError(null);
    try {
      const res = await authorizedFetch('/api/ciee/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: selectedAsset.symbol, timeframe }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        decision?: ElevenStepDecisionResult;
        families?: CieeConceptFamilySpec[];
        reason?: string;
      }>(res);
      if (!res.ok || !data.success || !data.decision) {
        setError(data.reason || 'CIEE 11-step evaluation failed.');
        return;
      }
      setDecision(data.decision);
      if (Array.isArray(data.families)) setFamilies(data.families);
      setRecentDossiers((prev) => [data.decision!.dossier, ...prev.slice(0, 9)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation request error.');
    } finally {
      setEvaluating(false);
    }
  };

  const dossier = decision?.dossier ?? recentDossiers[0] ?? null;
  const utility = decision?.arbitration;

  return (
    <div className="p-5 atlas-glass-panel rounded-xl space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-cyan-500/15 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              CIEE Concept Engine, 5-State Order Block FSM &amp; 4-Way Utility Matrix
            </h3>
          </div>
          <div className="flex items-center flex-wrap gap-2 text-xs font-mono text-slate-400 tabular-nums mt-1">
            <span>Instrument: {selectedAsset.symbol}</span>
            <span aria-hidden="true">·</span>
            <span>Timeframe: {timeframe}</span>
            <span aria-hidden="true">·</span>
            <span>15 Concept Families</span>
            <span aria-hidden="true">·</span>
            <span>Execution Mode: Shadow Only</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleEvaluateNow()}
          disabled={evaluating || loading || !isAuthenticated}
          className="atlas-btn-primary px-3.5 py-2 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${evaluating ? 'animate-spin' : ''}`} />
          <span>{evaluating ? 'Evaluating 11 Steps...' : 'Run 11-Step CIEE Evaluation'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3 atlas-recessed-surface rounded-lg text-xs font-mono text-amber-300">
          {error}
        </div>
      )}

      {dossier && (
        <div className="space-y-5">
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
            <div className="p-3.5 atlas-kpi-card rounded-xl">
              <div className="text-slate-400 text-[11px]">4-Way Decision</div>
              <div
                className={`text-sm font-bold mt-0.5 ${
                  decision?.finalAction === 'BUY'
                    ? 'text-emerald-400'
                    : decision?.finalAction === 'SELL'
                    ? 'text-rose-400'
                    : 'text-amber-300'
                }`}
              >
                {decision?.finalAction ?? 'WAIT'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                {utility?.abstentionReason ?? 'Expected net utility above theta'}
              </div>
            </div>

            <div className="p-3.5 atlas-kpi-card rounded-xl">
              <div className="text-slate-400 text-[11px]">HTF Bias Multiplier</div>
              <div className="text-sm font-bold text-cyan-300 mt-0.5">
                {dossier.htfBias.htfMultiplier.toFixed(2)}x ({dossier.htfBias.htfTimeframe})
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                {dossier.htfBias.htfTrendSide} · OB {dossier.htfBias.htfOrderBlockState}
              </div>
            </div>

            <div className="p-3.5 atlas-kpi-card rounded-xl">
              <div className="text-slate-400 text-[11px]">HMM Vol Regime</div>
              <div className="text-sm font-bold text-slate-100 mt-0.5">{dossier.volBucket}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Effective Size Mult: {dossier.effectiveSizeMultiplier.toFixed(2)}x
              </div>
            </div>

            <div className="p-3.5 atlas-kpi-card rounded-xl">
              <div className="text-slate-400 text-[11px]">Detections / OB Zones</div>
              <div className="text-sm font-bold text-slate-100 mt-0.5">
                {dossier.rawDetections.length} / {dossier.orderBlocks.length}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Primary: {dossier.primarySignal?.detection.detectorId ?? 'None'}
              </div>
            </div>

            <div className="p-3.5 atlas-kpi-card rounded-xl">
              <div className="text-slate-400 text-[11px]">Dossier Audit Hash</div>
              <div className="text-xs font-semibold text-slate-200 mt-1 truncate">
                {dossier.inputHash}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">{dossier.dossierId}</div>
            </div>
          </div>

          {/* 4-Way Utility Matrix + 11-Step Trace */}
          {utility && decision && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs font-mono tabular-nums">
              <div className="p-3.5 atlas-recessed-surface rounded-lg space-y-2.5">
                <div className="text-slate-300 font-semibold border-b border-cyan-500/15 pb-2">
                  4-Way Expected Net Utility (R-Multiples · Theta = {utility.thresholdThetaR.toFixed(2)}R)
                </div>
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {(['BUY', 'SELL', 'WAIT', 'NO-TRADE'] as const).map((act) => (
                    <div
                      key={act}
                      className={`p-2.5 rounded-lg border ${
                        decision.finalAction === act
                          ? 'border-cyan-400/50 bg-cyan-500/12 text-cyan-300'
                          : 'border-cyan-500/15 bg-[#050d1e]/60 text-slate-400'
                      }`}
                    >
                      <div className="text-[11px]">{act}</div>
                      <div className="text-sm font-bold">
                        {utility.utilityByAction[act].toFixed(3)}R
                      </div>
                    </div>
                  ))}
                </div>
                <div className="text-[11px] text-slate-400">
                  Calibrated P: {utility.calibratedProbability !== null ? utility.calibratedProbability.toFixed(3) : 'null (Gated to WAIT)'} · Exec Cost: {utility.executionCostR.toFixed(3)}R · Uncertainty Penalty: {utility.uncertaintyPenaltyR.toFixed(3)}R
                </div>
              </div>

              <div className="p-3.5 atlas-recessed-surface rounded-lg space-y-2.5">
                <div className="text-slate-300 font-semibold border-b border-cyan-500/15 pb-2">
                  11-Step Decision Lifecycle Trace
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                  {decision.steps.map((s) => (
                    <div key={s.stepNumber} className="p-2 bg-[#050d1e]/70 rounded-md border border-cyan-500/15">
                      <div className="flex items-center justify-between text-[11px] gap-1">
                        <span className="text-slate-200 font-semibold truncate">
                          {s.stepNumber}. {s.step}
                        </span>
                        <span
                          className={`shrink-0 ${
                            s.status === 'PASSED'
                              ? 'text-emerald-400'
                              : s.status === 'GATED_WAIT'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                          }`}
                        >
                          {s.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 5-State Order Block FSM Table */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-2">
              5-State Order Block FSM Zones (ATR &gt;= 1.5, RVOL &gt;= 1.2, Max Retests 2)
            </div>
            {dossier.orderBlocks.length === 0 ? (
              <div className="p-3.5 atlas-recessed-surface rounded-lg text-xs font-mono text-slate-400">
                No qualified impulsive displacement Order Block zones detected inside lookback window.
              </div>
            ) : (
              <div className="overflow-x-auto atlas-recessed-surface rounded-lg">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-cyan-500/15 bg-[#050d1e] text-[11px] text-slate-400 uppercase">
                      <th className="py-2.5 px-3">Zone ID</th>
                      <th className="py-2.5 px-3">Direction</th>
                      <th className="py-2.5 px-3">FSM State</th>
                      <th className="py-2.5 px-3 text-right">Band Low / High</th>
                      <th className="py-2.5 px-3 text-right">Retests</th>
                      <th className="py-2.5 px-3 text-right">Quality Q</th>
                      <th className="py-2.5 px-3">Input Hash</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cyan-500/10">
                    {dossier.orderBlocks.slice(0, 8).map((ob) => (
                      <tr key={ob.obId} className="hover:bg-cyan-500/5 transition-colors">
                        <td className="py-2.5 px-3 text-slate-200">{ob.obId}</td>
                        <td
                          className={`py-2.5 px-3 font-semibold ${
                            ob.direction === 'BULLISH' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {ob.direction}
                        </td>
                        <td className="py-2.5 px-3 text-cyan-300">{ob.state}</td>
                        <td className="py-2.5 px-3 text-right text-slate-300">
                          {ob.zoneLow.toFixed(2)} – {ob.zoneHigh.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-300">{ob.retestTouches}</td>
                        <td className="py-2.5 px-3 text-right text-slate-200">{ob.qualityQ.toFixed(3)}</td>
                        <td className="py-2.5 px-3 text-slate-500">{ob.inputHash.slice(0, 14)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 15 CIEE Concept Families Catalog */}
      {families.length > 0 && (
        <div className="pt-2 border-t border-cyan-500/15 space-y-2">
          <div className="text-xs font-semibold text-slate-300">
            Canonical 15 CIEE Concept Families &amp; Calibration Lifecycle
          </div>
          <div className="overflow-x-auto atlas-recessed-surface rounded-lg">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-cyan-500/15 bg-[#050d1e] text-[11px] text-slate-400 uppercase">
                  <th className="py-2.5 px-3">Family ID</th>
                  <th className="py-2.5 px-3">Name</th>
                  <th className="py-2.5 px-3">Mechanism</th>
                  <th className="py-2.5 px-3">Lifecycle Stage</th>
                  <th className="py-2.5 px-3 text-right">Calibration ECE</th>
                  <th className="py-2.5 px-3 text-right">Weight Cap</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-500/10">
                {families.map((fam) => (
                  <tr key={fam.familyId} className="hover:bg-cyan-500/5 transition-colors">
                    <td className="py-2.5 px-3 text-cyan-300 font-semibold">{fam.familyId}</td>
                    <td className="py-2.5 px-3 text-slate-200">{fam.name}</td>
                    <td className="py-2.5 px-3 text-slate-400">
                      {fam.category} · {fam.description}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{fam.lifecycleStage}</td>
                    <td className="py-2.5 px-3 text-right text-slate-300">
                      {fam.eceScore !== null ? fam.eceScore.toFixed(3) : 'Uncalibrated'}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-300">
                      {fam.sizeMultiplierCap.toFixed(2)}x
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
