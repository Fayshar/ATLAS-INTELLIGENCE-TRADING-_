import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Lock,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { authorizedFetch, safeParseJson } from '../../lib/apiClient';
import { formatUgx, formatUsd } from '../../lib/formatters';
import {
  DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
  type AnnualProfitTargetProjection,
  type AtrRatchetLockProjection,
  type CashTransactionChannel,
  type CashTransactionCurrency,
  type CashTransactionRecord,
  type CashTransactionType,
  type FinancialPeriodFilter,
  type MasterScreenObjectiveConfig,
  type MccCommandType,
  type TrailLockMode,
} from '../../domain/mccTelemetry';

const PERIOD_OPTIONS: Array<{ id: FinancialPeriodFilter; label: string }> = [
  { id: 'MINUTE', label: '1m' },
  { id: 'HOUR', label: '1h' },
  { id: 'DAY', label: '1D' },
  { id: 'WEEK', label: '1W' },
  { id: 'MONTH', label: '1M' },
  { id: 'YEAR', label: '1Y' },
  { id: 'ALL_TIME', label: 'All' },
  { id: 'CUSTOM', label: 'Custom' },
];

interface FinancialTreasuryPanelProps {
  isAuthenticated: boolean;
  onOpenAuth: () => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  projection: any;
  period: FinancialPeriodFilter;
  onPeriodChange: (p: FinancialPeriodFilter) => void;
  accountScope: string;
  onAccountScopeChange: (s: string) => void;
  customFromUtc: string;
  onCustomFromUtcChange: (v: string) => void;
  customToUtc: string;
  onCustomToUtcChange: (v: string) => void;
  onDispatchCommand: (type: MccCommandType, payload?: Record<string, unknown>) => Promise<unknown>;
  onRefreshProjection: () => Promise<void>;
}

