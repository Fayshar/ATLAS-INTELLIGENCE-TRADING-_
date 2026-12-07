import React, { useState } from 'react';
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

  const stages: PipelineStageSpec[] = [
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
  ];

  const isStageActive = (stage: PipelineStageSpec) => stage.tabs.includes(activeTab);

  return (
    <section
      aria-label="End-to-End Pipeline Architecture Topology"
      className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-3 overflow-hidden"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-400/35 flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4 text-cyan-300" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-100 tracking-tight truncate">
              {title}
            </h2>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              Click any stage card to jump directly into its workspace · Closed-loop retraining &amp; cross-cutting observability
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
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md atlas-glass-subnode text-cyan-300 whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>Trace Pipeline</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md atlas-glass-subnode text-slate-300 hover:text-cyan-200 whitespace-nowrap"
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

      {/* Compact Stage Strip when Collapsed */}
      {collapsed ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
          {stages.map((st) => {
            const active = isStageActive(st);
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => onNavigateTab(st.tabs[0])}
                className={`text-left px-3 py-2 rounded-lg transition-all ${
                  active ? 'atlas-glass-panel-glow' : 'atlas-glass-subnode'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-cyan-300 font-semibold">{st.stageNumber}</span>
                  <span className="text-slate-400 tabular-nums">{st.metricText}</span>
                </div>
                <div className="text-xs font-semibold text-slate-100 truncate mt-0.5">
                  {st.title}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3 pt-1">
          {/* TOP FEEDBACK LOOP: Retraining Pipeline */}
          <div className="relative rounded-lg border border-indigo-400/25 bg-[#071127]/75 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono">
                <RefreshCw className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                <span className="font-semibold text-teal-200">Retraining Pipeline</span>
                <span className="text-slate-500 hidden sm:inline">·</span>
                <span className="text-[11px] text-slate-400 hidden sm:inline">
                  Prediction Outcomes → Model Calibration &amp; Ingestion Replay
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => onNavigateTab('PNL_FORENSICS')}
                  className="px-2.5 py-1 rounded atlas-glass-subnode text-cyan-200 whitespace-nowrap"
                >
                  PnL Forensics (PF01–16)
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('STRATEGY_LAB')}
                  className="px-2.5 py-1 rounded atlas-glass-subnode text-indigo-200 whitespace-nowrap"
                >
                  Calibration &amp; Promotion
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('QUANTITATIVE_RESEARCH')}
                  className="px-2.5 py-1 rounded atlas-glass-subnode text-teal-200 whitespace-nowrap"
                >
                  PSI / Drift Lab
                </button>
              </div>
            </div>

            {/* Subtle SVG bidirectional loop track indicator on desktop */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1200 18"
              preserveAspectRatio="none"
              className="hidden lg:block w-full h-4 mt-1.5"
            >
              <defs>
                <linearGradient id="atlasRetrainGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#818cf8" stopOpacity="0.85" />
                  <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0.95" />
                </linearGradient>
              </defs>
              <path
                d="M 1090 15 L 1090 4 L 300 4 L 300 15"
                fill="none"
                stroke="url(#atlasRetrainGrad)"
                strokeWidth="1.75"
              />
              <path
                d="M 695 4 L 695 15"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.75"
              />
              <polygon points="300,17 295,10 305,10" fill="#818cf8" />
              <polygon points="695,17 690,10 700,10" fill="#38bdf8" />
            </svg>
          </div>

          {/* 6 CONNECTED STAGE COLUMNS */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-2.5 items-stretch">
            {stages.map((stage, idx) => {
              const active = isStageActive(stage);
              return (
                <div key={stage.id} className="relative flex items-stretch gap-1.5">
                  <div
                    className={`flex-1 rounded-xl p-3 flex flex-col justify-between gap-2.5 transition-all ${
                      active ? 'atlas-glass-panel-glow' : 'atlas-glass-panel'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                        <span
                          className={`font-semibold tracking-wider uppercase ${
                            active ? 'text-cyan-300' : 'text-indigo-300/80'
                          }`}
                        >
                          {stage.stageNumber}
                        </span>
                        <span className="text-slate-400 tabular-nums truncate">
                          {stage.metricText}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateTab(stage.tabs[0])}
                        className="text-left w-full text-[13px] font-bold text-slate-100 hover:text-cyan-300 leading-snug transition-colors"
                      >
                        {stage.title}
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {stage.nodes.map((node) => {
                        const Icon = node.icon;
                        const nodeActive = activeTab === node.targetTab;
                        return (
                          <button
                            key={node.id}
                            type="button"
                            onClick={() => onNavigateTab(node.targetTab)}
                            className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2 transition-all ${
                              nodeActive
                                ? 'bg-cyan-500/15 border border-cyan-400/50 text-cyan-100'
                                : 'atlas-glass-subnode text-slate-200'
                            }`}
                          >
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                nodeActive ? 'text-cyan-300' : 'text-cyan-400/85'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-semibold leading-tight truncate">
                                {node.label}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400 truncate">
                                {node.sublabel}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Connector arrow to next stage on desktop */}
                  {idx < stages.length - 1 && (
                    <div
                      aria-hidden="true"
                      className="hidden xl:flex items-center justify-center shrink-0 text-cyan-400/75"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* BOTTOM CROSS-CUTTING PLANE: Observability & Monitoring Bus */}
          <div className="atlas-observability-bus rounded-xl px-4 py-3 space-y-2.5">
            {/* Upward SVG routing indicators connecting bus back to pipeline */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1200 14"
              preserveAspectRatio="none"
              className="hidden lg:block w-full h-3 -mt-1"
            >
              <line x1="280" y1="14" x2="280" y2="2" stroke="#22d3ee" strokeWidth="1.5" strokeOpacity="0.7" />
              <polygon points="280,0 276,6 284,6" fill="#22d3ee" />
              <line x1="510" y1="14" x2="510" y2="2" stroke="#22d3ee" strokeWidth="1.5" strokeOpacity="0.7" />
              <polygon points="510,0 506,6 514,6" fill="#22d3ee" />
              <line x1="710" y1="14" x2="710" y2="2" stroke="#2dd4bf" strokeWidth="1.5" strokeOpacity="0.8" />
              <polygon points="710,0 706,6 714,6" fill="#2dd4bf" />
              <line x1="905" y1="14" x2="905" y2="2" stroke="#2dd4bf" strokeWidth="1.5" strokeOpacity="0.85" />
              <polygon points="905,0 901,6 909,6" fill="#2dd4bf" />
            </svg>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 items-center">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-teal-400/15 border border-teal-300/40 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4 text-teal-300" />
                </div>
                <div>
                  <div className="text-xs font-bold text-teal-200 tracking-wide">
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
                className="text-left px-3 py-2 rounded-lg atlas-glass-subnode"
              >
                <div className="text-xs font-semibold text-cyan-200 flex items-center justify-between gap-2">
                  <span>Data observability</span>
                  <Database className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  (schema, quality, drift) → Feeds &amp; Alerts
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('AI_INTELLIGENCE')}
                className="text-left px-3 py-2 rounded-lg atlas-glass-subnode"
              >
                <div className="text-xs font-semibold text-cyan-200 flex items-center justify-between gap-2">
                  <span>Model observability</span>
                  <Bot className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  (accuracy, drift, confidence) → AI &amp; Forensics
                </div>
              </button>

              <div className="flex items-stretch gap-1.5">
                <button
                  type="button"
                  onClick={() => onNavigateTab('TOPOLOGY')}
                  className="flex-1 text-left px-3 py-2 rounded-lg atlas-glass-subnode"
                >
                  <div className="text-xs font-semibold text-cyan-200 flex items-center justify-between gap-2">
                    <span>System observability</span>
                    <ShieldAlert className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    (latency, logs, metrics) → Topology &amp; Audit
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
