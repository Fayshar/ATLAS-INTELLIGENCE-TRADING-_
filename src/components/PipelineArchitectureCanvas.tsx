import React, { useMemo, useState } from 'react';
import type { DeskTab } from '../types/atlas';
import type { InvestigationRequest } from '../domain/architectureGovernanceContracts';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  Cloud,
  Cpu,
  Database,
  FileSearch,
  FlaskConical,
  FolderGit2,
  GitBranch,
  Layers,
  Network,
  Radio,
  RefreshCw,
  Scale,
  Server,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Workflow,
  ChevronDown,
  ChevronUp,
  Compass,
} from 'lucide-react';

export interface PipelineTelemetrySummary {
  symbol?: string;
  timeframe?: string;
  assetsCount?: number;
  streamStatus?: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  ingestionRateMsgSec?: number;
  dataQualityScore?: number;
  connectedBrokersCount?: number;
  totalBrokersCount?: number;
  autopilotCycles?: number;
  overallHealthState?: string;
  killSwitchState?: string;
  operatingMode?: string;
  openAlertsCount?: number;
}

interface PipelineArchitectureCanvasProps {
  activeTab: DeskTab;
  onNavigateTab: (tab: DeskTab) => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
  telemetry?: PipelineTelemetrySummary;
  defaultCollapsed?: boolean;
  title?: string;
}

interface PipelineSubNode {
  id: string;
  label: string;
  sublabel: string;
  targetTab: DeskTab;
  icon: React.ComponentType<{ className?: string }>;
}

interface PipelineStageSpec {
  stageNumber: string;
  id: 'DATA_SOURCES' | 'INGESTION' | 'FEATURE_STORE' | 'TRAINING_REGISTRY' | 'INFERENCE' | 'DECISION';
  title: string;
  tabs: DeskTab[];
  metricText?: string;
  nodes: PipelineSubNode[];
}

