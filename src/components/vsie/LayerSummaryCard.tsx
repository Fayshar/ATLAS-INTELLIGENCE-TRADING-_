import React from 'react';
import {
  Activity,
  Briefcase,
  CheckCircle2,
  Cloud,
  Code2,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import type { VsieLayerSummaryMetrics } from '../../domain/vsieCanonicalGraph';

interface LayerSummaryStripProps {
  summary: VsieLayerSummaryMetrics;
  onSelectLayer?: (layerKey: 'CODE' | 'INFRA' | 'BUSINESS') => void;
}

export const LayerSummaryStrip: React.FC<LayerSummaryStripProps> = ({
  summary,
  onSelectLayer,
}) => {
  const { codeRepository, infrastructureRuntime, businessRiskGovernance } = summary;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
      {/* Card 1: Code & Repository Layer */}
      <button
        type="button"
        onClick={() => onSelectLayer?.('CODE')}
        className="text-left rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)] p-3.5 transition-colors flex flex-col justify-between min-h-[124px]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] border border-[#3B82F6]/30 bg-[#3B82F6]/12 text-[#60A5FA] flex items-center justify-center shrink-0">
              <Code2 className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)] leading-tight">
                Code & Repository Layer
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                {codeRepository.gitPresent ? 'Git Bound' : `SHA ${codeRepository.fingerprintShort}`}
              </div>
            </div>
          </div>
          <ShieldCheck className="w-5 h-5 text-[#3B82F6]/70 shrink-0" />
        </div>

        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--border-subtle)]/70 mt-3">
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Entities
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {codeRepository.modulesCount.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Rules
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {codeRepository.importRulesPassed}/{codeRepository.importRulesTotal}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Drift
            </div>
            <div className="flex items-center gap-1.5 mt-1.5">
              {codeRepository.domainPurityPassed && !codeRepository.driftDetected ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
                  <span className="text-[11px] font-mono text-[#22C55E]">Clean</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-[#F59E0B]" />
                  <span className="text-[11px] font-mono text-[#F59E0B]">Check</span>
                </>
              )}
            </div>
          </div>
        </div>
      </button>

      {/* Card 2: Infrastructure & Runtime Layer */}
      <button
        type="button"
        onClick={() => onSelectLayer?.('INFRA')}
        className="text-left rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)] p-3.5 transition-colors flex flex-col justify-between min-h-[124px]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#22D3EE] flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)] leading-tight">
                Infrastructure & Runtime Layer
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                {infrastructureRuntime.divisionsCount} Divisions · {infrastructureRuntime.healthLabel}
              </div>
            </div>
          </div>
          <Activity className="w-5 h-5 text-[var(--text-muted)] shrink-0" />
        </div>

        <div className="grid grid-cols-4 gap-2 pt-3 border-t border-[var(--border-subtle)]/70 mt-3">
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Feeds
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {infrastructureRuntime.feedsConnected}/{infrastructureRuntime.feedsTotal}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Brokers
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {infrastructureRuntime.brokersConnected}/{infrastructureRuntime.brokersTotal}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Events
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {infrastructureRuntime.resourcesCount.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Rules %
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[#22C55E] leading-tight mt-0.5">
              {infrastructureRuntime.compliancePct}%
            </div>
          </div>
        </div>
      </button>

      {/* Card 3: Business, Risk & Governance Layer */}
      <button
        type="button"
        onClick={() => onSelectLayer?.('BUSINESS')}
        className="text-left rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)] p-3.5 transition-colors flex flex-col justify-between min-h-[124px] md:col-span-2 xl:col-span-1"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] border border-[#C9A227]/35 bg-[#C9A227]/12 text-[#C9A227] flex items-center justify-center shrink-0">
              <Briefcase className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)] leading-tight">
                Business, Risk & Governance
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                {businessRiskGovernance.autonomyLevel} · LIVE_LOCK=false
              </div>
            </div>
          </div>
          <ShieldCheck className="w-5 h-5 text-[#22C55E]/80 shrink-0" />
        </div>

        <div className="grid grid-cols-4 gap-2 pt-3 border-t border-[var(--border-subtle)]/70 mt-3">
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Nodes
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {businessRiskGovernance.servicesCount}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Gates
            </div>
            <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {businessRiskGovernance.slosPassing}/{businessRiskGovernance.slosTotal}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Kill Sw.
            </div>
            <div
              className={`text-[13px] font-mono font-semibold leading-tight mt-1.5 ${
                businessRiskGovernance.killSwitchState === 'ARMED'
                  ? 'text-[#22C55E]'
                  : 'text-[#EF4444]'
              }`}
            >
              {businessRiskGovernance.killSwitchState}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Alerts
            </div>
            <div
              className={`text-[20px] font-semibold tabular-nums leading-tight mt-0.5 ${
                businessRiskGovernance.openIncidentsCount > 0
                  ? 'text-[#F59E0B]'
                  : 'text-[#22C55E]'
              }`}
            >
              {businessRiskGovernance.openIncidentsCount}
            </div>
          </div>
        </div>
      </button>
    </div>
  );
};
