import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type { ConfiguredMacroEvent } from '../domain/mccTelemetry';
import {
  type EconomicCalendarHorizon,
  type EconomicEventCategory11,
  RG04_ECONOMIC_EVENT_CATEGORIES,
  buildEconomicCalendarProjection,
} from '../domain/economicCalendar';
import {
  type RgDecisionOutcome8,
  classifyRiskGuardianDecision8,
} from '../domain/riskAuthorization';
import { ProvenanceBadge } from './ProvenanceBadge';

interface EconomicCalendarPanelProps {
  killSwitchActive: boolean;
  dailyLossBreached: boolean;
}

const OUTCOME_LABELS: Record<RgDecisionOutcome8, { tone: string; summary: string }> = {
  APPROVE: { tone: 'text-emerald-400 border-emerald-800/70 bg-emerald-950/40', summary: 'Full risk clearance' },
  APPROVE_WITH_RESTRICTIONS: { tone: 'text-blue-300 border-blue-700/70 bg-blue-950/40', summary: 'Paper/Shadow bounds active' },
  WAIT: { tone: 'text-blue-300 border-blue-800/70 bg-blue-950/40', summary: 'Hold non-reducing entries' },
  REJECT: { tone: 'text-rose-300 border-rose-800/70 bg-rose-950/40', summary: 'Trade rejected by gate' },
  RESTRICT: { tone: 'text-blue-300 border-blue-700/70 bg-blue-950/50', summary: 'Size/horizon throttled' },
  SUSPEND: { tone: 'text-rose-300 border-rose-700/70 bg-rose-950/50', summary: 'Venue/strategy suspended' },
  HALT: { tone: 'text-rose-200 border-rose-600 bg-rose-900/50', summary: 'Hard kill/drawdown halt' },
  REASSESS: { tone: 'text-indigo-300 border-indigo-700/70 bg-indigo-950/40', summary: 'Vol shock re-evaluation' },
};