export const FinancialTreasuryPanel: React.FC<FinancialTreasuryPanelProps> = ({
  isAuthenticated,
  onOpenAuth,
  projection,
  period,
  onPeriodChange,
  accountScope,
  onAccountScopeChange,
  customFromUtc,
  onCustomFromUtcChange,
  customToUtc,
  onCustomToUtcChange,
  onDispatchCommand,
  onRefreshProjection,
}) => {
  const ledger = projection?.financialLedger;
  const fin = ledger?.consolidated;
  const cashLedger = ledger?.cashLedger;
  const masterCfg: MasterScreenObjectiveConfig =
    projection?.masterScreenConfig ?? DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG;
  const annualObj = projection?.annualProfitObjective as Partial<AnnualProfitTargetProjection> | undefined;
  const ratchet = projection?.atrRatchetLock as AtrRatchetLockProjection | undefined;

  const [targetMinInput, setTargetMinInput] = useState<string>('0.01');
  const [targetStretchInput, setTargetStretchInput] = useState<string>('0.02');
  const [targetDirty, setTargetDirty] = useState<boolean>(false);

  const [cashType, setCashType] = useState<CashTransactionType>('DEPOSIT');
  const [cashCurrency, setCashCurrency] = useState<CashTransactionCurrency>('USD');
  const [cashAmount, setCashAmount] = useState<string>('25000');
  const [cashChannel, setCashChannel] = useState<CashTransactionChannel>('BANK_WIRE');
  const [cashNote, setCashNote] = useState<string>('');
  const [cashSubmitting, setCashSubmitting] = useState<boolean>(false);
  const [cashFeedback, setCashFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const cfg = projection?.masterScreenConfig as MasterScreenObjectiveConfig | undefined;
    if (cfg && !targetDirty) {
      setTargetMinInput(
        String(
          cfg.minTargetUsdPerMinute ??
            Number(((cfg.minAnnualTargetUsd ?? 5256) / 525_600).toFixed(4))
        )
      );
      setTargetStretchInput(
        String(
          cfg.stretchTargetUsdPerMinute ??
            Number(((cfg.stretchAnnualTargetUsd ?? 10512) / 525_600).toFixed(4))
        )
      );
    }
  }, [projection?.masterScreenConfig, targetDirty]);

  const handleSubmitCashTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    const parsedAmount = Number(cashAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setCashFeedback({
        kind: 'error',
        message: 'Enter a valid positive amount before submitting.',
      });
      return;
    }

    setCashSubmitting(true);
    setCashFeedback(null);
    const idempotencyKey = `UI-CASH-${cashType}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      const res = await authorizedFetch('/api/mcc/cash/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: cashType,
          currency: cashCurrency,
          amount: parsedAmount,
          channel: cashChannel,
          referenceNote: cashNote.trim(),
          idempotencyKey,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        transaction?: CashTransactionRecord;
        reason?: string;
      }>(res);

      if (!res.ok || !data.success || !data.transaction) {
        setCashFeedback({
          kind: 'error',
          message: data.reason || 'Cash transaction declined by treasury risk check.',
        });
        return;
      }

      setCashFeedback({
        kind: 'success',
        message: `${data.transaction.type === 'DEPOSIT' ? 'Added Cash' : 'Cashed Out'} ${formatUsd(data.transaction.amountUsd)} (${formatUgx(data.transaction.amountUgx)}) · Ref ${data.transaction.transactionId}`,
      });
      setCashNote('');
      await onRefreshProjection();
    } catch (err) {
      setCashFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to reach treasury settlement service.',
      });
    } finally {
      setCashSubmitting(false);
    }
  };

  return (
    <section className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-100">
            Authoritative Financial Ledger &amp; Dual-Currency Cash Treasury (USD + UGX)
          </h3>
          <p className="text-xs font-mono text-slate-400 mt-0.5">
            {ledger
              ? `FX Rate: 1 USD = ${ledger.fxUsdUgxRate.toLocaleString()} UGX (${ledger.fxRateSource}) · Recon: ${fin?.reconciliationStatus}`
              : 'Server-computed dual-currency accounting (USD + UGX) · Zero frontend balance synthesis'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <div className="flex items-center gap-0.5 p-0.5 atlas-segmented-group rounded-lg flex-wrap">
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onPeriodChange(p.id)}
                className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  period === p.id
                    ? 'bg-blue-500/18 border border-blue-500/35 text-blue-200 font-semibold'
                    : 'border border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <select
            value={accountScope}
            onChange={(e) => onAccountScopeChange(e.target.value)}
            aria-label="Financial Account Scope"
            className="px-2.5 py-1 rounded-lg atlas-input"
          >
            <option value="ALL_ACCOUNTS">All Accounts (Consolidated)</option>
            <option value="PAPER-CORE-01">PAPER-CORE-01</option>
            <option value="SHADOW-MIRROR-01">SHADOW-MIRROR-01</option>
          </select>
        </div>
      </div>

      {period === 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
          <label className="flex items-center gap-2 text-slate-400">
            <span>From (UTC):</span>
            <input
              type="datetime-local"
              value={customFromUtc}
              onChange={(e) => onCustomFromUtcChange(e.target.value)}
              className="px-2 py-1 rounded-lg atlas-input"
            />
          </label>
          <label className="flex items-center gap-2 text-slate-400">
            <span>To (UTC):</span>
            <input
              type="datetime-local"
              value={customToUtc}
              onChange={(e) => onCustomToUtcChange(e.target.value)}
              className="px-2 py-1 rounded-lg atlas-input"
            />
          </label>
        </div>
      )}

      {/* Profit Cadence Objective + ATR-Normalized Ratchet Lock */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
        <div className="lg:col-span-7 p-4 space-y-2.5 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-slate-200 font-semibold">
                Profit Cadence Objective (&gt;= ${(annualObj?.minTargetUsdPerMinute ?? masterCfg.minTargetUsdPerMinute ?? 0.01).toFixed(2)}/min · {formatUsd(annualObj?.minDailyTargetUsd ?? (masterCfg.minTargetUsdPerMinute ?? 0.01) * 1440)}/day · {formatUsd(annualObj?.minAnnualTargetUsd ?? masterCfg.minAnnualTargetUsd)}/yr)
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Paper/Shadow Benchmark Only · Live Locked · Zero Martingale · cR &lt;= 0.10
              </div>
            </div>
            <span
              className={`text-[11px] font-semibold ${
                annualObj?.status === 'TARGET_MET_PAPER'
                  ? 'text-emerald-300'
                  : annualObj?.status === 'DRAWDOWN_GUARD'
                  ? 'text-rose-300'
                  : annualObj?.status === 'ON_TRACK_PAPER'
                  ? 'text-blue-300'
                  : 'text-blue-300'
              }`}
            >
              {annualObj?.status ?? 'CALIBRATION_WITHHELD'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <div>
              <div className="text-[10px] text-slate-400">
                Observed Pace ({annualObj?.observedWindowLabel ?? 'YTD_PACE'})
              </div>
              <div className={`text-sm font-bold ${(annualObj?.observedUsdPerMinute ?? 0) >= (annualObj?.minTargetUsdPerMinute ?? 0.01) ? 'text-emerald-300' : (annualObj?.observedUsdPerMinute ?? 0) >= 0 ? 'text-slate-100' : 'text-rose-300'}`}>
                {typeof annualObj?.observedUsdPerMinute === 'number'
                  ? `$${annualObj.observedUsdPerMinute.toFixed(4)}/min`
                  : 'Sign in to view'}
              </div>
              <div className="text-[10px] text-slate-400">
                YTD: {typeof annualObj?.realizedNetYtdUsd === 'number' ? formatUsd(annualObj.realizedNetYtdUsd) : '--'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Min / Stretch ($/min)</div>
              <div className="text-sm font-bold text-slate-100">
                ${(annualObj?.minTargetUsdPerMinute ?? masterCfg.minTargetUsdPerMinute ?? 0.01).toFixed(2)} / ${(annualObj?.stretchTargetUsdPerMinute ?? masterCfg.stretchTargetUsdPerMinute ?? 0.02).toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400">
                Yield Req: {annualObj?.requiredDailyYieldPct ?? 0}%/d ({annualObj?.requiredAnnualYieldPct ?? 0}%/yr)
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">
                Pace vs ${(annualObj?.minTargetUsdPerMinute ?? 0.01).toFixed(2)}/min
              </div>
              <div className="text-sm font-bold text-blue-300">
                {typeof annualObj?.perMinuteProgressPct === 'number' ? `${annualObj.perMinuteProgressPct}%` : '--'}
              </div>
              <svg viewBox="0 0 100 6" className="w-full h-1.5 mt-1 overflow-visible" aria-hidden="true">
                <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                <rect
                  x="0"
                  y="0"
                  width={Math.min(100, Math.max((annualObj?.perMinuteProgressPct ?? 0) > 0 ? 2 : 0, annualObj?.perMinuteProgressPct ?? 0))}
                  height="6"
                  rx="3"
                  fill="var(--accent-cyan)"
                />
              </svg>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Capital Discipline</div>
              <div className="text-[11px] text-emerald-300 font-semibold">0.25x Kelly · Anti-Churn</div>
              <div className="text-[10px] text-slate-400">1H/4H/1D Horizons Only</div>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const minV = Number(targetMinInput);
              const stretchV = Number(targetStretchInput);
              setTargetDirty(false);
              void onDispatchCommand('UpdateAnnualProfitTarget', {
                minTargetUsdPerMinute: Number.isFinite(minV) ? minV : 0.01,
                stretchTargetUsdPerMinute: Number.isFinite(stretchV) ? stretchV : 0.02,
              });
            }}
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px]"
          >
            <span className="text-slate-400">Target (USD/min):</span>
            <label className="flex items-center gap-1 text-slate-300">
              <span>Min</span>
              <input
                type="number"
                min="0.0001"
                max="1000"
                step="0.005"
                value={targetMinInput}
                onChange={(e) => {
                  setTargetDirty(true);
                  setTargetMinInput(e.target.value);
                }}
                aria-label="Minimum Profit USD Per Minute"
                className="w-20 px-2 py-1 rounded-lg atlas-input tabular-nums"
              />
            </label>
            <label className="flex items-center gap-1 text-slate-300">
              <span>Stretch</span>
              <input
                type="number"
                min="0.0001"
                max="1000"
                step="0.005"
                value={targetStretchInput}
                onChange={(e) => {
                  setTargetDirty(true);
                  setTargetStretchInput(e.target.value);
                }}
                aria-label="Stretch Profit USD Per Minute"
                className="w-20 px-2 py-1 rounded-lg atlas-input tabular-nums"
              />
            </label>
            <button
              type="submit"
              className="px-2.5 py-1 rounded-lg atlas-btn-primary font-semibold whitespace-nowrap shrink-0"
            >
              Apply Target
            </button>
            <span className="text-slate-500">
              = {formatUsd((Number(targetMinInput) || 0.01) * 1440)}/day · {formatUsd((Number(targetMinInput) || 0.01) * 525_600)}/yr
            </span>
          </form>
        </div>

        <div className="lg:col-span-5 p-4 space-y-2.5 tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-slate-200 font-semibold">ATR-Normalized Ratchet Lock</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Mode: <span className="text-blue-300">{ratchet?.mode ?? masterCfg.trailMode}</span> · Buffer {ratchet?.confirmationBufferSeconds ?? masterCfg.confirmationBufferSeconds}s
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const nextMode: TrailLockMode =
                  (ratchet?.mode ?? masterCfg.trailMode) === 'ATR_RATCHET'
                    ? 'FIXED_STOP'
                    : 'ATR_RATCHET';
                void onDispatchCommand('UpdateTrailLockMode', {
                  trailMode: nextMode,
                  confirmationBufferSeconds: masterCfg.confirmationBufferSeconds,
                });
              }}
              className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-blue-300 text-[11px] font-semibold whitespace-nowrap shrink-0"
            >
              Switch to {(ratchet?.mode ?? masterCfg.trailMode) === 'ATR_RATCHET' ? 'Fixed Stop' : 'ATR Ratchet'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <div className="text-[10px] text-slate-400">Ratchet State</div>
              <div className="text-xs font-bold text-slate-100 mt-0.5">{ratchet?.state ?? 'RATCHET_INACTIVE'}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Open Gain</div>
              <div className={`text-xs font-bold mt-0.5 ${(ratchet?.openGainR ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                {ratchet?.openGainR ?? 0}R ({ratchet?.openGainAtr ?? 0} ATR)
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Locked Floor</div>
              <div className="text-xs font-bold text-blue-300 mt-0.5">+{ratchet?.lockedFloorR ?? 0}R</div>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-300/70 dark:border-slate-700/60">
            {ratchet?.normalizationNote ?? 'Volatility-scaled R-multiple ratchet lock active (fixed USD thresholds disabled).'}
          </div>
        </div>
      </div>

      {!isAuthenticated || !fin ? (
        <div className="p-4 rounded-xl border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2.5 text-slate-300">
            <Lock className="w-4 h-4 text-blue-400 shrink-0" />
            <span>
              Authoritative Financial Ledger (USD + UGX balance, equity, realized/unrealized P&amp;L, margin &amp; costs) requires operator sign-in.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-3 py-1.5 rounded-lg atlas-btn-primary font-semibold whitespace-nowrap shrink-0"
          >
            Sign In to Unlock Financial Ledger
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {ledger.dataQualityWarning && (
            <div className="p-2.5 rounded bg-blue-950/40 border border-blue-700/60 text-xs font-mono text-blue-200">
              {ledger.dataQualityWarning} (Completeness {ledger.completenessPct}%)
            </div>
          )}

          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-4 lg:grid-cols-3 2xl:grid-cols-6 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            {[
              { label: 'Balance', usd: fin.balance.usd, ugx: fin.balance.ugx, highlight: 'text-slate-100' },
              { label: 'Equity', usd: fin.equity.usd, ugx: fin.equity.ugx, highlight: 'text-blue-300' },
              { label: 'Realized P&L', usd: fin.realizedPnl.usd, ugx: fin.realizedPnl.ugx, highlight: fin.realizedPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              { label: 'Unrealized / Float P&L', usd: fin.unrealizedPnl.usd, ugx: fin.unrealizedPnl.ugx, highlight: fin.unrealizedPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              { label: 'Net P&L (After Costs)', usd: fin.netPnl.usd, ugx: fin.netPnl.ugx, highlight: fin.netPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              { label: 'Available Funds', usd: fin.availableFunds.usd, ugx: fin.availableFunds.ugx, highlight: 'text-slate-200' },
              { label: 'Used Margin', usd: fin.usedMargin.usd, ugx: fin.usedMargin.ugx, highlight: 'text-slate-200' },
              { label: 'Free Margin', usd: fin.freeMargin.usd, ugx: fin.freeMargin.ugx, highlight: 'text-slate-200' },
              { label: 'Gross Exposure', usd: fin.grossExposure.usd, ugx: fin.grossExposure.ugx, highlight: 'text-slate-200' },
              { label: 'Net Exposure', usd: fin.netExposure.usd, ugx: fin.netExposure.ugx, highlight: 'text-slate-200' },
              { label: 'Capital at Risk', usd: fin.capitalAtRisk.usd, ugx: fin.capitalAtRisk.ugx, highlight: 'text-blue-300' },
              { label: `Drawdown (${fin.drawdownPct}%)`, usd: fin.drawdown.usd, ugx: fin.drawdown.ugx, highlight: 'text-rose-300' },
            ].map((m) => (
              <div key={m.label} className="p-3">
                <div className="text-[11px] text-slate-400 truncate">{m.label}</div>
                <div className={`text-sm font-bold mt-1 ${m.highlight}`}>{formatUsd(m.usd)}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{formatUgx(m.ugx)}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-y border-slate-300/70 dark:border-slate-700/60 text-xs font-mono tabular-nums">
            <div className="text-slate-300">
              Trading Costs ({period}): Fees {formatUsd(fin.tradingCosts.feesUsd)} ({formatUgx(fin.tradingCosts.feesUgx)}) ·
              Slippage {formatUsd(fin.tradingCosts.slippageUsd)} ·
              Funding {formatUsd(fin.tradingCosts.fundingUsd)} ·
              Total <span className="text-blue-300 font-semibold">{formatUsd(fin.tradingCosts.totalUsd)} ({formatUgx(fin.tradingCosts.totalUgx)})</span>
            </div>
            <div className="text-slate-400">
              Fills in Period: {fin.fillsCountInPeriod} · Open Positions: {fin.openPositionsCount}
            </div>
          </div>

          {ledger.auflcge && (
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden text-xs font-mono tabular-nums">
              <div className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-200 font-semibold">
                  {ledger.auflcge.reconciliation.overallStatus === 'VERIFIED_MATCH' &&
                  ledger.auflcge.summary.chainValid ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-blue-400 shrink-0" />
                  )}
                  <span>AUFLCGE Double-Entry Journal &amp; 3-Way Reconciliation</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  <span className={ledger.auflcge.summary.chainValid ? 'text-emerald-300' : 'text-rose-300'}>
                    SHA-256 Chain: {ledger.auflcge.summary.chainValid ? 'INTACT' : 'BROKEN'} (
                    {ledger.auflcge.summary.doubleEntryBalancedCount}/{ledger.auflcge.summary.entryCount} balanced)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void authorizedFetch('/api/ledger/reconcile', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({}),
                      }).then(() => onRefreshProjection());
                    }}
                    className="px-2 py-0.5 rounded-lg atlas-glass-subnode text-blue-300 font-semibold whitespace-nowrap shrink-0"
                  >
                    Verify 3-Way Recon
                  </button>
                </div>
              </div>
              <div className="border-t border-slate-300/70 dark:border-slate-700/60 grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-[11px]">
                <div className="p-3">
                  <div className="text-slate-400">Capital + Net Cash Flows</div>
                  <div className="text-slate-100 font-semibold mt-0.5">
                    {formatUsd(ledger.auflcge.summary.openingCapitalUsd)} / {formatUsd(ledger.auflcge.summary.netExternalCashFlowUsd)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-slate-400">Executions (Broker / Paper)</div>
                  <div className="text-slate-100 font-semibold mt-0.5">
                    {ledger.auflcge.summary.brokerConfirmedFillsCount} broker · {ledger.auflcge.summary.paperFillsCount} paper
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-slate-400">Net Financing / Swaps</div>
                  <div className={`font-semibold mt-0.5 ${ledger.auflcge.summary.netFinancingUsd >= 0 ? 'text-emerald-300' : 'text-blue-300'}`}>
                    {formatUsd(ledger.auflcge.summary.netFinancingUsd)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-slate-400">Conservation Status</div>
                  <div className={ledger.auflcge.reconciliation.internalConservationValid ? 'text-emerald-400 font-semibold mt-0.5' : 'text-rose-400 font-semibold mt-0.5'}>
                    {ledger.auflcge.reconciliation.internalConservationValid ? 'Cash & Equity Conserved' : `${ledger.auflcge.reconciliation.openDriftCount} Open Drift`}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Cash Treasury Panel */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50">
            <form
              onSubmit={(e) => void handleSubmitCashTransaction(e)}
              className="lg:col-span-5 p-4 space-y-3 text-xs font-mono"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-blue-300 font-semibold">
                  <Wallet className="w-4 h-4" />
                  <span>Cash Treasury (Add / Cash Out)</span>
                </div>
                <span className="text-[10px] text-blue-300">Direct Human Intervention</span>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 atlas-segmented-group rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setCashType('DEPOSIT');
                    setCashFeedback(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md font-semibold transition-colors whitespace-nowrap ${
                    cashType === 'DEPOSIT'
                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                      : 'border border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ArrowDownCircle className="w-3.5 h-3.5" />
                  <span>Add Cash</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCashType('WITHDRAWAL');
                    setCashFeedback(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md font-semibold transition-colors whitespace-nowrap ${
                    cashType === 'WITHDRAWAL'
                      ? 'bg-blue-500/20 border border-blue-400/40 text-blue-200'
                      : 'border border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                  <span>Cash Out</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-1 space-y-1">
                  <span className="text-[10px] text-slate-400">Currency</span>
                  <select
                    value={cashCurrency}
                    onChange={(e) => setCashCurrency(e.target.value as CashTransactionCurrency)}
                    aria-label="Cash Transaction Currency"
                    className="w-full px-2 py-1.5 rounded-lg atlas-input"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="UGX">UGX (Shs)</option>
                  </select>
                </label>

                <label className="col-span-2 space-y-1">
                  <span className="text-[10px] text-slate-400 flex items-center justify-between">
                    <span>Amount ({cashCurrency})</span>
                    {cashType === 'WITHDRAWAL' && cashLedger && (
                      <button
                        type="button"
                        onClick={() =>
                          setCashAmount(
                            cashCurrency === 'UGX'
                              ? String(cashLedger.withdrawable.ugx)
                              : String(cashLedger.withdrawable.usd)
                          )
                        }
                        className="text-blue-400 hover:underline"
                      >
                        Max: {cashCurrency === 'UGX' ? formatUgx(cashLedger.withdrawable.ugx) : formatUsd(cashLedger.withdrawable.usd)}
                      </button>
                    )}
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    value={cashAmount}
                    onChange={(e) => setCashAmount(e.target.value)}
                    aria-label="Cash Transaction Amount"
                    className="w-full px-2.5 py-1.5 rounded-lg atlas-input tabular-nums"
                    placeholder={cashCurrency === 'UGX' ? '10000000' : '25000'}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-slate-400">Settlement Rail</span>
                  <select
                    value={cashChannel}
                    onChange={(e) => setCashChannel(e.target.value as CashTransactionChannel)}
                    aria-label="Settlement Rail"
                    className="w-full px-2 py-1.5 rounded-lg atlas-input"
                  >
                    <option value="BANK_WIRE">BANK_WIRE (Treasury)</option>
                    <option value="INSTANT_SETTLEMENT">INSTANT_SETTLEMENT</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-slate-400">Reference Note</span>
                  <input
                    type="text"
                    value={cashNote}
                    onChange={(e) => setCashNote(e.target.value)}
                    placeholder={cashType === 'DEPOSIT' ? 'Treasury top-up' : 'Owner payout'}
                    className="w-full px-2.5 py-1.5 rounded-lg atlas-input"
                  />
                </label>
              </div>

              {cashFeedback && (
                <div
                  className={`p-2 rounded-lg border text-[11px] ${
                    cashFeedback.kind === 'success'
                      ? 'bg-emerald-950/50 border-emerald-700 text-emerald-200'
                      : 'bg-rose-950/50 border-rose-700 text-rose-200'
                  }`}
                >
                  {cashFeedback.message}
                </div>
              )}

              <button
                type="submit"
                disabled={cashSubmitting}
                className={`w-full py-2 px-3 rounded-lg border font-semibold transition-colors disabled:opacity-50 ${
                  cashType === 'DEPOSIT'
                    ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-200 hover:bg-emerald-600/30'
                    : 'bg-blue-600/20 border-blue-500/60 text-blue-200 hover:bg-blue-600/30'
                }`}
              >
                {cashSubmitting
                  ? 'Settling Treasury Transaction...'
                  : cashType === 'DEPOSIT'
                  ? `Confirm Add Cash (${cashCurrency})`
                  : `Confirm Cash Out (${cashCurrency})`}
              </button>
            </form>

            <div className="lg:col-span-7 p-4 space-y-3 text-xs font-mono">
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                <div className="p-2.5">
                  <div className="text-[10px] text-slate-400">Total Added (Deposits)</div>
                  <div className="text-emerald-300 font-bold mt-0.5">
                    {formatUsd(cashLedger?.totalDeposited?.usd ?? 0)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {formatUgx(cashLedger?.totalDeposited?.ugx ?? 0)}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-slate-400">Total Cashed Out</div>
                  <div className="text-blue-300 font-bold mt-0.5">
                    {formatUsd(cashLedger?.totalWithdrawn?.usd ?? 0)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {formatUgx(cashLedger?.totalWithdrawn?.ugx ?? 0)}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-slate-400">Net Cash Flow</div>
                  <div className="text-blue-300 font-bold mt-0.5">
                    {formatUsd(cashLedger?.netCashFlow?.usd ?? 0)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {formatUgx(cashLedger?.netCashFlow?.ugx ?? 0)}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                    <tr>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Ref / Time (EAT)</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Type</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Amount (USD / UGX)</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Balance After</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Rail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {(cashLedger?.recentTransactions ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 px-3.5 text-center text-slate-500">
                          No manual deposits or cash-outs recorded yet.
                        </td>
                      </tr>
                    ) : (
                      cashLedger.recentTransactions.slice(0, 6).map((tx: CashTransactionRecord) => (
                        <tr key={tx.transactionId} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 px-3.5 font-mono">
                            <div className="text-slate-200 font-semibold">{tx.transactionId}</div>
                            <div className="text-[10px] text-slate-500">{tx.createdAtEat.slice(11, 19)} EAT</div>
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap font-mono text-[11px]">
                            <span className={tx.type === 'DEPOSIT' ? 'text-emerald-300 font-semibold' : 'text-blue-300 font-semibold'}>
                              {tx.type === 'DEPOSIT' ? 'ADD CASH' : 'CASH OUT'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono">
                            <div className="text-slate-100">{formatUsd(tx.amountUsd)}</div>
                            <div className="text-[10px] text-slate-400">{formatUgx(tx.amountUgx)}</div>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-blue-300">{formatUsd(tx.balanceAfterUsd)}</td>
                          <td className="py-2.5 px-3.5 text-slate-400 whitespace-nowrap">{tx.channel}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
