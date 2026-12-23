import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, Clock, Plus, RefreshCw, X } from 'lucide-react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type { ConfiguredMacroEvent } from '../domain/mccTelemetry';
import {
  type EconomicCalendarHorizon,
  type EconomicEventCategory11,
  RG04_ECONOMIC_EVENT_CATEGORIES,
  buildEconomicCalendarProjection,
} from '../domain/economicCalendar';
import { ProvenanceBadge } from './ProvenanceBadge';
import { Rg08DecisionTaxonomyPanel } from './Rg08DecisionTaxonomyPanel';

const CATEGORY_SHORT_LABELS: Record<EconomicEventCategory11, string> = {
  CENTRAL_BANK: 'Central Bank',
  INFLATION: 'Inflation (CPI/PCE)',
  EMPLOYMENT: 'Labor & Payrolls',
  GROWTH_GDP: 'Growth & GDP',
  TREASURY_BOND_AUCTION: 'Bond Auctions',
  ENERGY_INVENTORY: 'Energy Supply',
  CORP_MACRO_EARNINGS: 'Macro Earnings',
  EXCHANGE_OUTAGE: 'Exchange Outage',
  GEOPOLITICAL: 'Geopolitical',
  SYSTEMIC_BANKING: 'Banking Stress',
  UGANDA_REGIONAL_BOU: 'Uganda & BoU',
};

const CATEGORY_GROUPS: Array<{
  id: string;
  label: string;
  ids: readonly EconomicEventCategory11[];
}> = [
  {
    id: 'macro',
    label: 'Macro & Monetary',
    ids: ['CENTRAL_BANK', 'INFLATION', 'EMPLOYMENT', 'GROWTH_GDP'],
  },
  {
    id: 'markets',
    label: 'Markets & Liquidity',
    ids: ['TREASURY_BOND_AUCTION', 'ENERGY_INVENTORY', 'CORP_MACRO_EARNINGS', 'EXCHANGE_OUTAGE'],
  },
  {
    id: 'risk',
    label: 'Shocks & Regional',
    ids: ['GEOPOLITICAL', 'SYSTEMIC_BANKING', 'UGANDA_REGIONAL_BOU'],
  },
];

interface EconomicCalendarPanelProps {
  killSwitchActive: boolean;
  dailyLossBreached: boolean;
  authCount?: number;
  rejectionCount?: number;
  onToggleKillSwitch?: (action: 'TRIGGER' | 'RESET', reason?: string) => void;
  onNavigateToExecution?: () => void;
  onRefreshAudit?: () => void;
}