export const EconomicCalendarPanel: React.FC<EconomicCalendarPanelProps> = ({
  killSwitchActive,
  dailyLossBreached,
}) => {
  const { sessionVersion, isAuthenticated } = useAuth();
  const [horizon, setHorizon] = useState<EconomicCalendarHorizon>('MONTHLY');
  const [categoryFilter, setCategoryFilter] = useState<EconomicEventCategory11 | 'ALL'>('ALL');
  const [events, setEvents] = useState<ConfiguredMacroEvent[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [titleInput, setTitleInput] = useState<string>('');
  const [currencyInput, setCurrencyInput] = useState<string>('USD');
  const [impactInput, setImpactInput] = useState<'HIGH' | 'MEDIUM' | 'LOW'>('HIGH');
  const [scheduledUtcInput, setScheduledUtcInput] = useState<string>(() =>
    new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 16)
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [fundamentalSources, setFundamentalSources] = useState<
    Array<{
      sourceId: string;
      upstreamOriginId: string;
      displayName: string;
      tier: string;
      license: string;
      redistributionAllowed: boolean;
      enabled: boolean;
    }>
  >([]);
  const [fundamentalWindows, setFundamentalWindows] = useState<
    Array<{
      eventId: string;
      title: string;
      importance: string;
      status: string;
      activeStartIso: string;
      activeEndIso: string;
      clusterId?: string;
    }>
  >([]);

  const loadMacroEvents = useCallback(async () => {
    setLoading(true);
    try {
      const [mccRes, fundRes] = await Promise.all([
        isAuthenticated ? authorizedFetch('/api/mcc/projection') : Promise.resolve(null),
        fetch('/api/fundamental/overview'),
      ]);
      if (mccRes) {
        const data = await safeParseJson<{
          success?: boolean;
          projection?: { configuredMacroEvents?: ConfiguredMacroEvent[] };
        }>(mccRes);
        if (mccRes.ok && data.success && Array.isArray(data.projection?.configuredMacroEvents)) {
          setEvents(data.projection.configuredMacroEvents);
        }
      }
      if (fundRes.ok) {
        const fData = await safeParseJson<{
          success?: boolean;
          sources?: typeof fundamentalSources;
          eventWindows?: typeof fundamentalWindows;
        }>(fundRes);
        if (fData.success) {
          setFundamentalSources(fData.sources ?? []);
          setFundamentalWindows(fData.eventWindows ?? []);
        }
      }
    } catch {
      // Retain existing schedule if unauthenticated
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadMacroEvents();
  }, [sessionVersion, loadMacroEvents]);

  const projection = useMemo(
    () =>
      buildEconomicCalendarProjection({
        configuredEvents: events,
        horizon,
        categoryFilter,
      }),
    [events, horizon, categoryFilter]
  );

  const rg8Preview = useMemo(
    () =>
      classifyRiskGuardianDecision8({
        authorized: !killSwitchActive && !dailyLossBreached,
        killSwitchActive,
        dailyLossBreached,
        executionMode: 'PAPER',
        macroBlackoutActive: projection.activeBlackoutsCount > 0,
        calibrationSampleCount: 18,
      }),
    [killSwitchActive, dailyLossBreached, projection.activeBlackoutsCount]
  );

  const handleScheduleEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) {
      setFeedback('Event title is required.');
      return;
    }
    setFeedback(null);
    const isoUtc = scheduledUtcInput.endsWith('Z')
      ? scheduledUtcInput
      : `${scheduledUtcInput}:00Z`;
    try {
      const res = await authorizedFetch('/api/mcc/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CONFIGURE_MACRO_EVENT',
          payload: {
            title: titleInput.trim(),
            currency: currencyInput.trim().toUpperCase() || 'USD',
            impact: impactInput,
            scheduledAtUtc: isoUtc,
            blackoutMinutesBefore: 15,
            blackoutMinutesAfter: 20,
          },
        }),
      });
      const data = await safeParseJson<{ success?: boolean; reason?: string; error?: string }>(res);
      if (!res.ok || !data.success) {
        setFeedback(
          data.reason ||
            data.error ||
            `Failed to schedule macro event (HTTP ${res.status}). Requires Risk Officer or Owner.`
        );
        return;
      }
      setTitleInput('');
      setShowAddForm(false);
      setFeedback('RG-04 macro event blackout window scheduled cleanly.');
      await loadMacroEvents();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save macro event.');
    }
  };

  return (
    <section
      aria-label="RG-04 Economic Event Calendar and RG-08 Decision Taxonomy"
      className="p-5 atlas-glass-panel rounded-xl space-y-4"
    >
      {/* Header & Horizon Switcher */}
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Calendar className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-100">
              RG-04 Global Economic Event Calendar (11 Categories · UTC Stored · Africa/Kampala EAT Rendered)
            </h3>
            <ProvenanceBadge
              tag={events.length > 0 ? 'PAPER' : 'UNAVAILABLE'}
              label={`${projection.categoriesCount} CATEGORIES`}
            />
          </div>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            As Of: {projection.asOfEat.slice(0, 16).replace('T', ' ')} EAT ({projection.asOfUtc.slice(11, 16)} UTC)
            {' · '}Active Blackouts:{' '}
            <span className={projection.activeBlackoutsCount > 0 ? 'text-blue-300 font-bold' : 'text-emerald-400'}>
              {projection.activeBlackoutsCount}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg">
            {(
              [
                { id: 'DAILY', label: 'Daily' },
                { id: 'WEEKLY', label: 'Weekly' },
                { id: 'MONTHLY', label: 'Monthly' },
                { id: 'HORIZON_7_90D', label: '7–90d' },
              ] as const
            ).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setHorizon(h.id)}
                className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  horizon === h.id
                    ? 'atlas-nav-active text-blue-200 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="atlas-glass-subnode px-2.5 py-1.5 text-xs font-mono rounded-lg text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-blue-400" />
            <span>Schedule Event</span>
          </button>

          <button
            type="button"
            onClick={() => void loadMacroEvents()}
            disabled={loading}
            aria-label="Refresh Economic Calendar"
            className="atlas-glass-subnode p-1.5 rounded-lg text-slate-300 hover:text-blue-300 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* RG-08 8-Decision Risk Taxonomy Live Posture */}
      <div className="border-t border-slate-300/70 dark:border-slate-700/60 pt-3.5 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
          <span className="font-bold text-slate-200 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-blue-400" />
            RG-08 8-Decision Risk Taxonomy Posture:
            <span className={`font-bold ${OUTCOME_LABELS[rg8Preview.outcome].tone.split(' ')[0]}`}>
              {rg8Preview.outcome}
            </span>
          </span>
          <span className="text-slate-400">{rg8Preview.reasons.join(' · ')}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 text-[10px] font-mono">
          {(Object.keys(OUTCOME_LABELS) as RgDecisionOutcome8[]).map((out) => (
            <div
              key={out}
              className={`px-2 py-1.5 rounded-lg border transition-colors ${
                rg8Preview.outcome === out
                  ? OUTCOME_LABELS[out].tone
                  : 'border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-slate-500'
              }`}
            >
              <div className="font-bold truncate">{out}</div>
              <div className="truncate opacity-80">{OUTCOME_LABELS[out].summary}</div>
            </div>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-xs font-mono text-blue-300 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-white underline whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleScheduleEvent}
          className="p-3.5 rounded-xl border border-blue-500/25 bg-slate-500/[0.04] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3 text-xs font-mono items-end"
        >
          <div className="lg:col-span-2">
            <label className="text-slate-400 block mb-1">Event Title (e.g. US CPI YoY, BoU CBR)</label>
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="FOMC Rate Decision"
              className="atlas-input w-full px-2.5 py-1.5 rounded-lg"
              required
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Currency</label>
            <input
              type="text"
              value={currencyInput}
              onChange={(e) => setCurrencyInput(e.target.value)}
              className="atlas-input w-full px-2.5 py-1.5 rounded-lg uppercase"
              maxLength={6}
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">UTC Schedule</label>
            <input
              type="datetime-local"
              value={scheduledUtcInput}
              onChange={(e) => setScheduledUtcInput(e.target.value)}
              className="atlas-input w-full px-2 py-1.5 rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={impactInput}
              onChange={(e) => setImpactInput(e.target.value as 'HIGH' | 'MEDIUM' | 'LOW')}
              className="atlas-input px-2 py-1.5 rounded-lg"
            >
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>
            <button
              type="submit"
              className="atlas-btn-primary px-3 py-1.5 font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              Add Blackout
            </button>
          </div>
        </form>
      )}

      {/* 11-Category Filter Strip */}
      <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono">
        <button
          type="button"
          onClick={() => setCategoryFilter('ALL')}
          className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
            categoryFilter === 'ALL'
              ? 'atlas-nav-active text-blue-200 font-semibold'
              : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
          }`}
        >
          All 11 Categories ({projection.totalConfiguredCount})
        </button>
        {RG04_ECONOMIC_EVENT_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategoryFilter(cat.id)}
            className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === cat.id
                ? 'atlas-nav-active text-blue-200 font-semibold'
                : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
            }`}
            title={cat.label}
          >
            {cat.id.replace(/_/g, ' ')} ({projection.countsByCategory[cat.id] ?? 0})
          </button>
        ))}
      </div>

      {/* Scheduled Events Table */}
      {projection.visibleEvents.length === 0 ? (
        <div className="p-4 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400">
          No operator-scheduled macro events inside the {horizon} window. Use <strong className="text-slate-200">Schedule Event</strong> to register FOMC, CPI, NFP, or Bank of Uganda CBR blackout windows.
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl bg-slate-500/[0.04]">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead>
              <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase">
                <th className="py-2.5 px-3 whitespace-nowrap">Event</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Category</th>
                <th className="py-2.5 px-3 whitespace-nowrap">CCY</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Kampala (EAT UTC+3)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">UTC Storage</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Blackout Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {projection.visibleEvents.map((ev) => (
                <tr key={ev.eventId} className="hover:bg-blue-500/5 transition-colors">
                  <td className="py-2.5 px-3 font-semibold text-slate-200">{ev.title}</td>
                  <td className="py-2.5 px-3 text-slate-400">{ev.category}</td>
                  <td className="py-2.5 px-3 text-blue-300 font-bold">{ev.currency}</td>
                  <td className="py-2.5 px-3 text-slate-200 flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                    <span>{ev.eatTimeDisplay}</span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-400">{ev.utcDisplay}</td>
                  <td className="py-2.5 px-3 text-right">
                    <span
                      className={`font-bold ${
                        ev.inBlackoutWindow ? 'text-blue-300' : 'text-emerald-400'
                      }`}
                    >
                      {ev.inBlackoutWindow
                        ? `BLACKOUT (-${ev.blackoutMinutesBefore}/+${ev.blackoutMinutesAfter}m)`
                        : `T${ev.minutesUntil >= 0 ? `+${ev.minutesUntil}m` : `${ev.minutesUntil}m`}`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* FAD-001 Fundamental Source Registry & Redistribution Policy */}
      {fundamentalSources.length > 0 && (
        <div className="border-t border-slate-300/70 dark:border-slate-700/60 pt-3.5 space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
            <span className="font-bold text-slate-200">
              FAD-001 Registered Fundamental Data Origins ({fundamentalSources.filter((s) => s.enabled).length}/
              {fundamentalSources.length} Enabled · {fundamentalWindows.length} RG-04 Windows Tracked)
            </span>
            <span className="text-slate-400">
              SSRF Host Allowlist + Redistribution Gate Enforced
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04] text-[11px] font-mono">
            {fundamentalSources.map((src) => (
              <div
                key={src.sourceId}
                className="p-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-slate-200 font-semibold truncate">{src.sourceId}</div>
                  <div className="text-slate-500 truncate">{src.upstreamOriginId}</div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={
                      src.redistributionAllowed ? 'text-emerald-400' : 'text-blue-300'
                    }
                  >
                    {src.license}
                  </div>
                  <div className={src.enabled ? 'text-blue-300' : 'text-rose-400'}>
                    {src.enabled ? src.tier : 'SUSPENDED'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
