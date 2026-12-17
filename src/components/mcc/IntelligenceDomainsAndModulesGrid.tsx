import React from 'react';
import type { DeskTab } from '../../types/atlas';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Calculator,
  Compass,
  Cpu,
  Database,
  FileSearch,
  FlaskConical,
  Globe,
  Handshake,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  TrendingUp,
  Zap,
  type LucideIcon,
} from 'lucide-react';

interface DomainCardItem {
  id: string;
  label: string;
  tab: DeskTab;
  subViewKey?: string;
  tone: 'blue' | 'emerald' | 'violet' | 'cyan' | 'amber';
  icon: LucideIcon;
  meta: string;
}

interface CoreModuleItem {
  id: string;
  title: string;
  subtitle: string;
  tab: DeskTab;
  subViewKey?: string;
  tone: 'blue' | 'emerald' | 'violet' | 'cyan' | 'amber';
  icon: LucideIcon;
}

export interface IntelligenceDomainsAndModulesGridProps {
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  selectedSymbol: string;
  dominantRegime: string;
  openPositionsCount: number;
  awaitingApprovalsCount: number;
  openIncidentsCount: number;
  strategiesCount: number;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

const TONE_CLASS: Record<DomainCardItem['tone'], string> = {
  blue: 'atlas-tile-blue',
  emerald: 'atlas-tile-emerald',
  violet: 'atlas-tile-violet',
  cyan: 'atlas-tile-cyan',
  amber: 'atlas-tile-amber',
};

const ICON_COLOR: Record<DomainCardItem['tone'], string> = {
  blue: 'text-blue-600 dark:text-blue-400',
  emerald: 'text-emerald-600 dark:text-emerald-400',
  violet: 'text-violet-600 dark:text-violet-400',
  cyan: 'text-cyan-600 dark:text-cyan-400',
  amber: 'text-amber-600 dark:text-amber-400',
};

export const IntelligenceDomainsAndModulesGrid: React.FC<IntelligenceDomainsAndModulesGridProps> = ({
  streamStatus,
  selectedSymbol,
  dominantRegime,
  openPositionsCount,
  awaitingApprovalsCount,
  openIncidentsCount,
  strategiesCount,
  onNavigateTab,
}) => {
  const domains: DomainCardItem[] = [
    {
      id: 'DOM-01',
      label: 'Market Intelligence',
      tab: 'MARKET_OBSERVATORY',
      tone: 'blue',
      icon: TrendingUp,
      meta: `${selectedSymbol} · ${dominantRegime}`,
    },
    {
      id: 'DOM-02',
      label: 'Research & Discovery',
      tab: 'QUANTITATIVE_RESEARCH',
      tone: 'emerald',
      icon: Search,
      meta: 'QRL & Hypothesis Lab',
    },
    {
      id: 'DOM-03',
      label: 'Relationship Intelligence',
      tab: 'SHARED_COLLAB',
      tone: 'violet',
      icon: Handshake,
      meta: 'Cross-Asset Topology',
    },
    {
      id: 'DOM-04',
      label: 'Analytical Intelligence',
      tab: 'PNL_FORENSICS',
      tone: 'cyan',
      icon: Calculator,
      meta: 'MCDE & PF01–16',
    },
    {
      id: 'DOM-05',
      label: 'Strategy Intelligence',
      tab: 'STRATEGY_LAB',
      tone: 'amber',
      icon: Compass,
      meta: `${strategiesCount} Registered`,
    },
    {
      id: 'DOM-06',
      label: 'Decision Intelligence',
      tab: 'AI_INTELLIGENCE',
      subViewKey: 'SUPERVISORY_AACI',
      tone: 'blue',
      icon: Scale,
      meta: `${awaitingApprovalsCount} Queued`,
    },
    {
      id: 'DOM-07',
      label: 'Risk Guardian Intelligence',
      tab: 'RISK_CAPITAL',
      subViewKey: 'SURVIVAL_CEI_GATES',
      tone: 'emerald',
      icon: ShieldCheck,
      meta: 'Sole Capital Authority',
    },
    {
      id: 'DOM-08',
      label: 'Execution Intelligence',
      tab: 'EXECUTION_DESK',
      tone: 'violet',
      icon: Zap,
      meta: `${openPositionsCount} Open Lots`,
    },
    {
      id: 'DOM-09',
      label: 'Portfolio Intelligence',
      tab: 'URA_LEDGER',
      tone: 'cyan',
      icon: Database,
      meta: 'USD + UGX Ledger',
    },
    {
      id: 'DOM-10',
      label: 'Learning & Evolution',
      tab: 'CLOUD_AUTONOMY',
      tone: 'amber',
      icon: BookOpen,
      meta: 'MAS L0–L2 Guarded',
    },
    {
      id: 'DOM-11',
      label: 'Operational Intelligence',
      tab: 'SYSTEM_ADMIN',
      subViewKey: 'SECURITY_FIREWALL',
      tone: 'blue',
      icon: Settings,
      meta: 'USF & Control Plane',
    },
    {
      id: 'DOM-12',
      label: 'Global Intelligence',
      tab: 'MARKET_HEATMAP',
      tone: 'emerald',
      icon: Globe,
      meta: 'Multi-Venue Macro',
    },
    {
      id: 'DOM-13',
      label: 'Economic Intelligence',
      tab: 'INSTRUMENT_MASTER',
      tone: 'violet',
      icon: BarChart3,
      meta: 'RG-04 Event Feeds',
    },
  ];

  const coreModules: CoreModuleItem[] = [
    {
      id: 'MOD-AI',
      title: 'AI Intelligence',
      subtitle: 'Adaptive Learning & Inference',
      tab: 'AI_INTELLIGENCE',
      tone: 'blue',
      icon: Bot,
    },
    {
      id: 'MOD-PF',
      title: 'PnL Forensics',
      subtitle: 'PF01–16 Performance Analysis',
      tab: 'PNL_FORENSICS',
      tone: 'emerald',
      icon: FileSearch,
    },
    {
      id: 'MOD-SL',
      title: 'Strategy Lab',
      subtitle: 'Research & Validation',
      tab: 'STRATEGY_LAB',
      tone: 'violet',
      icon: FlaskConical,
    },
    {
      id: 'MOD-QR',
      title: 'Quant Research',
      subtitle: 'Modeling & Discovery',
      tab: 'QUANTITATIVE_RESEARCH',
      tone: 'cyan',
      icon: Cpu,
    },
    {
      id: 'MOD-SMS',
      title: 'SMS Monitor',
      subtitle: openIncidentsCount > 0 ? `${openIncidentsCount} Alert(s) Active` : 'System Health & Alerts',
      tab: 'SMS_MONITOR',
      tone: 'amber',
      icon: Activity,
    },
  ];

  const liveStreamLabel =
    streamStatus === 'CONNECTED'
      ? 'Live'
      : streamStatus === 'RECONNECTING'
      ? 'Reconnecting'
      : 'Offline';

  return (
    <div className="space-y-4">
      {/* ATLAS Intelligence Domains (13) */}
      <section
        aria-label="ATLAS Intelligence Domains"
        className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            ATLAS Intelligence Domains <span className="text-slate-400 font-mono text-xs">(13)</span>
          </h2>
          <div className="flex items-center gap-1.5 text-xs font-mono">
            <span
              className={`w-2 h-2 rounded-full ${
                streamStatus === 'CONNECTED'
                  ? 'bg-emerald-400'
                  : streamStatus === 'RECONNECTING'
                  ? 'bg-amber-400'
                  : 'bg-rose-400'
              }`}
              aria-hidden="true"
            />
            <span
              className={
                streamStatus === 'CONNECTED'
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : streamStatus === 'RECONNECTING'
                  ? 'text-amber-600 dark:text-amber-300 font-semibold'
                  : 'text-rose-600 dark:text-rose-400 font-semibold'
              }
            >
              {liveStreamLabel}
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
            {domains.slice(0, 6).map((dom) => {
              const Icon = dom.icon;
              return (
                <button
                  key={dom.id}
                  type="button"
                  onClick={() => onNavigateTab?.(dom.tab, dom.subViewKey)}
                  title={`${dom.label} — ${dom.meta}`}
                  className={`${TONE_CLASS[dom.tone]} rounded-lg p-2.5 flex flex-col items-center justify-center text-center gap-1.5 transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 min-h-[84px]`}
                >
                  <Icon className={`w-5 h-5 ${ICON_COLOR[dom.tone]} shrink-0`} />
                  <span className="text-[11px] font-semibold leading-tight text-slate-900 dark:text-slate-100 line-clamp-2">
                    {dom.label}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5">
            {domains.slice(6).map((dom, idx) => {
              const Icon = dom.icon;
              const mobileLast = idx === 6 ? 'col-span-2 sm:col-span-1' : '';
              return (
                <button
                  key={dom.id}
                  type="button"
                  onClick={() => onNavigateTab?.(dom.tab, dom.subViewKey)}
                  title={`${dom.label} — ${dom.meta}`}
                  className={`${TONE_CLASS[dom.tone]} ${mobileLast} rounded-lg p-2.5 flex flex-col items-center justify-center text-center gap-1.5 transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 min-h-[84px]`}
                >
                  <Icon className={`w-5 h-5 ${ICON_COLOR[dom.tone]} shrink-0`} />
                  <span className="text-[11px] font-semibold leading-tight text-slate-900 dark:text-slate-100 line-clamp-2">
                    {dom.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ATLAS Core Modules (5) */}
      <section
        aria-label="ATLAS Core Modules"
        className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            ATLAS Core Modules <span className="text-slate-400 font-mono text-xs">(5)</span>
          </h2>
          <span className="text-[11px] font-mono text-slate-400">
            Click module to launch workspace
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {coreModules.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onNavigateTab?.(mod.tab, mod.subViewKey)}
                className={`${TONE_CLASS[mod.tone]} rounded-lg p-3.5 flex flex-col items-center justify-center text-center gap-1.5 transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
              >
                <Icon className={`w-5 h-5 ${ICON_COLOR[mod.tone]} shrink-0`} />
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {mod.title}
                </span>
                <span className="text-[10px] text-slate-600 dark:text-slate-300 leading-tight line-clamp-2">
                  {mod.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
