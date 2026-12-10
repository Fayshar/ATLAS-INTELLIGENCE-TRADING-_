import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  DeskTab,
  MarketAsset,
  Order,
  SystemIncident,
} from '../types/atlas';
import type { MarketTimeframe } from '../domain/marketInfrastructure';
import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../domain/paperTradingEngine';
import {
  evaluateDecomposedHealthDomains,
  type InvestigationRequest,
} from '../domain/architectureGovernanceContracts';
import type { MccOperatingMode } from '../domain/mccTelemetry';
import {
  authorizedFetch,
  closeWebSocketSafely,
  getActiveAuthToken,
  safeParseJson,
} from '../lib/apiClient';
import { formatUgx, formatUsd } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  CornerDownLeft,
  Cpu,
  Database,
  Flame,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Terminal,
  Wallet,
  XCircle,
} from 'lucide-react';

export interface MasterCommandCentreProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  timeframe: MarketTimeframe;
  onTimeframeChange: (tf: MarketTimeframe) => void;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  killSwitchActive?: boolean;
  onToggleKillSwitch?: (action: 'TRIGGER' | 'RESET', reason?: string) => Promise<void> | void;
  dailyPnL?: number;
  incidents?: SystemIncident[];
  onAcknowledgeIncident?: (id: string) => void;
  onResolveIncident?: (id: string) => void;
  onDiagnoseIncident?: (inc: SystemIncident) => void;
  paperPositions?: PaperPosition[];
  workingOrders?: Order[];
  portfolioSnapshot?: PortfolioRiskSnapshot;
  riskLimits?: PaperRiskLimits;
  onOrderSubmitted?: (
    order: Order,
    idempotencyKey?: string,
    portfolio?: {
      positions: PaperPosition[];
      workingOrders: Order[];
      fills: PaperFillRecord[];
      snapshot: PortfolioRiskSnapshot;
      limits: PaperRiskLimits;
    },
    realizedPnlDeltaUsd?: number
  ) => void;
  onClosePosition?: (symbol: string) => Promise<void>;
  onCancelWorkingOrder?: (orderId: string) => Promise<void>;
  onTriggerSimulatedCycle?: () => void;
  onOpenCopilot?: (symbol: string) => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

const OPERATING_MODES: MccOperatingMode[] = ['RESEARCH', 'REPLAY', 'SHADOW', 'PAPER', 'ASSISTED'];
const TIMEFRAMES: MarketTimeframe[] = ['1M', '5M', '15M', '1H', '1D'];

