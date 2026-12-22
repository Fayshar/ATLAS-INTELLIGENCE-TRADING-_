import React, { useState } from 'react';
import { Lock, ShieldCheck, AlertTriangle, FlaskConical } from 'lucide-react';
import type {
  L3MicroSlicePreflightResult,
  L3ReadinessChecklist,
} from '../../domain/l3SupervisedLive';
import { authorizedFetch, safeParseJson } from '../../lib/apiClient';
import { L3PreflightGateDiagram } from '../charts/AtlasSystemDiagrams';

interface L3SelfEvolutionStatus {
  enabled: boolean;
  readinessPct: number;
  lastCheckedAtUtc: string | null;
  lastPreflightVerdict: string | null;
  proposalStagedAtUtc: string | null;
  autoDriftReconciliationsCount: number;
}

interface L3SupervisedLivePanelProps {
  checklist: L3ReadinessChecklist | null;
  selfEvolution?: L3SelfEvolutionStatus;
  isAuthenticated: boolean;
  onChecklistUpdated: (next: L3ReadinessChecklist) => void;
  onStatusMessage: (msg: string) => void;
  onErrorMessage: (msg: string) => void;
  onAttemptPromotion?: () => Promise<void>;
  promotionBusy?: boolean;
}

export const L3SupervisedLivePanel: React.FC<L3SupervisedLivePanelProps> = ({
  checklist,
  selfEvolution,
  isAuthenticated,
  onChecklistUpdated,
  onStatusMessage,
  onErrorMessage,
  onAttemptPromotion,
  promotionBusy = false,
}) => {
  const [symbol, setSymbol] = useState('MES');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [providerId, setProviderId] = useState('IBKR');
  const [orderType, setOrderType] = useState<'LIMIT' | 'MARKET'>('LIMIT');
  const [postOnly, setPostOnly] = useState(true);
  const [quantity, setQuantity] = useState('1');
  const [entryPrice, setEntryPrice] = useState('50');
  const [stopPrice, setStopPrice] = useState('44');
  const [takeProfitPrice, setTakeProfitPrice] = useState('65');
  const [atr14, setAtr14] = useState('4');
  const [busyPreflight, setBusyPreflight] = useState(false);
  const [preflightResult, setPreflightResult] = useState<L3MicroSlicePreflightResult | null>(null);

  if (!checklist) {
    return null;
  }

  const handleRunPreflight = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyPreflight(true);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/l3-preflight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          side,
          providerId,
          orderType,
          postOnly,
          quantity: Number(quantity),
          entryPrice: Number(entryPrice),
          stopPrice: Number(stopPrice),
          takeProfitPrice: Number(takeProfitPrice),
          atr14: atr14.trim() ? Number(atr14) : undefined,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        checklist?: L3ReadinessChecklist;
        preflight?: L3MicroSlicePreflightResult;
      }>(res);
      if (!res.ok || !data?.preflight) {
        onErrorMessage(data?.reason ?? 'L3 dry-run preflight validation failed.');
        return;
      }
      if (data.checklist) {
        onChecklistUpdated(data.checklist);
      }
      setPreflightResult(data.preflight);
      onStatusMessage(data.preflight.summary);
    } catch (err) {
      onErrorMessage(err instanceof Error ? err.message : 'Network error running L3 preflight.');
    } finally {
      setBusyPreflight(false);
    }
  };

  return (
    <div className="atlas-glass-panel border-blue-500/30 rounded-xl overflow-hidden space-y-0">
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {checklist.liveTradingLocked ? (
              <Lock className="w-4 h-4 text-blue-300 shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <h2 className="text-sm font-semibold text-slate-100">
              L3 Supervised Live Micro-Capital Readiness &amp; Dry-Run Preflight
            </h2>
          </div>
          <p className="text-xs font-mono text-slate-400 tabular-nums">
            {checklist.passedCount}/{checklist.totalCount} total gates passed · Internal{' '}
            {checklist.internalPassedCount}/{checklist.internalTotalCount} · External locks pending:{' '}
            {checklist.externalPendingCount} · Live Env:{' '}
            <strong className={checklist.liveTradingLocked ? 'text-blue-300' : 'text-emerald-400'}>
              {checklist.liveTradingLocked ? 'LOCKED_SAFE' : 'UNLOCKED'}
            </strong>
          </p>
        </div>

        {isAuthenticated && onAttemptPromotion && (
          <button
            type="button"
            disabled={promotionBusy}
            onClick={() => void onAttemptPromotion()}
            className="px-3 py-1.5 rounded-lg atlas-glass-subnode border-blue-500/35 text-xs font-mono text-blue-200 hover:text-blue-100 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
            title="Evaluates the fail-closed POST /api/cloud/autonomy/promote gate for L3_SUPERVISED_LIVE"
          >
            {promotionBusy ? 'Evaluating L3 Gate...' : 'Check L3 Promotion Gate'}
          </button>
        )}
      </div>

      {/* Micro-Capital Envelope Summary */}
      <div className="px-5 py-3 grid grid-cols-2 md:grid-cols-5 gap-3 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] font-mono text-xs tabular-nums">
        <div>
          <div className="text-[10px] text-slate-400 uppercase">Slice Cap</div>
          <div className="text-slate-100 font-semibold">
            ${checklist.envelope.minSliceNotionalUsd}–${checklist.envelope.maxSliceNotionalUsd}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400 uppercase">Max Live Slots</div>
          <div className="text-slate-100 font-semibold">
            {checklist.envelope.maxConcurrentLivePositions} positions
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400 uppercase">Daily Loss Freeze</div>
          <div className="text-slate-100 font-semibold">
            ${checklist.envelope.maxDailyLiveLossUsd}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400 uppercase">Primary / Maker Rail</div>
          <div className="text-slate-100 font-semibold">
            {checklist.envelope.primaryRail} / {checklist.envelope.makerOnlySecondaryVenue}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400 uppercase">Stop / Friction</div>
          <div className="text-slate-100 font-semibold">
            &ge;{checklist.envelope.minStopAtrMultiple}x ATR · c/R&le;
            {(checklist.envelope.maxFrictionCostRatio * 100).toFixed(0)}%
          </div>
        </div>
      </div>

      {/* Autonomous Self-Evolution Monitor Strip */}
      {selfEvolution && (
        <div className="px-5 py-2.5 border-b border-slate-300/70 dark:border-slate-700/60 bg-blue-500/[0.06] font-mono text-[11px] flex flex-wrap items-center justify-between gap-2 tabular-nums">
          <div className="flex items-center gap-3 flex-wrap text-slate-300">
            <span className="font-semibold text-blue-300">
              Self-Evolution Loop: {selfEvolution.enabled ? 'ACTIVE_24_7' : 'PAUSED'}
            </span>
            <span>Readiness: {selfEvolution.readinessPct}%</span>
            <span>Preflight: {selfEvolution.lastPreflightVerdict ?? 'PENDING_SCAN'}</span>
            <span>Auto-Reconciled: {selfEvolution.autoDriftReconciliationsCount}</span>
          </div>
          <span className="text-slate-400">
            {selfEvolution.proposalStagedAtUtc
              ? 'Proposal auto-staged (awaiting human MFA + external unlock)'
              : 'Auto-stages pending proposal when internal & quant gates hit 100%'}
          </span>
        </div>
      )}

      {/* Three-Stage Readiness Gate Progress Diagram */}
      <L3PreflightGateDiagram checklist={checklist} />

      {/* 9-Gate Checklist */}
      <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
        {checklist.items.map((item) => (
          <div
            key={item.id}
            className="px-5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2"
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-slate-100 font-semibold">{item.title}</span>
                <span className="text-[10px] text-slate-400">
                  [{item.category.replace('_', ' ')}]
                </span>
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {item.observed} · Req: {item.required}
              </div>
              {!item.passed && (
                <div className="text-[11px] text-blue-300">{item.nextAction}</div>
              )}
            </div>
            <span
              className={`shrink-0 font-bold tabular-nums ${
                item.passed
                  ? 'text-emerald-400'
                  : item.category === 'EXTERNAL_LOCK'
                  ? 'text-blue-300'
                  : 'text-amber-300'
              }`}
            >
              {item.passed ? 'VERIFIED' : item.category === 'EXTERNAL_LOCK' ? 'LOCKED' : 'PENDING'}
            </span>
          </div>
        ))}
      </div>

      {/* Dry-Run Micro-Slice Preflight Simulator */}
      {isAuthenticated && (
        <div className="px-5 py-4 border-t border-slate-300/70 dark:border-slate-700/60 space-y-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-blue-300 shrink-0" />
            <h3 className="text-xs font-semibold text-slate-100 font-sans">
              Dry-Run L3 Micro-Slice Preflight (Zero Real Orders Dispatched)
            </h3>
          </div>

          <form
            onSubmit={(e) => void handleRunPreflight(e)}
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 text-xs font-mono items-end"
          >
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Symbol</label>
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="atlas-input w-full px-2 py-1.5"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Side</label>
              <select
                value={side}
                onChange={(e) => setSide(e.target.value === 'SELL' ? 'SELL' : 'BUY')}
                className="atlas-input w-full px-2 py-1.5"
              >
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Venue</label>
              <select
                value={providerId}
                onChange={(e) => setProviderId(e.target.value)}
                className="atlas-input w-full px-2 py-1.5"
              >
                <option value="IBKR">IBKR</option>
                <option value="BINANCE">BINANCE</option>
                <option value="ALPACA">ALPACA</option>
                <option value="OANDA">OANDA</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Type</label>
              <select
                value={orderType}
                onChange={(e) => setOrderType(e.target.value === 'MARKET' ? 'MARKET' : 'LIMIT')}
                className="atlas-input w-full px-2 py-1.5"
              >
                <option value="LIMIT">LIMIT</option>
                <option value="MARKET">MARKET</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Qty</label>
              <input
                type="number"
                step="any"
                min="0"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="atlas-input w-full px-2 py-1.5 tabular-nums"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Entry</label>
              <input
                type="number"
                step="any"
                min="0"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="atlas-input w-full px-2 py-1.5 tabular-nums"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Stop</label>
              <input
                type="number"
                step="any"
                min="0"
                value={stopPrice}
                onChange={(e) => setStopPrice(e.target.value)}
                className="atlas-input w-full px-2 py-1.5 tabular-nums"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">TP / ATR</label>
              <div className="flex gap-1">
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={takeProfitPrice}
                  onChange={(e) => setTakeProfitPrice(e.target.value)}
                  className="atlas-input w-1/2 px-1.5 py-1.5 tabular-nums"
                  title="Take Profit"
                />
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={atr14}
                  onChange={(e) => setAtr14(e.target.value)}
                  className="atlas-input w-1/2 px-1.5 py-1.5 tabular-nums"
                  title="ATR(14)"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] text-slate-400 flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={postOnly}
                  onChange={(e) => setPostOnly(e.target.checked)}
                />
                Post-Only
              </label>
              <button
                type="submit"
                disabled={busyPreflight}
                className="atlas-btn-primary px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
              >
                {busyPreflight ? 'Checking...' : 'Run Dry-Run'}
              </button>
            </div>
          </form>

          {preflightResult && (
            <div className="p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.05] space-y-2 font-mono text-xs tabular-nums">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                  <span className="font-bold text-slate-100">{preflightResult.verdict}</span>
                  <span className="text-slate-400">· executionDispatched=false</span>
                </div>
                <span className="text-[11px] text-slate-300">
                  Notional ${preflightResult.notionalUsd.toFixed(2)} · Risk $
                  {preflightResult.riskAmountUsd.toFixed(2)} · R=
                  {preflightResult.expectedRMultiple.toFixed(2)} · c/R=
                  {(preflightResult.frictionCostRatio * 100).toFixed(2)}%
                </span>
              </div>
              <div className="text-[11px] text-slate-300">{preflightResult.summary}</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px]">
                {preflightResult.envelopeChecks.map((check) => (
                  <div key={check.id} className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 truncate">{check.detail}</span>
                    <span
                      className={`font-bold shrink-0 ${
                        check.passed ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {check.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