export const PipelineArchitectureCanvas: React.FC<PipelineArchitectureCanvasProps> = ({
  activeTab,
  onNavigateTab,
  onOpenInvestigation,
  telemetry,
  defaultCollapsed = false,
  title = 'End-to-End 6-Stage ML & Execution Architecture',
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(defaultCollapsed);
  const [selectedStageId, setSelectedStageId] = useState<PipelineStageSpec['id'] | 'ALL'>('ALL');

  const stages: PipelineStageSpec[] = useMemo(
    () => [
      {
        stageNumber: 'SOURCES',
        id: 'DATA_SOURCES',
        title: 'Data Sources Layer',
        tabs: ['MARKET_HEATMAP', 'MARKET_OBSERVATORY'],
        metricText:
          telemetry?.assetsCount !== undefined ? `${telemetry.assetsCount} feeds` : 'Live Venues',
        nodes: [
          {
            id: 'ds-ticks',
            label: 'Streaming Data',
            sublabel: telemetry?.symbol ? `${telemetry.symbol} · ${telemetry.timeframe ?? '15M'}` : 'Market Ticks',
            targetTab: 'MARKET_OBSERVATORY',
            icon: Activity,
          },
          {
            id: 'ds-venues',
            label: 'Exchange Books',
            sublabel: 'Multi-Asset Grid',
            targetTab: 'MARKET_HEATMAP',
            icon: Layers,
          },
          {
            id: 'ds-sensors',
            label: 'Feed Sensors',
            sublabel: telemetry?.streamStatus ?? 'STREAM',
            targetTab: 'INSTRUMENT_MASTER',
            icon: Radio,
          },
          {
            id: 'ds-logs',
            label: 'Logs & Audit',
            sublabel: 'SHA-256 Chain',
            targetTab: 'AUDIT_GOVERNANCE',
            icon: FileSearch,
          },
        ],
      },
      {
        stageNumber: 'INGESTION',
        id: 'INGESTION',
        title: 'Ingestion Layer',
        tabs: ['INSTRUMENT_MASTER', 'SAGA_SEQUENCE'],
        metricText:
          telemetry?.ingestionRateMsgSec !== undefined
            ? `${telemetry.ingestionRateMsgSec} msg/s`
            : 'WS + Outbox',
        nodes: [
          {
            id: 'ing-ws',
            label: 'WebSocket Bus',
            sublabel: 'Normalized Stream',
            targetTab: 'INSTRUMENT_MASTER',
            icon: Workflow,
          },
          {
            id: 'ing-pubsub',
            label: 'Event PubSub',
            sublabel: 'Saga & Outbox',
            targetTab: 'SAGA_SEQUENCE',
            icon: Network,
          },
          {
            id: 'ing-pipe',
            label: 'Streaming Pipelines',
            sublabel:
              telemetry?.dataQualityScore !== undefined
                ? `Quality ${telemetry.dataQualityScore.toFixed(1)}%`
                : 'S4 Sequence Collar',
            targetTab: 'INSTRUMENT_MASTER',
            icon: GitBranch,
          },
        ],
      },
      {
        stageNumber: 'FEATURES',
        id: 'FEATURE_STORE',
        title: 'Feature Engineering & Feature Store',
        tabs: ['ARATE_ENGINE', 'QUANTITATIVE_RESEARCH'],
        metricText: 'ARATE · MTF',
        nodes: [
          {
            id: 'fs-transform',
            label: 'Feature Transform',
            sublabel: 'ARATE · SOI / SMC',
            targetTab: 'ARATE_ENGINE',
            icon: Shuffle,
          },
          {
            id: 'fs-db',
            label: 'Feature Database',
            sublabel: 'KG & Matrix Store',
            targetTab: 'QUANTITATIVE_RESEARCH',
            icon: Database,
          },
        ],
      },
      {
        stageNumber: 'TRAINING',
        id: 'TRAINING_REGISTRY',
        title: 'Model Training & Registry',
        tabs: ['STRATEGY_LAB'],
        metricText: 'Walk-Forward',
        nodes: [
          {
            id: 'tr-model',
            label: 'Model Calibration',
            sublabel: 'Hypotheses & Bayesian',
            targetTab: 'STRATEGY_LAB',
            icon: FlaskConical,
          },
          {
            id: 'tr-registry',
            label: 'Model Registry Repository',
            sublabel: 'Champion / Candidate',
            targetTab: 'QUANTITATIVE_RESEARCH',
            icon: FolderGit2,
          },
        ],
      },
      {
        stageNumber: 'INFERENCE',
        id: 'INFERENCE',
        title: 'Model Inference Layer (API + Edge)',
        tabs: ['AI_INTELLIGENCE', 'BROKER_DASHBOARD'],
        metricText:
          telemetry?.totalBrokersCount !== undefined
            ? `${telemetry.connectedBrokersCount ?? 0}/${telemetry.totalBrokersCount} Edge`
            : 'API + Edge',
        nodes: [
          {
            id: 'inf-cloud',
            label: 'Cloud API',
            sublabel: 'Gemini Advisory Gateway',
            targetTab: 'AI_INTELLIGENCE',
            icon: Cloud,
          },
          {
            id: 'inf-edge',
            label: 'Edge Execution Nodes',
            sublabel: 'Broker Adapters & Venues',
            targetTab: 'BROKER_DASHBOARD',
            icon: Server,
          },
        ],
      },
      {
        stageNumber: 'DECISION',
        id: 'DECISION',
        title: 'Prediction / Decision Layer',
        tabs: ['COMMAND_CENTRE', 'EXECUTION_DESK', 'RISK_CAPITAL', 'CLOUD_AUTONOMY'],
        metricText: telemetry?.overallHealthState ?? 'Command',
        nodes: [
          {
            id: 'dec-insights',
            label: 'Insights',
            sublabel: telemetry?.operatingMode ? `Mode ${telemetry.operatingMode}` : 'Executive Command',
            targetTab: 'COMMAND_CENTRE',
            icon: BarChart3,
          },
          {
            id: 'dec-auto',
            label: 'Automated Decisions',
            sublabel:
              telemetry?.autopilotCycles !== undefined
                ? `${telemetry.autopilotCycles} cycles · Guardrails`
                : 'OMS & Risk Guardian',
            targetTab: 'RISK_CAPITAL',
            icon: Scale,
          },
        ],
      },
    ],
    [telemetry]
  );

  const isStageActive = (stage: PipelineStageSpec) => stage.tabs.includes(activeTab);

  const visibleNodes = useMemo(() => {
    const filteredStages =
      selectedStageId === 'ALL' ? stages : stages.filter((s) => s.id === selectedStageId);
    return filteredStages.flatMap((stage) =>
      stage.nodes.map((node) => ({
        ...node,
        stageNumber: stage.stageNumber,
        stageTitle: stage.title,
        stageMetric: stage.metricText,
      }))
    );
  }, [stages, selectedStageId]);

  return (
    <section
      aria-label="End-to-End Pipeline Architecture Topology"
      className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-3.5 overflow-hidden"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-500/10 border border-blue-500/35 flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4 text-blue-300" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-100 tracking-tight truncate">
              {title}
            </h2>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              Select a stage to inspect or filter pipeline nodes · Closed-loop retraining &amp; cross-cutting observability
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono shrink-0">
          {onOpenInvestigation && (
            <button
              type="button"
              onClick={() =>
                onOpenInvestigation({
                  kind: 'PIPELINE_RUN',
                  id: '',
                  label: '6-Stage End-to-End Pipeline Trace',
                })
              }
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-blue-500/25 text-blue-300 hover:bg-blue-500/10 whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>Trace Pipeline</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300/70 dark:border-slate-700/60 text-slate-300 hover:text-blue-200 whitespace-nowrap"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Expand Architecture Map</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Compact View</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Hairline 6-Stage Interactive Pipeline Bar */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-slate-200 dark:divide-slate-700/50">
        {stages.map((st) => {
          const active = isStageActive(st);
          const selected = selectedStageId === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                if (collapsed) {
                  onNavigateTab(st.tabs[0]);
                } else {
                  setSelectedStageId((prev) => (prev === st.id ? 'ALL' : st.id));
                }
              }}
              className={`text-left px-3 py-2.5 transition-colors ${
                selected || active
                  ? 'bg-blue-500/12 text-blue-100'
                  : 'hover:bg-slate-500/10 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-blue-400 font-semibold">{st.stageNumber}</span>
                <span className="text-slate-400 tabular-nums">{st.metricText}</span>
              </div>
              <div className="text-xs font-semibold truncate mt-0.5">{st.title}</div>
            </button>
          );
        })}
      </div>

      {!collapsed && (
        <div className="space-y-3">
          {/* Retraining Loop Hairline Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-y border-slate-300/70 dark:border-slate-700/60 text-xs font-mono">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="font-semibold text-emerald-300">Retraining Pipeline</span>
              <span className="text-slate-500 hidden sm:inline">·</span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                Prediction Outcomes → Model Calibration &amp; Ingestion Replay
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onNavigateTab('PNL_FORENSICS')}
                className="px-2.5 py-1 rounded hover:bg-blue-500/10 text-blue-300 whitespace-nowrap"
              >
                PnL Forensics (PF01–16)
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('STRATEGY_LAB')}
                className="px-2.5 py-1 rounded hover:bg-blue-500/10 text-indigo-300 whitespace-nowrap"
              >
                Calibration &amp; Promotion
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('QUANTITATIVE_RESEARCH')}
                className="px-2.5 py-1 rounded hover:bg-blue-500/10 text-emerald-300 whitespace-nowrap"
              >
                PSI / Drift Lab
              </button>
            </div>
          </div>

          {/* Interactive Stage Nodes Routing Table (Replaces Nested Stage & Node Cards) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-mono">
              <span className="text-slate-400">
                Showing {visibleNodes.length} routing node(s){' '}
                {selectedStageId === 'ALL' ? 'across all 6 stages' : `in ${selectedStageId}`}
              </span>
              {selectedStageId !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedStageId('ALL')}
                  className="text-blue-300 hover:underline"
                >
                  Show All Stages
                </button>
              )}
            </div>

            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-lg">
              <table className="w-full text-left text-xs font-mono">
                <thead className="border-b border-slate-300/70 dark:border-slate-700/60 text-[11px] font-sans text-slate-400">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Stage</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Pipeline Node</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Telemetry / Binding</th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Workspace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {visibleNodes.map((node) => {
                    const Icon = node.icon;
                    const nodeActive = activeTab === node.targetTab;
                    return (
                      <tr
                        key={node.id}
                        onClick={() => onNavigateTab(node.targetTab)}
                        className={`cursor-pointer transition-colors ${
                          nodeActive ? 'bg-blue-500/12' : 'hover:bg-slate-500/10'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-[11px] text-blue-400 font-semibold whitespace-nowrap">
                          {node.stageNumber}
                        </td>
                        <td className="py-2.5 px-3 font-sans">
                          <span className="inline-flex items-center gap-2 font-semibold text-slate-100">
                            <Icon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            <span>{node.label}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-400">{node.sublabel}</td>
                        <td className="py-2.5 px-3 text-right">
                          <span className="inline-flex items-center gap-1 text-blue-300 font-sans font-medium whitespace-nowrap">
                            <span>Open</span>
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cross-Cutting Observability & Monitoring Bus (Flat Hairline Divide) */}
          <div className="atlas-observability-bus rounded-lg overflow-hidden grid grid-cols-1 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-teal-400/20">
            <div className="px-3.5 py-2.5 flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              <div>
                <div className="text-xs font-bold text-emerald-200 tracking-wide">
                  Observability &amp; Monitoring
                </div>
                <div className="text-[11px] font-mono text-slate-300 tabular-nums">
                  {telemetry?.openAlertsCount !== undefined
                    ? `${telemetry.openAlertsCount} open alerts · `
                    : ''}
                  {telemetry?.killSwitchState ? `KS: ${telemetry.killSwitchState}` : '24/7 Telemetry Bus'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('INSTRUMENT_MASTER')}
              className="text-left px-3.5 py-2.5 hover:bg-blue-500/10 transition-colors"
            >
              <div className="text-xs font-semibold text-blue-200 flex items-center justify-between gap-2">
                <span>Data observability</span>
                <Database className="w-3.5 h-3.5 text-blue-300 shrink-0" />
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                (schema, quality, drift) → Feeds &amp; Alerts
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('AI_INTELLIGENCE')}
              className="text-left px-3.5 py-2.5 hover:bg-blue-500/10 transition-colors"
            >
              <div className="text-xs font-semibold text-blue-200 flex items-center justify-between gap-2">
                <span>Model observability</span>
                <Bot className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                (accuracy, drift, confidence) → AI &amp; Forensics
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('TOPOLOGY')}
              className="text-left px-3.5 py-2.5 hover:bg-blue-500/10 transition-colors"
            >
              <div className="text-xs font-semibold text-blue-200 flex items-center justify-between gap-2">
                <span>System observability</span>
                <ShieldAlert className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                (latency, logs, metrics) → Topology &amp; Audit
              </div>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
