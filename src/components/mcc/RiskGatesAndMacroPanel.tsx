import React, { useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import { formatUsd } from '../../lib/formatters';
import type { MarketTimeframe } from '../../domain/marketInfrastructure';
import type { MccCommandType } from '../../domain/mccTelemetry';

const REPLAY_SPEEDS = [1, 2, 5, 10, 25, 50, 100] as const;

interface RiskGatesAndMacroPanelProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  projection: any;
  selectedSymbol: string;
  timeframe: MarketTimeframe;
  onDispatchCommand: (type: MccCommandType, payload?: Record<string, unknown>) => Promise<unknown>;
}

export const RiskGatesAndMacroPanel: React.FC<RiskGatesAndMacroPanelProps> = ({
  projection,
  selectedSymbol,
  timeframe,
  onDispatchCommand,
}) => {
  const risk = projection?.riskGuardian;
  const autopilot = projection?.autopilot;
  const macro = risk?.macroAndShockGuard;
  const replay = risk?.isolatedReplay;
  const [replaySpeed, setReplaySpeed] = useState<number>(10);
  const [macroTitle, setMacroTitle] = useState<string>('');
  const [macroDateUtc, setMacroDateUtc] = useState<string>('');

  const handleAddMacroWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!macroTitle.trim() || !macroDateUtc.trim()) return;
    const existing = macro?.configuredEvents ?? [];
    await onDispatchCommand('ProposeMacroPolicyUpdate', {
      events: [
        ...existing,
        {
          title: macroTitle.trim(),
          currency: 'USD',
          impact: 'HIGH',
          scheduledAtUtc: new Date(macroDateUtc).toISOString(),
          blackoutMinutesBefore: 15,
          blackoutMinutesAfter: 15,
        },
      ],
    });
    setMacroTitle('');
    setMacroDateUtc('');
  };

  return (
    <section className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-100">
            Automated Risk Guardian Gates (G1–G5), Macro Shock Guard &amp; Replay Engine
          </h3>
          <p className="text-xs font-mono text-slate-400 mt-0.5">
            Real-time pre-trade invariant checks, Kelly risk allocation, blackout windows &amp; isolated deterministic replay
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="text-blue-300 font-semibold">
            {autopilot?.enabled ? 'Autopilot Active' : 'Autopilot Paused'}
          </span>
          <span className="text-slate-600">·</span>
          <span className={risk?.killSwitchFsm?.state === 'ARMED' ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
            Kill Switch: {risk?.killSwitchFsm?.state ?? 'ARMED'}
          </span>
        </div>
      </div>

      <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
        {/* G1-G5 Gates */}
        <div className="p-3.5 space-y-2.5">
          <div className="text-slate-200 font-semibold">Automated Risk Gates (G1–G5) &amp; Kelly Sizing</div>
          {(risk?.gates ?? []).length === 0 ? (
            <div className="text-[11px] text-slate-500">Sign in to inspect per-gate Risk Guardian live verification metrics.</div>
          ) : (
            (risk?.gates ?? []).map((g: { gateId: string; label: string; passed: boolean; metric: string }) => (
              <div key={g.gateId} className="flex items-start justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-1.5">
                <div>
                  <div className="text-slate-200">{g.gateId}</div>
                  <div className="text-[10px] text-slate-500">{g.metric}</div>
                </div>
                {g.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                )}
              </div>
            ))
          )}
          {risk?.kellyComparison && (
            <div className="pt-1 text-[11px] tabular-nums space-y-0.5">
              <div className="text-slate-400">
                Fractional Kelly Limit: <span className="text-blue-300">{risk.kellyComparison.theoreticalFractionalKellyPct}%</span> (γ={risk.kellyComparison.kellyMultiplier})
              </div>
              <div className="text-slate-400">
                Allocated Equity Risk: <span className="text-slate-100 font-semibold">{risk.kellyComparison.actualEquityRiskAllocatedPct}%</span> · CVaR99 {risk.cvar99Pct}%
              </div>
            </div>
          )}
        </div>

        {/* Dynamic Macro Calendar & Shock Guard */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-200 font-semibold">Auto Macro Calendar &amp; Shock Guard</span>
            <span className={macro?.volatilityShockGuardActive || macro?.calendarStatus === 'ACTIVE_EVENT_BLACKOUT' ? 'text-rose-300 font-semibold text-[11px]' : 'text-slate-400 text-[11px]'}>
              {macro?.calendarStatus ?? 'NOMINAL'}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {macro?.nextEvent ? (
              <span>
                Next Event: <span className="text-slate-200 font-semibold">{macro.nextEvent.title} ({macro.nextEvent.currency})</span>{' '}
                · <span className={macro.nextEvent.inBlackoutWindow ? 'text-rose-300 font-semibold' : 'text-blue-300 font-semibold'}>{macro.nextEvent.minutesUntilEvent}m</span>
              </span>
            ) : (
              'Continuous volatility-shock monitoring active.'
            )}
          </div>
          <div className="text-[11px] text-slate-400">
            Shock Guard: {macro?.volatilityShockGuardActive ? macro.shockGuardTriggerReason : `Nominal (Spread <= ${macro?.spreadShockThresholdBps ?? 35} bps, Vol <= ${macro?.volatilityShockMultiplier ?? 2.2}x)`}
          </div>

          <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300 text-[11px] font-semibold">Quick Blackout Guard</span>
              <button
                type="button"
                onClick={() => {
                  const existing = macro?.configuredEvents ?? [];
                  void onDispatchCommand('ProposeMacroPolicyUpdate', {
                    events: [
                      ...existing,
                      {
                        title: `${selectedSymbol.split('/')[0]} High-Impact Guard`,
                        currency: 'USD',
                        impact: 'HIGH',
                        scheduledAtUtc: new Date(Date.now() + 15 * 60_000).toISOString(),
                        blackoutMinutesBefore: 15,
                        blackoutMinutesAfter: 15,
                      },
                    ],
                  });
                }}
                className="px-2 py-1 rounded-lg atlas-glass-subnode hover:border-blue-400/50 text-blue-300 text-[11px] whitespace-nowrap shrink-0"
              >
                Arm 15m Guard
              </button>
            </div>
            <form onSubmit={(e) => void handleAddMacroWindow(e)} className="flex gap-1.5">
              <input
                type="text"
                value={macroTitle}
                onChange={(e) => setMacroTitle(e.target.value)}
                placeholder="Event (e.g. US CPI)"
                className="flex-1 min-w-0 px-2 py-1 rounded-lg atlas-input text-[11px]"
              />
              <input
                type="datetime-local"
                value={macroDateUtc}
                onChange={(e) => setMacroDateUtc(e.target.value)}
                className="px-2 py-1 rounded-lg atlas-input text-[11px]"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-blue-300 text-[11px] whitespace-nowrap shrink-0"
              >
                Add
              </button>
            </form>
          </div>
        </div>

        {/* Isolated Replay & Autopilot Diagnostics */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-200 font-semibold flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5 text-blue-400" />
              <span>Isolated Replay ({replay?.speedMultiplier ?? replaySpeed}x)</span>
            </span>
            <span className="text-[11px] text-blue-300">{replay?.status ?? 'IDLE'}</span>
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            Cursor {replay?.cursorIndex ?? 0}/{replay?.totalBars ?? 0} · Equity:{' '}
            <span className="text-emerald-300">{formatUsd(replay?.isolatedEquityUsd ?? 1000000)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-0.5 p-0.5 atlas-segmented-group rounded-lg w-fit">
            {REPLAY_SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => {
                  setReplaySpeed(spd);
                  void onDispatchCommand('SetReplaySpeed', { speedMultiplier: spd });
                }}
                className={`px-2 py-0.5 rounded-md text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                  (replay?.speedMultiplier ?? replaySpeed) === spd
                    ? 'bg-blue-500/18 border border-blue-500/35 text-blue-200 font-semibold'
                    : 'border border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => void onDispatchCommand('StartReplay', { symbol: selectedSymbol, timeframe, speedMultiplier: replaySpeed })}
              className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 hover:border-emerald-400 text-emerald-300 whitespace-nowrap"
            >
              <Play className="w-3 h-3" />
              <span>Start</span>
            </button>
            <button
              type="button"
              onClick={() => void onDispatchCommand('StepReplay', { steps: 5 })}
              className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg atlas-glass-subnode text-slate-200 whitespace-nowrap"
            >
              <Activity className="w-3 h-3" />
              <span>Step +5</span>
            </button>
            <button
              type="button"
              onClick={() => void onDispatchCommand('PauseReplay')}
              className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg atlas-glass-subnode hover:border-blue-400/50 text-blue-300 whitespace-nowrap"
            >
              <Pause className="w-3 h-3" />
              <span>Pause</span>
            </button>
            <button
              type="button"
              onClick={() => void onDispatchCommand('ResetReplay', { symbol: selectedSymbol, timeframe })}
              className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg atlas-glass-subnode text-slate-300 whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => void onDispatchCommand('RunValidationExperiment', { symbol: selectedSymbol })}
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg atlas-glass-subnode text-slate-200 whitespace-nowrap"
            >
              <Terminal className="w-3.5 h-3.5 text-blue-400" />
              <span>Validate Gates</span>
            </button>
            <button
              type="button"
              onClick={() => void onDispatchCommand('RequestOrderReconciliation')}
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg atlas-glass-subnode hover:border-emerald-400/50 text-emerald-300 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reconcile</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