function formatMacroCountdown(scheduledAtUtc: string | undefined, nowMs: number): string | null {
  if (!scheduledAtUtc) return null;
  const targetMs = Date.parse(scheduledAtUtc);
  if (!Number.isFinite(targetMs)) return null;
  const deltaSec = Math.round((targetMs - nowMs) / 1000);
  const absSec = Math.abs(deltaSec);
  const hrs = String(Math.floor(absSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((absSec % 3600) / 60)).padStart(2, '0');
  const secs = String(absSec % 60).padStart(2, '0');
  return deltaSec >= 0 ? `T-${hrs}:${mins}:${secs}` : `ACTIVE +${hrs}:${mins}:${secs}`;
}

export const MasterCommandCentre: React.FC<MasterCommandCentreProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  timeframe,
  onTimeframeChange,
  streamStatus,
  killSwitchActive = false,
  onToggleKillSwitch,
  dailyPnL = 0,
  incidents = [],
  onAcknowledgeIncident,
  onResolveIncident,
  onDiagnoseIncident,
  paperPositions = [],
  workingOrders = [],
  portfolioSnapshot,
  riskLimits,
  onOrderSubmitted,
  onClosePosition,
  onCancelWorkingOrder,
  onTriggerSimulatedCycle,
  onOpenCopilot,
  onOpenInvestigation,
  onNavigateTab,
}) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [operatingMode, setOperatingMode] = useState<MccOperatingMode>('PAPER');
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const streamWsRef = useRef<WebSocket | null>(null);

  // Command Center Local Control States
  const [nlInput, setNlInput] = useState<string>('');
  const [commandBanner, setCommandBanner] = useState<{
    kind: 'OK' | 'ERR';
    message: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Quick Direct Order Dispatch State
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [orderQtyInput, setOrderQtyInput] = useState<string>('0.25');
  const [orderPriceInput, setOrderPriceInput] = useState<string>(() =>
    selectedAsset.price.toFixed(selectedAsset.decimals)
  );

  useEffect(() => {
    setOrderPriceInput(selectedAsset.price.toFixed(selectedAsset.decimals));
  }, [selectedAsset.symbol, selectedAsset.price, selectedAsset.decimals]);

  const mcc = useMccTelemetry({
    symbol: selectedAsset.symbol,
    timeframe,
    operatingMode,
    pollIntervalMs: 3000,
    includeAaci: true,
  });

  useEffect(() => {
    const tickTimer = setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => clearInterval(tickTimer);
  }, []);

  // Maintain lightweight WS viewport subscription & clean unmount unsubscribe
  useEffect(() => {
    let cancelled = false;
    let localSeq = 0;

    const openSubscription = async () => {
      const token = await getActiveAuthToken();
      let query = '';
      if (isAuthenticated || token) {
        try {
          const tRes = await authorizedFetch('/api/ws/ticket', { method: 'POST' });
          if (tRes.ok) {
            const tJson = await safeParseJson<{ success?: boolean; ticket?: string }>(tRes);
            if (tJson.success && tJson.ticket) query = `?ticket=${encodeURIComponent(tJson.ticket)}`;
          }
        } catch {
          // Public stream fallback
        }
      }
      if (cancelled || typeof WebSocket === 'undefined') return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/market-stream${query}`);
      streamWsRef.current = ws;
      ws.onerror = () => {
        // Handled cleanly on reconnect/unmount without unhandled error noise
      };
      ws.onopen = () => {
        if (cancelled || ws.readyState !== WebSocket.OPEN) {
          closeWebSocketSafely(ws);
          return;
        }
        localSeq += 1;
        ws.send(
          JSON.stringify({
            type: 'SUBSCRIBE_STREAM',
            seq: localSeq,
            symbol: selectedAsset.symbol,
            timeframe,
            period: 'ALL_TIME',
            accountScope: 'ALL_ACCOUNTS',
          })
        );
      };
    };

    void openSubscription();
    return () => {
      cancelled = true;
      const ws = streamWsRef.current;
      streamWsRef.current = null;
      closeWebSocketSafely(ws, (openWs) => {
        openWs.send(JSON.stringify({ type: 'UNSUBSCRIBE_STREAM' }));
      });
    };
  }, [isAuthenticated, selectedAsset.symbol, timeframe]);

  const proj = mcc.projection;
  const strip = proj?.systemStrip;
  const fin = proj?.financialLedger?.consolidated;
  const math = proj?.mathematicalIntelligence;
  const marketIntel = proj?.marketIntelligence;
  const risk = proj?.riskGuardian;
  const macro = risk?.macroAndShockGuard;
  const replay = risk?.isolatedReplay;
  const autopilot = proj?.autopilot;
  const eventStream = proj?.eventStream ?? proj?.eventIntelligence;

  const macroCountdown = formatMacroCountdown(macro?.nextEvent?.scheduledAtUtc, nowTickMs);
  const openIncidents = useMemo(
    () => incidents.filter((inc) => !inc.resolved),
    [incidents]
  );

  const serverKsTripped =
    killSwitchActive || risk?.killSwitchFsm?.state === 'HALTED_LATCHED' || Boolean(strip?.killSwitchActive);

  const decomposedHealth = useMemo(() => {
    const staleCount = assets.filter((a) => a.feedSource !== 'LIVE_PUBLIC_API').length;
    return evaluateDecomposedHealthDomains({
      streamStatus,
      staleFeedsCount: 0,
      disconnectedFeedsCount: streamStatus === 'OFFLINE' ? 1 : 0,
      totalFeedsCount: Math.max(1, assets.length),
      brokerDisconnectedCount: 0,
      brokerSimulatedCount: staleCount > 0 ? 1 : 0,
      auditChainValid: eventStream?.integrity?.chainValid ?? true,
      reconDivergedCount: 0,
      reconPendingCount: 0,
      aaciStatus: mcc.aaciStatus ? 'NOMINAL' : 'LIMITED',
      killSwitchState: serverKsTripped ? 'TRIGGERED' : 'ARMED',
      uncertainOrdersCount: workingOrders.length,
      governanceViolationsCount: 0,
    });
  }, [assets, streamStatus, serverKsTripped, eventStream?.integrity?.chainValid, mcc.aaciStatus, workingOrders.length]);
  const nominalDomainsCount = decomposedHealth.domains.filter((d) => d.state === 'NOMINAL').length;

  const consolidatedEquityUsd = fin?.equityUsd ?? portfolioSnapshot?.equityUsd ?? 0;
  const consolidatedEquityUgx = fin?.equityUgx ?? consolidatedEquityUsd * 3650;
  const netPnlUsd = fin?.netPnlUsd ?? dailyPnL;
  const passedGates = (risk?.gates ?? []).filter((g: { passed: boolean }) => g.passed).length;
  const totalGates = Math.max(5, (risk?.gates ?? []).length);

  const awaitingCommands = (mcc.aaciStatus?.commands ?? []).filter(
    (c) => c.state === 'AWAITING_APPROVAL' || c.state === 'UNKNOWN_PENDING_RECONCILIATION'
  );
  const pendingRecs = (mcc.aaciStatus?.recommendations ?? []).filter(
    (r) => r.decisionState === 'PENDING'
  );

  const allCommandHistory = useMemo(() => {
    const merged = [
      ...mcc.commandTracker,
      ...((risk?.commandsHistory ?? []) as typeof mcc.commandTracker),
    ];
    const seen = new Set<string>();
    return merged
      .filter((cmd) => {
        if (!cmd?.commandId || seen.has(cmd.commandId)) return false;
        seen.add(cmd.commandId);
        return true;
      })
      .slice(0, 6);
  }, [mcc.commandTracker, risk?.commandsHistory]);

  const handleGlobalKillSwitchClick = async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setBusyAction('KILL_SWITCH');
    setCommandBanner(null);
    try {
      if (onToggleKillSwitch) {
        await onToggleKillSwitch(
          serverKsTripped ? 'RESET' : 'TRIGGER',
          serverKsTripped
            ? 'Operator reset kill switch from Command & Control Panel'
            : 'Operator emergency halt issued from Command & Control Panel'
        );
      } else {
        await mcc.dispatchCommand(
          serverKsTripped ? 'CompleteKillSwitchRecovery' : 'TriggerGlobalKillSwitch',
          {
            reason: 'Command & Control Panel operator override',
          }
        );
      }
      setCommandBanner({
        kind: 'OK',
        message: serverKsTripped
          ? 'Kill switch recovery dispatched to Risk Guardian & OMS.'
          : 'Emergency kill switch engaged across all execution venues.',
      });
      await mcc.fetchProjection();
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : 'Kill switch command rejected.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickOrderDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    const qty = Number(orderQtyInput);
    const px = Number(orderPriceInput);
    if (!Number.isFinite(qty) || qty <= 0) {
      setCommandBanner({ kind: 'ERR', message: 'Order quantity must be positive.' });
      return;
    }
    if (orderType === 'LIMIT' && (!Number.isFinite(px) || px <= 0)) {
      setCommandBanner({ kind: 'ERR', message: 'Limit price must be positive.' });
      return;
    }

    setBusyAction('QUICK_ORDER');
    setCommandBanner(null);
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `mcc-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

    try {
      const res = await authorizedFetch('/api/paper/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          side: orderSide,
          type: orderType,
          quantity: qty,
          price: orderType === 'MARKET' ? selectedAsset.price : px,
          executionMode: operatingMode === 'ASSISTED' ? 'ASSISTED' : 'MANUAL',
          idempotencyKey,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setCommandBanner({
          kind: 'ERR',
          message: data.reason || data.error || `Order blocked (${res.status})`,
        });
        return;
      }

      if (onOrderSubmitted && (data.status === 'FILLED' || data.status === 'PARTIALLY_FILLED' || data.workingOrder)) {
        const ord: Order =
          data.workingOrder ?? {
            id: data.orderId,
            symbol: selectedAsset.symbol,
            side: orderSide,
            type: orderType,
            quantity: qty,
            price: orderType === 'MARKET' ? selectedAsset.price : px,
            executedPrice: data.fillDetails?.executedPrice ?? selectedAsset.price,
            notional: data.fillDetails?.notional ?? qty * selectedAsset.price,
            status: data.status ?? 'FILLED',
            executionMode: operatingMode === 'ASSISTED' ? 'ASSISTED' : 'MANUAL',
            venue: data.fillDetails?.venue ?? 'PAPER_SIM_VENUE',
            timestamp: new Date().toLocaleTimeString(),
            feeBps: data.fillDetails?.feeBps ?? 3.5,
          };
        onOrderSubmitted(ord, idempotencyKey, data.portfolio, data.fillDetails?.realizedPnlDeltaUsd);
      }

      setCommandBanner({
        kind: 'OK',
        message: `${orderSide} ${qty} ${selectedAsset.symbol} (${orderType}) -> ${data.status ?? 'SUBMITTED'}`,
      });
      await mcc.fetchProjection();
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : 'Order dispatch error.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePollDataPlane = async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setBusyAction('POLL_DATA_PLANE');
    setCommandBanner(null);
    try {
      const res = await authorizedFetch('/api/market/data-plane-poll', { method: 'POST' });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setCommandBanner({
          kind: 'ERR',
          message: data.reason || data.error || 'Data plane poll blocked.',
        });
        return;
      }
      setCommandBanner({
        kind: 'OK',
        message: `Data plane synced ${data.nodeSync?.liveCount ?? 0} live public feeds.`,
      });
      await mcc.fetchProjection();
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : 'Data plane poll unreachable.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunCommand = async (
    actionId: string,
    label: string,
    fn: () => Promise<unknown>
  ) => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setBusyAction(actionId);
    setCommandBanner(null);
    try {
      await fn();
      setCommandBanner({ kind: 'OK', message: `${label} dispatched and acknowledged.` });
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : `${label} failed.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleNlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlInput.trim()) return;
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    await mcc.handleAaciQuery(nlInput.trim());
  };

  const dominantRegime =
    proj?.marketState?.volatility?.regime ??
    marketIntel?.regime ??
    'BALANCED';

  const utilityVerdict =
    math?.utility?.recommendedAction ??
    (serverKsTripped ? 'BLOCKED' : 'MONITOR');

  const posteriorLabel =
    math?.calibration?.calibrationGatePassed && Array.isArray(math?.hypotheses) && math.hypotheses[0]?.calibratedPosterior != null
      ? `${(math.hypotheses[0].calibratedPosterior * 100).toFixed(1)}%`
      : 'Withheld';

  const divisionAnswers: Array<{
    division: string;
    tab: DeskTab;
    subView?: string;
    status: string;
    statusTone: string;
    metric: string;
    cta: string;
  }> = [
    {
      division: 'Market Observatory & Structure',
      tab: 'MARKET_OBSERVATORY',
      status: streamStatus,
      statusTone: streamStatus === 'CONNECTED' ? 'text-emerald-400' : 'text-amber-300',
      metric: `${selectedAsset.symbol} · ${dominantRegime}`,
      cta: 'Observatory',
    },
    {
      division: 'Data Plane & Instrument Feed',
      tab: 'INSTRUMENT_MASTER',
      status: strip?.feedHealth ?? 'ONLINE',
      statusTone: 'text-cyan-300',
      metric: `${assets.filter((a) => a.feedSource === 'LIVE_PUBLIC_API').length}/${assets.length} Live Assets`,
      cta: 'Feeds',
    },
    {
      division: 'Mathematical & Quant Lab',
      tab: 'QUANTITATIVE_RESEARCH',
      status: math?.calibration?.calibrationGatePassed ? 'CALIBRATED' : 'GUARDED',
      statusTone: math?.calibration?.calibrationGatePassed ? 'text-emerald-400' : 'text-amber-300',
      metric: `Posterior ${posteriorLabel}`,
      cta: 'Quant Lab',
    },
    {
      division: 'Strategy Research & Queue',
      tab: 'STRATEGY_LAB',
      status: `${(proj?.strategyIntelligence?.candidates ?? []).length} Candidates`,
      statusTone: 'text-cyan-300',
      metric: 'Walk-Forward + Dual Lanes',
      cta: 'Strategy Lab',
    },
    {
      division: 'AI Intelligence & AACI',
      tab: 'AI_INTELLIGENCE',
      subView: 'SUPERVISORY_AACI',
      status: `${awaitingCommands.length + pendingRecs.length} Pending`,
      statusTone: awaitingCommands.length > 0 ? 'text-amber-300' : 'text-emerald-400',
      metric: `${(mcc.aaciStatus?.situations ?? []).length} Situations`,
      cta: 'AI Desk',
    },
    {
      division: 'Execution Desk & Brokers',
      tab: 'EXECUTION_DESK',
      status: serverKsTripped ? 'HALTED' : 'PAPER ARMED',
      statusTone: serverKsTripped ? 'text-rose-400' : 'text-emerald-400',
      metric: `${paperPositions.length} Pos · ${workingOrders.length} Working`,
      cta: 'Execution',
    },
    {
      division: 'Risk Guardian & Cash Treasury',
      tab: 'RISK_CAPITAL',
      subView: 'CAPITAL_TREASURY',
      status: `${passedGates}/${totalGates} Gates`,
      statusTone: passedGates === totalGates ? 'text-emerald-400' : 'text-rose-400',
      metric: formatUsd(consolidatedEquityUsd),
      cta: 'Treasury',
    },
    {
      division: 'Audit, Topology & Capabilities',
      tab: 'AUDIT_GOVERNANCE',
      subView: 'EVENT_CHAIN',
      status: decomposedHealth.overallSystemState,
      statusTone:
        decomposedHealth.overallSystemState === 'NOMINAL' ? 'text-emerald-400' : 'text-amber-300',
      metric: `${nominalDomainsCount}/9 Domains`,
      cta: 'Audit',
    },
  ];

  return (
    <div className="space-y-5">
      {/* ZONE 1: Sovereign Command Strip & Global Controls */}
      <section
        aria-label="Sovereign Command Strip"
        className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400 flex-wrap">
              <Terminal className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-slate-100 font-bold tracking-wide">
                ATLAS SOVEREIGN COMMAND &amp; CONTROL PANEL
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                <Lock className="w-3 h-3 shrink-0" />
                <span>ATLAS_LIVE_TRADING_ENABLED=false</span>
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Central executive authority across Execution, Risk Guardian, Treasury, Data Plane, Strategy, and AACI Supervisory Intelligence.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
            <select
              aria-label="Command instrument"
              value={selectedAsset.symbol}
              onChange={(e) => {
                const match = assets.find((a) => a.symbol === e.target.value);
                if (match) onSelectAsset(match);
              }}
              className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100 font-semibold"
            >
              {assets.map((asset) => (
                <option key={asset.symbol} value={asset.symbol}>
                  {asset.symbol} · ${asset.price.toLocaleString(undefined, { maximumFractionDigits: asset.decimals })}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-0.5 rounded bg-slate-950 border border-slate-800">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onTimeframeChange(tf)}
                  className={`px-2 py-1 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                    timeframe === tf
                      ? 'bg-slate-800 text-cyan-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <select
              aria-label="Operating mode"
              value={operatingMode}
              onChange={(e) => setOperatingMode(e.target.value as MccOperatingMode)}
              className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-cyan-300 font-semibold"
            >
              {OPERATING_MODES.map((m) => (
                <option key={m} value={m}>
                  Mode: {m}
                </option>
              ))}
            </select>

            {onOpenCopilot && (
              <button
                type="button"
                onClick={() => onOpenCopilot(selectedAsset.symbol)}
                className="px-3 py-1.5 rounded bg-slate-950 border border-slate-700 hover:border-cyan-500 text-cyan-300 font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Intelligence Copilot</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction === 'KILL_SWITCH'}
              onClick={() => void handleGlobalKillSwitchClick()}
              className={`px-3.5 py-1.5 rounded font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
                serverKsTripped
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {serverKsTripped ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Recover Kill Switch</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Emergency Halt</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Status Bar & Natural-Language Command Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80 text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-3 text-slate-300">
            <span>
              Critical Health:{' '}
              <strong
                className={
                  decomposedHealth.overallSystemState === 'NOMINAL'
                    ? 'text-emerald-400'
                    : 'text-amber-300'
                }
              >
                {decomposedHealth.overallSystemState}
              </strong>
            </span>
            <span className="text-slate-600">·</span>
            <span>
              Stream:{' '}
              <strong className={streamStatus === 'CONNECTED' ? 'text-emerald-400' : 'text-amber-300'}>
                {streamStatus}
              </strong>
            </span>
            <span className="text-slate-600">·</span>
            <span>
              Macro:{' '}
              <strong className={macro?.restrictionActive ? 'text-rose-400' : 'text-slate-200'}>
                {macroCountdown ?? 'No blackout window active'}
              </strong>
            </span>
            <span className="text-slate-600">·</span>
            <span>
              Open Incidents:{' '}
              <strong className={openIncidents.length > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                {openIncidents.length}
              </strong>
            </span>
          </div>

          <form onSubmit={(e) => void handleNlSubmit(e)} className="flex items-center gap-2 flex-1 min-w-[260px] max-w-xl">
            <input
              type="text"
              value={nlInput}
              onChange={(e) => setNlInput(e.target.value)}
              placeholder="Issue natural-language command or ask: Why is ATLAS blocked?"
              aria-label="Command centre natural language query"
              className="flex-1 px-3 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={mcc.nlBusy || !nlInput.trim()}
              className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <CornerDownLeft className="w-3.5 h-3.5" />
              <span>{mcc.nlBusy ? 'Dispatching...' : 'Issue Intent'}</span>
            </button>
          </form>
        </div>

        {/* Inline NL Response & Staged Command Proposal */}
        {mcc.nlLastResponse && (
          <div className="p-3 rounded bg-slate-950 border border-cyan-900/60 text-xs font-mono space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-cyan-300 font-semibold">
                Supervisory Verdict · {mcc.nlLastResponse.intent}
              </span>
              <span className="text-slate-400">{mcc.nlLastResponse.epistemicTag}</span>
            </div>
            <div className="text-slate-100 font-semibold font-sans">{mcc.nlLastResponse.headline}</div>
            <p className="text-slate-300 font-sans leading-relaxed">
              {mcc.nlLastResponse.answerLines.join(' ')}
            </p>
            {mcc.nlLastResponse.proposedCommand && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                <span className="text-amber-300">
                  Staged Command: {mcc.nlLastResponse.proposedCommand.commandType} ({mcc.nlLastResponse.proposedCommand.state})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void mcc.handleAaciApproveCommand(
                        mcc.nlLastResponse!.proposedCommand!.commandId,
                        mcc.nlLastResponse!.proposedCommand!.operationDigest
                      )
                    }
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap shrink-0"
                  >
                    Approve &amp; Execute
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void mcc.handleAaciRejectCommand(mcc.nlLastResponse!.proposedCommand!.commandId)
                    }
                    className="px-2.5 py-1 rounded bg-rose-950/60 border border-rose-700 text-rose-300 font-semibold whitespace-nowrap shrink-0"
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {commandBanner && (
          <div
            className={`px-3 py-2 rounded border text-xs font-mono flex items-center justify-between gap-2 ${
              commandBanner.kind === 'OK'
                ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                : 'bg-rose-950/40 border-rose-800 text-rose-300'
            }`}
          >
            <span>{commandBanner.message}</span>
            <button
              type="button"
              onClick={() => setCommandBanner(null)}
              className="underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* ZONE 2: 5 Final-Verdict Executive KPIs */}
      <section aria-label="Executive System Verdicts" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
        {/* KPI 1: Equity & Treasury */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-2">
          <div>
            <div className="text-xs text-slate-400">Net Consolidated Equity</div>
            <div className="text-lg font-bold font-mono text-slate-100 mt-1">
              {formatUsd(consolidatedEquityUsd)}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              {formatUgx(consolidatedEquityUgx)} ·{' '}
              <span className={netPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {netPnlUsd >= 0 ? '+' : ''}
                {formatUsd(netPnlUsd)}
              </span>
            </div>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
              className="text-xs font-mono text-cyan-300 hover:text-cyan-200 flex items-center gap-1 self-start whitespace-nowrap"
            >
              <span>Treasury</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* KPI 2: Signal & Regime */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-2">
          <div>
            <div className="text-xs text-slate-400">Signal &amp; Regime Verdict</div>
            <div className="text-lg font-bold font-mono text-cyan-300 mt-1">{dominantRegime}</div>
            <div className="text-[11px] font-mono text-slate-400">
              Action: <strong className="text-slate-200">{utilityVerdict}</strong> · Post: {posteriorLabel}
            </div>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('MARKET_OBSERVATORY')}
              className="text-xs font-mono text-cyan-300 hover:text-cyan-200 flex items-center gap-1 self-start whitespace-nowrap"
            >
              <span>Observatory</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* KPI 3: Risk Guardian */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-2">
          <div>
            <div className="text-xs text-slate-400">Risk Guardian Authority</div>
            <div
              className={`text-lg font-bold font-mono mt-1 ${
                serverKsTripped ? 'text-rose-400' : passedGates === totalGates ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {serverKsTripped ? 'HALTED' : `${passedGates}/${totalGates} Gates Passed`}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              VaR Util {(portfolioSnapshot?.varUtilizationPct ?? 0).toFixed(1)}% · Lev{' '}
              {(portfolioSnapshot?.grossLeverage ?? 0).toFixed(2)}x
            </div>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
              className="text-xs font-mono text-cyan-300 hover:text-cyan-200 flex items-center gap-1 self-start whitespace-nowrap"
            >
              <span>Risk Desk</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* KPI 4: Autopilot & OMS */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-2">
          <div>
            <div className="text-xs text-slate-400">Autopilot &amp; OMS</div>
            <div className="text-lg font-bold font-mono text-slate-100 mt-1">
              {autopilot?.enabled ? 'AUTOPILOT ON' : 'SUPERVISORY'}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              {paperPositions.length} Open Pos · {workingOrders.length} Working Orders
            </div>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('EXECUTION_DESK')}
              className="text-xs font-mono text-cyan-300 hover:text-cyan-200 flex items-center gap-1 self-start whitespace-nowrap"
            >
              <span>Execution Desk</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* KPI 5: System Integrity */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-2">
          <div>
            <div className="text-xs text-slate-400">System &amp; Event Integrity</div>
            <div
              className={`text-lg font-bold font-mono mt-1 ${
                eventStream?.integrity?.chainValid === false ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {nominalDomainsCount}/9 Nominal
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              SHA-256 Chain: {eventStream?.integrity?.chainValid === false ? 'ALERT' : 'INTACT'}
            </div>
          </div>
          {onNavigateTab && (
            <div className="flex items-center gap-3 text-xs font-mono">
              <button
                type="button"
                onClick={() => onNavigateTab('TOPOLOGY')}
                className="text-cyan-300 hover:text-cyan-200 flex items-center gap-1 whitespace-nowrap"
              >
                <span>Pipeline</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
                className="text-cyan-300 hover:text-cyan-200 flex items-center gap-1 whitespace-nowrap"
              >
                <span>Audit</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ZONE 3: Asymmetric Two-Column Operational Core */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* LEFT (7 cols): Direct Command & Execution Bus */}
        <section
          aria-label="App-Wide Command & Control Bus"
          className="xl:col-span-7 bg-slate-900/60 border border-slate-800 rounded-lg p-4 sm:p-5 space-y-5 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-100">
                  Direct Order Ticket &amp; System Command Bus
                </h2>
                <p className="text-xs text-slate-400">
                  Execute simulated/paper orders through Risk Guardian or trigger server-verified infrastructure commands.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void mcc.fetchProjection()}
                className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 hover:border-cyan-500 text-xs font-mono text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${mcc.loading ? 'animate-spin' : ''}`} />
                <span>Sync Bus</span>
              </button>
            </div>

            {/* Direct Paper/Shadow Order Ticket */}
            <form
              onSubmit={(e) => void handleQuickOrderDispatch(e)}
              className="p-3.5 rounded bg-slate-950 border border-slate-800 space-y-3 text-xs font-mono"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-200 font-semibold">
                  Fast Paper / Shadow Order Ticket ({selectedAsset.symbol})
                </span>
                <span className="text-slate-400 tabular-nums">
                  Single-Ticket Cap: {formatUsd(riskLimits?.singleTicketLimitUsd ?? 250000)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Side</label>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setOrderSide('BUY')}
                      className={`py-1.5 rounded font-semibold ${
                        orderSide === 'BUY'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 border border-slate-700 text-slate-400'
                      }`}
                    >
                      BUY
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderSide('SELL')}
                      className={`py-1.5 rounded font-semibold ${
                        orderSide === 'SELL'
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-900 border border-slate-700 text-slate-400'
                      }`}
                    >
                      SELL
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Order Type</label>
                  <select
                    aria-label="Quick order type"
                    value={orderType}
                    onChange={(e) => setOrderType(e.target.value as 'MARKET' | 'LIMIT')}
                    className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                  >
                    <option value="MARKET">MARKET</option>
                    <option value="LIMIT">LIMIT</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Quantity</label>
                  <input
                    type="number"
                    min={0.001}
                    step="any"
                    value={orderQtyInput}
                    onChange={(e) => setOrderQtyInput(e.target.value)}
                    aria-label="Order quantity"
                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    {orderType === 'MARKET' ? 'Mark Ref' : 'Limit Price'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    disabled={orderType === 'MARKET'}
                    value={orderType === 'MARKET' ? selectedAsset.price : orderPriceInput}
                    onChange={(e) => setOrderPriceInput(e.target.value)}
                    aria-label="Order price"
                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100 tabular-nums disabled:opacity-60"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyAction === 'QUICK_ORDER' || serverKsTripped}
                  className="py-1.5 px-3 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {busyAction === 'QUICK_ORDER' ? 'Routing...' : 'Submit Paper Order'}
                </button>
              </div>
            </form>

            {/* Quick Open Position / Working Order Flatten Bar if any exist */}
            {(paperPositions.length > 0 || workingOrders.length > 0) && (
              <div className="p-3 rounded bg-slate-950/70 border border-slate-800 space-y-2 text-xs font-mono">
                <div className="text-slate-300 font-semibold">Active OMS Action Bar</div>
                <div className="flex flex-wrap gap-2">
                  {paperPositions.slice(0, 4).map((pos) => (
                    <button
                      key={pos.symbol}
                      type="button"
                      onClick={() => onClosePosition && void onClosePosition(pos.symbol)}
                      className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-rose-500 text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <span>Close {pos.symbol}</span>
                      <span className={pos.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        ({pos.unrealizedPnlUsd >= 0 ? '+' : ''}
                        {formatUsd(pos.unrealizedPnlUsd)})
                      </span>
                    </button>
                  ))}
                  {workingOrders.slice(0, 3).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => onCancelWorkingOrder && void onCancelWorkingOrder(ord.id)}
                      className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-amber-500 text-amber-300 whitespace-nowrap shrink-0"
                    >
                      Cancel {ord.symbol} Limit
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Operational Command Matrix */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-slate-300 font-semibold flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Data Plane &amp; Benchmarks</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busyAction === 'POLL_DATA_PLANE'}
                    onClick={() => void handlePollDataPlane()}
                    className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-cyan-300 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {busyAction === 'POLL_DATA_PLANE' ? 'Polling...' : 'Poll Live Feeds'}
                  </button>
                  <button
                    type="button"
                    disabled={mcc.benchmarkRunning}
                    onClick={() =>
                      void handleRunCommand('BENCH', 'Benchmark Sweep', mcc.handleRunBenchmarkSweep)
                    }
                    className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {mcc.benchmarkRunning ? 'Running...' : 'Run Benchmark Sweep'}
                  </button>
                  {onTriggerSimulatedCycle && (
                    <button
                      type="button"
                      onClick={onTriggerSimulatedCycle}
                      className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 hover:border-emerald-500 text-emerald-300 whitespace-nowrap shrink-0"
                    >
                      Architecture Probe
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-slate-300 font-semibold flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  <span>Risk, Research &amp; Reconciliation</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={mcc.ceiStressBusy}
                    onClick={() =>
                      void handleRunCommand('STRESS', 'Cross-Asset Correlated Stress Drill', () =>
                        mcc.handleSimulateCeiStress(
                          mcc.activeCeiStress === 'CORRELATED_SHOCK_CROSS_ASSET'
                            ? null
                            : 'CORRELATED_SHOCK_CROSS_ASSET'
                        )
                      )
                    }
                    className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 hover:border-amber-500 text-amber-300 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {mcc.activeCeiStress === 'CORRELATED_SHOCK_CROSS_ASSET'
                      ? 'Clear Stress Drill'
                      : 'Simulate Cross-Asset Shock'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleRunCommand('RECON', 'Order Reconciliation', () =>
                        mcc.dispatchCommand('RequestOrderReconciliation', {
                          symbol: selectedAsset.symbol,
                        })
                      )
                    }
                    className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200 whitespace-nowrap shrink-0"
                  >
                    Reconcile OMS
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleRunCommand('VALID_EXP', 'Validation Experiment', () =>
                        mcc.dispatchCommand('RunValidationExperiment', {
                          symbol: selectedAsset.symbol,
                          timeframe,
                        })
                      )
                    }
                    className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200 whitespace-nowrap shrink-0"
                  >
                    Run Validation Gate
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Replay & Macro Shock Control Footer inside Command Bus */}
          <div className="p-3 rounded bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="text-slate-300">
              Isolated Replay: <strong className="text-cyan-300">{replay?.status ?? 'IDLE'}</strong> · Cursor{' '}
              {replay?.cursorIndex ?? 0}/{replay?.totalBars ?? 0}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('StartReplay', { speed: 10 })}
                className="px-2 py-1 rounded bg-emerald-950/60 border border-emerald-700 text-emerald-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Play className="w-3 h-3" />
                <span>Start</span>
              </button>
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('StepReplay', { steps: 5 })}
                className="px-2 py-1 rounded bg-cyan-950/60 border border-cyan-700 text-cyan-300 flex items-center gap-1 whitespace-nowrap"
              >
                <SkipForward className="w-3 h-3" />
                <span>+5</span>
              </button>
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('PauseReplay')}
                className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-amber-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Pause className="w-3 h-3" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('ResetReplay')}
                className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-300 flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT (5 cols): Unified Executive Decision Queue */}
        <section
          aria-label="Executive Decision Queue"
          className="xl:col-span-5 bg-slate-900/60 border border-slate-800 rounded-lg p-4 sm:p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-100">
                  Executive Decision &amp; Approval Queue
                </h2>
                <p className="text-xs text-slate-400">
                  Pending AACI proposals, safety recommendations, and live incidents awaiting command authority.
                </p>
              </div>
              <span className="text-xs font-mono text-cyan-300 tabular-nums">
                {awaitingCommands.length + pendingRecs.length + openIncidents.length} Actionable
              </span>
            </div>

            {!isAuthenticated && (
              <div className="p-3 rounded bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs font-mono text-slate-300">
                <span>Sign in to authorize staged proposals and issue commands.</span>
                <button
                  type="button"
                  onClick={() => openAuthModal('SIGN_IN')}
                  className="px-3 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              </div>
            )}

            {/* Staged Commands */}
            {awaitingCommands.length > 0 && (
              <div className="space-y-2 text-xs font-mono">
                <div className="text-amber-300 font-semibold">
                  Staged AACI Commands ({awaitingCommands.length})
                </div>
                {awaitingCommands.slice(0, 3).map((cmd) => (
                  <div
                    key={cmd.commandId}
                    className="p-2.5 rounded bg-slate-950 border border-amber-800/70 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-100 font-semibold truncate">{cmd.commandType}</span>
                      <span className="text-[11px] text-amber-300">{cmd.state}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {cmd.state === 'UNKNOWN_PENDING_RECONCILIATION' ? (
                        <button
                          type="button"
                          onClick={() => void mcc.handleAaciReconcileCommand(cmd.commandId)}
                          className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold whitespace-nowrap"
                        >
                          Reconcile Outcome
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void mcc.handleAaciApproveCommand(cmd.commandId, cmd.operationDigest)
                            }
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
                          >
                            Approve &amp; Execute
                          </button>
                          <button
                            type="button"
                            onClick={() => void mcc.handleAaciRejectCommand(cmd.commandId)}
                            className="px-2.5 py-1 rounded bg-slate-900 border border-rose-700 text-rose-300 font-semibold whitespace-nowrap"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Recommendations */}
            {pendingRecs.length > 0 && (
              <div className="space-y-2 text-xs font-mono">
                <div className="text-cyan-300 font-semibold">
                  Safety-Ranked Recommendations ({pendingRecs.length})
                </div>
                {pendingRecs.slice(0, 2).map((rec) => (
                  <div
                    key={rec.recommendationId}
                    className="p-2.5 rounded bg-slate-950 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-100 font-semibold">{rec.title}</span>
                      <span className="text-cyan-300 shrink-0">Score {rec.compositeRankScore}</span>
                    </div>
                    <p className="text-[11px] font-sans text-slate-400">{rec.reason}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void mcc.handleAaciRecommendationDecision(rec.recommendationId, 'ACCEPTED')
                        }
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void mcc.handleAaciRecommendationDecision(rec.recommendationId, 'REJECTED')
                        }
                        className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-300 whitespace-nowrap"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Open Incidents */}
            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="text-slate-200 font-semibold">
                  Active Operational Incidents ({openIncidents.length})
                </span>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('ALERT_CONSOLE')}
                    className="text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
                  >
                    Alert Console
                  </button>
                )}
              </div>

              {openIncidents.length === 0 ? (
                <div className="p-3 rounded bg-slate-950 border border-slate-800 text-slate-400 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Zero unresolved incidents across active planes.</span>
                </div>
              ) : (
                openIncidents.slice(0, 3).map((inc) => (
                  <div
                    key={inc.id}
                    className="p-2.5 rounded bg-slate-950 border border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-semibold truncate ${
                          inc.severity === 'CRITICAL' ? 'text-rose-400' : 'text-amber-300'
                        }`}
                      >
                        {inc.severity} · {inc.title}
                      </span>
                      <span className="text-[10px] text-slate-500 shrink-0">{inc.timestamp}</span>
                    </div>
                    <p className="text-[11px] font-sans text-slate-400 line-clamp-2">{inc.message}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {onDiagnoseIncident && (
                        <button
                          type="button"
                          onClick={() => onDiagnoseIncident(inc)}
                          className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-700 text-cyan-300 whitespace-nowrap"
                        >
                          AI Triage
                        </button>
                      )}
                      {!inc.acknowledged && onAcknowledgeIncident && (
                        <button
                          type="button"
                          onClick={() => onAcknowledgeIncident(inc.id)}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 whitespace-nowrap"
                        >
                          Acknowledge
                        </button>
                      )}
                      {onResolveIncident && (
                        <button
                          type="button"
                          onClick={() => onResolveIncident(inc.id)}
                          className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700 text-emerald-300 whitespace-nowrap"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Direct Authority Jumps */}
          {onNavigateTab && (
            <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center gap-2 text-xs font-mono">
              <button
                type="button"
                onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
                className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 hover:border-cyan-500 text-cyan-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Cash Treasury (Add / Out)</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('SYSTEM_ADMIN', 'CAPABILITY_REGISTRY')}
                className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 hover:border-cyan-500 text-slate-200 flex items-center gap-1 whitespace-nowrap"
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>Capability Registry</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* ZONE 4: Subordinate Division Answer-Back Matrix & Command Outcome Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          aria-label="Subordinate Division Answer-Back Matrix"
          className="xl:col-span-8 bg-slate-900/60 border border-slate-800 rounded-lg p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div>
              <h2 className="text-sm font-bold text-slate-100">
                Subordinate App Divisions Reporting to Command Centre
              </h2>
              <p className="text-xs text-slate-400">
                Live posture across every specialized workspace; drill down into full analytical detail anytime.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono">
            {divisionAnswers.map((item) => (
              <div
                key={item.division}
                className="p-3 rounded bg-slate-950 border border-slate-800 flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="text-slate-200 font-semibold font-sans">{item.division}</div>
                  <div className={`font-bold ${item.statusTone}`}>{item.status}</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">{item.metric}</div>
                </div>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab(item.tab, item.subView)}
                    className="text-[11px] text-cyan-300 hover:text-cyan-200 flex items-center gap-1 self-start whitespace-nowrap"
                  >
                    <span>Open {item.cta}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section
          aria-label="Recent Command Execution Ledger"
          className="xl:col-span-4 bg-slate-900/60 border border-slate-800 rounded-lg p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div className="flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-cyan-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-100">Recent Command Ledger</h2>
            </div>
            {onOpenInvestigation && (
              <button
                type="button"
                onClick={() => onOpenInvestigation({ kind: 'EVENT_TRACE', id: '' })}
                className="text-xs font-mono text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
              >
                Forensic Trace
              </button>
            )}
          </div>

          {allCommandHistory.length === 0 ? (
            <div className="p-4 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-400">
              No commands issued in current window. Any action dispatched above records a server-verified audit outcome here.
            </div>
          ) : (
            <div className="space-y-2 text-xs font-mono">
              {allCommandHistory.map((cmd) => (
                <div
                  key={cmd.commandId}
                  className="p-2.5 rounded bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 font-semibold truncate">{cmd.commandType}</div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {cmd.actorRole} · {cmd.acceptedAtEat}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                      cmd.state === 'COMMAND_COMPLETED'
                        ? 'text-emerald-400'
                        : cmd.state === 'COMMAND_REJECTED'
                        ? 'text-rose-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {cmd.state === 'COMMAND_COMPLETED' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : cmd.state === 'COMMAND_REJECTED' ? (
                      <XCircle className="w-3.5 h-3.5" />
                    ) : (
                      <Activity className="w-3.5 h-3.5" />
                    )}
                    <span>{cmd.state.replace('COMMAND_', '')}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
