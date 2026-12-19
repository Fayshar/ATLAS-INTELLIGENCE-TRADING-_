import React, { useMemo, useState } from 'react';
import {
  ATLAS_100_DASHBOARDS,
  DASHBOARD_DOMAINS,
  searchDashboards,
  summarizeDashboardRegistry,
  type DashboardDomainId,
  type DashboardSpec,
} from '../domain/dashboardRegistry';
import type { MarketAsset } from '../types/atlas';
import { CognitiveIntelligencePanel } from './CognitiveIntelligencePanel';
import { AlgorithmsCrosswalkPanel } from './AlgorithmsCrosswalkPanel';
import { ArrowRight, Brain, Grid, Layers, Search } from 'lucide-react';

type HubMode = 'DIRECTORY' | 'COGNITIVE_LIVE' | 'ALGORITHMS_LIVE';

interface DashboardEvolutionHubViewProps {
  onSelectDashboard: (spec: DashboardSpec) => void;
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset?: (asset: MarketAsset) => void;
}

export const DashboardEvolutionHubView: React.FC<DashboardEvolutionHubViewProps> = ({
  onSelectDashboard,
  assets,
  selectedAsset,
  onSelectAsset,
}) => {
  const [hubMode, setHubMode] = useState<HubMode>('DIRECTORY');
  const [domainFilter, setDomainFilter] = useState<DashboardDomainId | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const summary = useMemo(() => summarizeDashboardRegistry(), []);
  const filteredDashboards = useMemo(
    () => searchDashboards(searchQuery, domainFilter),
    [searchQuery, domainFilter]
  );

  return (
    <div className="space-y-4">
      {/* Header & Mode Switcher */}
      <section className="rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Grid className="w-4 h-4 text-blue-300 shrink-0" />
              <span className="text-blue-300 font-semibold">ATLAS-CIDE-ARCH-001 · CIDE-04</span>
              <span>·</span>
              <span className="tabular-nums">
                {summary.totalDashboards} Addressable Views · {summary.coveredDeskTabsCount} Primary Workspaces · PF01–PF16 Modularized
              </span>
            </div>
            <h1 className="text-lg font-bold text-slate-100 tracking-tight">
              Unified 100-Dashboard Telemetry Registry &amp; Live Intelligence Workbench
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg atlas-segmented-group text-xs font-mono">
            <button
              type="button"
              onClick={() => setHubMode('DIRECTORY')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border ${
                hubMode === 'DIRECTORY'
                  ? 'atlas-nav-active text-blue-200 font-semibold border-blue-500/35'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>All {ATLAS_100_DASHBOARDS.length} Dashboards</span>
            </button>
            <button
              type="button"
              onClick={() => setHubMode('COGNITIVE_LIVE')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border ${
                hubMode === 'COGNITIVE_LIVE'
                  ? 'atlas-nav-active text-blue-200 font-semibold border-blue-500/35'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span>Cognitive Calibration &amp; KG</span>
            </button>
            <button
              type="button"
              onClick={() => setHubMode('ALGORITHMS_LIVE')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border ${
                hubMode === 'ALGORITHMS_LIVE'
                  ? 'atlas-nav-active text-blue-200 font-semibold border-blue-500/35'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>18 Algorithms &amp; Kernel</span>
            </button>
          </div>
        </div>

        {/* Summary Strip (Single Elevation, Zero Pills, Tabular Numerals) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums pt-1">
          <div className="rounded-lg atlas-glass-subnode p-3">
            <div className="text-[11px] text-slate-400">Total Addressable Views</div>
            <div className="text-base font-bold text-blue-300 mt-0.5">{summary.totalDashboards}</div>
            <div className="text-[11px] text-slate-500">DASH-001 through DASH-100</div>
          </div>
          <div className="rounded-lg atlas-glass-subnode p-3">
            <div className="text-[11px] text-slate-400">Primary EADI Workspaces</div>
            <div className="text-base font-bold text-slate-100 mt-0.5">{summary.primaryWorkspaceCount}</div>
            <div className="text-[11px] text-slate-500">{summary.coveredDeskTabsCount} DeskTabs Preserved</div>
          </div>
          <div className="rounded-lg atlas-glass-subnode p-3">
            <div className="text-[11px] text-slate-400">Live API-Backed Views</div>
            <div className="text-base font-bold text-emerald-300 mt-0.5">{summary.liveApiBackedCount}</div>
            <div className="text-[11px] text-slate-500">Zero Fabricated Telemetry</div>
          </div>
          <div className="rounded-lg atlas-glass-subnode p-3">
            <div className="text-[11px] text-slate-400">PIDCP Forensic Modules</div>
            <div className="text-base font-bold text-blue-300 mt-0.5">{summary.forensicModuleCount}</div>
            <div className="text-[11px] text-slate-500">Modularized PF01–PF16</div>
          </div>
        </div>
      </section>

      {hubMode === 'COGNITIVE_LIVE' && (
        <CognitiveIntelligencePanel
          assets={assets}
          selectedAsset={selectedAsset}
          onSelectAsset={onSelectAsset}
        />
      )}

      {hubMode === 'ALGORITHMS_LIVE' && <AlgorithmsCrosswalkPanel />}

      {hubMode === 'DIRECTORY' && (
        <section className="rounded-xl atlas-glass-panel p-5 space-y-4">
          {/* Domain & Search Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
              <button
                type="button"
                onClick={() => setDomainFilter('ALL')}
                className={`atlas-glass-subnode px-2.5 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  domainFilter === 'ALL'
                    ? 'border-blue-500/50 bg-blue-500/18 text-blue-200 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All ({summary.totalDashboards})
              </button>
              {DASHBOARD_DOMAINS.map((dom) => {
                const count =
                  summary.domainBreakdown.find((b) => b.domain === dom.id)?.count ?? 0;
                const active = domainFilter === dom.id;
                return (
                  <button
                    key={dom.id}
                    type="button"
                    onClick={() => setDomainFilter(dom.id)}
                    className={`atlas-glass-subnode px-2.5 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-blue-500/50 bg-blue-500/18 text-blue-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {dom.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="relative text-xs font-mono">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search DASH-001, PF01, KG, VaR..."
                aria-label="Filter 100-dashboard directory"
                className="atlas-input pl-8 pr-3 py-1.5 rounded-lg w-64 text-xs"
              />
            </div>
          </div>

          {/* Flat High-Density Dashboard Grid */}
          {filteredDashboards.length === 0 ? (
            <div className="p-8 text-center border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400">
              No dashboards match your current domain or search query.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg">
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase">
                    <th className="py-2.5 px-3 w-24 whitespace-nowrap">ID</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Dashboard Title &amp; Purpose</th>
                    <th className="py-2.5 px-3 w-44 whitespace-nowrap">Domain</th>
                    <th className="py-2.5 px-3 w-52 whitespace-nowrap">Live API Binding</th>
                    <th className="py-2.5 px-3 w-28 text-right whitespace-nowrap">Launch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {filteredDashboards.map((spec) => (
                    <tr key={spec.dashId} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 px-3 font-bold text-blue-300 align-top">
                        {spec.dashId}
                        <div className="text-[10px] text-slate-500 font-normal">
                          EADI-{String(spec.eadiModuleNumber).padStart(2, '0')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-sans text-xs font-semibold text-slate-100">
                          {spec.title}
                        </div>
                        <div className="font-sans text-[11px] text-slate-400 mt-0.5">
                          {spec.description}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1">
                          Fields: {spec.telemetryFields.join(' · ')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top text-slate-300">
                        <div>{spec.domainLabel}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {spec.mappedDeskTab}
                          {spec.subViewKey ? ` · ${spec.subViewKey}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top text-[11px] text-emerald-300">
                        <div>{spec.endpoint}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{spec.status}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right align-top">
                        <button
                          type="button"
                          onClick={() => onSelectDashboard(spec)}
                          className="atlas-glass-subnode inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:border-blue-500/50 text-blue-300 font-semibold transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>Open</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