export const EconomicCalendarPanel: React.FC<EconomicCalendarPanelProps> = ({
  killSwitchActive,
  dailyLossBreached,
  authCount,
  rejectionCount,
  onToggleKillSwitch,
  onNavigateToExecution,
  onRefreshAudit,
}) => {
  const { sessionVersion, isAuthenticated } = useAuth();
  const [horizon, setHorizon] = useState<EconomicCalendarHorizon>('MONTHLY');
  const [categoryFilter, setCategoryFilter] = useState<EconomicEventCategory11 | 'ALL'>('ALL');
  const [categoriesOpen, setCategoriesOpen] = useState<boolean>(true);
  const [events, setEvents] = useState<ConfiguredMacroEvent[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const addFormRef = useRef<HTMLFormElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const pendingFocusRef = useRef<boolean>(false);
  const [titleInput, setTitleInput] = useState<string>('');
  const [currencyInput, setCurrencyInput] = useState<string>('USD');
  const [impactInput, setImpactInput] = useState<'HIGH' | 'MEDIUM' | 'LOW'>('HIGH');
  const [blackoutBeforeInput, setBlackoutBeforeInput] = useState<number>(15);
  const [blackoutAfterInput, setBlackoutAfterInput] = useState<number>(20);
  const [scheduledUtcInput, setScheduledUtcInput] = useState<string>(() =>
    new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 16)
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (showAddForm && pendingFocusRef.current) {
      pendingFocusRef.current = false;
      addFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      titleInputRef.current?.focus();
    }
  }, [showAddForm]);

  const openAndFocusAddForm = useCallback(() => {
    if (showAddForm) {
      addFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      titleInputRef.current?.focus();
      return;
    }
    pendingFocusRef.current = true;
    setShowAddForm(true);
  }, [showAddForm]);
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

  const handleScheduleEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) {
      setFeedback('Event title is required.');
      return;
    }
    setFeedback(null);
    const trimmedDate = scheduledUtcInput.trim();
    const parsedMs = Date.parse(trimmedDate.endsWith('Z') ? trimmedDate : `${trimmedDate}Z`);
    if (!trimmedDate || !Number.isFinite(parsedMs)) {
      setFeedback('Please enter a valid UTC date and time.');
      return;
    }
    const isoUtc = new Date(parsedMs).toISOString();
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
            blackoutMinutesBefore: Math.max(0, Math.round(blackoutBeforeInput)),
            blackoutMinutesAfter: Math.max(0, Math.round(blackoutAfterInput)),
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

      {/* RG-08 8-Decision Risk Taxonomy Live Posture & Interactive Console */}
      <Rg08DecisionTaxonomyPanel
        killSwitchActive={killSwitchActive}
        dailyLossBreached={dailyLossBreached}
        activeBlackoutsCount={projection.activeBlackoutsCount}
        authCount={authCount}
        rejectionCount={rejectionCount}
        onToggleKillSwitch={onToggleKillSwitch}
        onNavigateToExecution={onNavigateToExecution}
        onRefreshAudit={onRefreshAudit}
        onOpenAddEvent={openAndFocusAddForm}
      />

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
          ref={addFormRef}
          onSubmit={handleScheduleEvent}
          className="p-3.5 rounded-xl border border-blue-500/25 bg-slate-500/[0.04] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3 text-xs font-mono items-end"
        >
          <div className="lg:col-span-2">
            <label className="text-slate-400 block mb-1">Event Title (e.g. US CPI YoY, BoU CBR)</label>
            <input
              ref={titleInputRef}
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

      {/* Organized 11-Category Directory */}
      {(() => {
        const categoryMap = new Map(RG04_ECONOMIC_EVENT_CATEGORIES.map((c) => [c.id, c]));
        const selectedMeta = categoryFilter === 'ALL' ? null : categoryMap.get(categoryFilter) ?? null;

        return (
          <div className="rounded-xl border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.03] overflow-hidden">
            {/* Compact Toolbar */}
            <div className="px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2 border-b border-slate-200/80 dark:border-slate-700/50">
              <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                <span className="text-[11.5px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
                  Event Categories
                </span>
                <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                  {projection.totalConfiguredCount} scheduled across 11 classes
                </span>
                {selectedMeta && (
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700/90 dark:text-sky-300/85 hover:underline cursor-pointer"
                  >
                    <span>Clear: {CATEGORY_SHORT_LABELS[selectedMeta.id]}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('ALL')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    categoryFilter === 'ALL'
                      ? 'border-sky-500/45 bg-sky-50/80 dark:bg-sky-950/30 text-sky-900 dark:text-sky-100'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  All 11 Categories ({projection.totalConfiguredCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCategoriesOpen((v) => !v)}
                  aria-expanded={categoriesOpen}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-slate-500/10 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>{categoriesOpen ? 'Hide' : 'Browse'}</span>
                  {categoriesOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Tidy 3-Group Grid */}
            {categoriesOpen && (
              <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200/80 dark:divide-slate-700/50">
                {CATEGORY_GROUPS.map((group) => (
                  <div key={group.id} className="p-3 space-y-1.5">
                    <div className="px-2 pb-1 text-[10.5px] font-semibold text-[var(--text-muted)] tracking-wide">
                      {group.label}
                    </div>
                    <div className="space-y-0.5">
                      {group.ids.map((id) => {
                        const cat = categoryMap.get(id);
                        if (!cat) return null;
                        const count = projection.countsByCategory[id] ?? 0;
                        const isSelected = categoryFilter === id;

                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              setCategoryFilter((prev) => (prev === id ? 'ALL' : id))
                            }
                            aria-pressed={isSelected}
                            title={`${cat.label} · Blackout −${cat.defaultBlackoutBeforeMin}/+${cat.defaultBlackoutAfterMin}m`}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer border ${
                              isSelected
                                ? 'border-sky-500/45 bg-sky-50/80 dark:bg-sky-950/30 text-sky-950 dark:text-sky-100'
                                : 'border-transparent hover:bg-slate-200/50 dark:hover:bg-slate-800/50 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block text-[11.5px] font-medium truncate leading-tight">
                                {CATEGORY_SHORT_LABELS[id]}
                              </span>
                              <span className="block text-[10px] font-mono text-[var(--text-muted)] truncate">
                                −{cat.defaultBlackoutBeforeMin}/+{cat.defaultBlackoutAfterMin}m ·{' '}
                                {cat.defaultImpact === 'LOW' ? 'Low' : cat.defaultImpact === 'MEDIUM' ? 'Med' : 'High'}
                              </span>
                            </span>
                            <span
                              className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 px-1.5 py-0.5 rounded ${
                                isSelected
                                  ? 'text-sky-800 dark:text-sky-200'
                                  : count > 0
                                  ? 'text-emerald-700/90 dark:text-emerald-300/85'
                                  : 'text-[var(--text-muted)]/75'
                              }`}
                            >
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Selected Category Context Footer */}
            {selectedMeta && (
              <div className="px-3.5 py-2 border-t border-slate-200/80 dark:border-slate-700/50 bg-sky-50/40 dark:bg-sky-950/15 flex items-center justify-between flex-wrap gap-2 text-[11px]">
                <div className="text-[var(--text-secondary)] min-w-0">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {selectedMeta.label}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {' · '}
                    {selectedMeta.affectedAssetClasses.join(', ')}
                    {' · '}Default blackout −{selectedMeta.defaultBlackoutBeforeMin}/+
                    {selectedMeta.defaultBlackoutAfterMin}m
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImpactInput(selectedMeta.defaultImpact);
                    setBlackoutBeforeInput(selectedMeta.defaultBlackoutBeforeMin);
                    setBlackoutAfterInput(selectedMeta.defaultBlackoutAfterMin);
                    setCurrencyInput(
                      selectedMeta.id === 'UGANDA_REGIONAL_BOU' ? 'UGX' : 'USD'
                    );
                    openAndFocusAddForm();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-sky-500/40 bg-sky-50/90 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 hover:bg-sky-100/80 dark:hover:bg-sky-900/40 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>Schedule in Category</span>
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* Scheduled Events Table */}
      {projection.visibleEvents.length === 0 ? (
        <div className="p-4 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400">
          {categoryFilter !== 'ALL' && (projection.countsByCategory[categoryFilter] ?? 0) > 0 ? (
            <>
              {projection.countsByCategory[categoryFilter]} scheduled{' '}
              <strong className="text-slate-200">{CATEGORY_SHORT_LABELS[categoryFilter]}</strong>{' '}
              event{projection.countsByCategory[categoryFilter] === 1 ? '' : 's'} fall outside the{' '}
              {horizon} window. Switch horizon to <strong className="text-slate-200">Monthly</strong>{' '}
              or <strong className="text-slate-200">7–90d</strong> to view them.
            </>
          ) : (
            <>
              No operator-scheduled macro events inside the {horizon} window. Use{' '}
              <strong className="text-slate-200">Schedule Event</strong> to register FOMC, CPI, NFP,
              or Bank of Uganda CBR blackout windows.
            </>
          )}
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
                  <td className="py-2.5 px-3 text-slate-200 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                      <span>{ev.eatTimeDisplay}</span>
                    </div>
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
