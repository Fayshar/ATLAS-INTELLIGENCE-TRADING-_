import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext.tsx';
import { NotificationProvider } from '../contexts/NotificationContext.tsx';
import {
  WORKSPACE_GROUPS,
  WorkspaceSidebar,
  getScreenBreadcrumb,
} from './WorkspaceSidebar.tsx';
import { Header } from './Header.tsx';
import { AlertConsole } from './AlertConsole.tsx';
import { SystemAdmin } from './SystemAdmin.tsx';
import { AutonomyLevelBanner } from './AutonomyLevelBanner.tsx';
import { WorkspaceScreenFrame } from './WorkspaceScreenFrame.tsx';
import { GeminiResearchGatewayPanel } from './GeminiResearchGatewayPanel.tsx';
import { INITIAL_ASSETS, INITIAL_AUDIT_LOGS, INITIAL_INCIDENTS } from '../data/mockMarketData.ts';
import type { DeskTab } from '../types/atlas.ts';
import { PipelineArchitectureCanvas } from './PipelineArchitectureCanvas.tsx';

const ALL_EXPECTED_TABS: DeskTab[] = [
  'COMMAND_CENTRE',
  'MARKET_HEATMAP',
  'MARKET_OBSERVATORY',
  'ARATE_ENGINE',
  'INSTRUMENT_MASTER',
  'EXECUTION_DESK',
  'RISK_CAPITAL',
  'BROKER_DASHBOARD',
  'URA_LEDGER',
  'AI_INTELLIGENCE',
  'PNL_FORENSICS',
  'STRATEGY_LAB',
  'QUANTITATIVE_RESEARCH',
  'SMS_MONITOR',
  'CODEBASE_DDD',
  'TOPOLOGY',
  'SAGA_SEQUENCE',
  'CLOUD_AUTONOMY',
  'SYSTEM_ADMIN',
  'ALERT_CONSOLE',
  'VERIFICATION_CENTER',
  'SHARED_COLLAB',
  'AUDIT_GOVERNANCE',
];

describe('Workspace Navigation & Institutional Consoles', () => {
  it('groups all 23 DeskTab screens across 6-stage pipeline without duplicates and resolves breadcrumbs', () => {
    const groupedTabs = WORKSPACE_GROUPS.flatMap((g) => g.items.map((item) => item.id));
    expect(groupedTabs).toHaveLength(ALL_EXPECTED_TABS.length);
    expect(new Set(groupedTabs).size).toBe(ALL_EXPECTED_TABS.length);
    for (const tab of ALL_EXPECTED_TABS) {
      expect(groupedTabs).toContain(tab);
    }

    expect(getScreenBreadcrumb('MARKET_HEATMAP')).toEqual({
      stageCode: 'MKT',
      groupLabel: 'Market Data & Feeds',
      screenLabel: 'Market Heatmap',
    });
    expect(getScreenBreadcrumb('SYSTEM_ADMIN')).toEqual({
      stageCode: 'OPS',
      groupLabel: 'Operations & Governance',
      screenLabel: 'Control Plane',
    });
  });

  it('renders WorkspaceSidebar with 6-group operator workflow navigation and Notifications button', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <NotificationProvider>
          <WorkspaceSidebar
            activeTab="MARKET_HEATMAP"
            onTabChange={vi.fn()}
            collapsed={false}
            onToggleCollapse={vi.fn()}
            mobileOpen={false}
            onCloseMobile={vi.fn()}
            openIncidentsCount={3}
            dailyPnL={14250.5}
          />
        </NotificationProvider>
      </AuthProvider>
    );

    expect(html).toContain('Command Desk');
    expect(html).toContain('Market Data &amp; Feeds');
    expect(html).toContain('Signals, Quant &amp; AI');
    expect(html).toContain('Risk &amp; Execution');
    expect(html).toContain('Forensics, Drift &amp; Tax');
    expect(html).toContain('Operations &amp; Governance');
    expect(html).toContain('Market Heatmap');
    expect(html).toContain('Alert Console');
    expect(html).toContain('3 open alerts');
    expect(html).toContain('Notifications');
    expect(html).toContain('Open notifications');
    expect(html).toContain('Collapse Sidebar');
  });

  it('renders clean 2-zone Header with contextual pipeline breadcrumb and no notification button clutter', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <NotificationProvider>
          <Header
            activeTab="ALERT_CONSOLE"
            onTabChange={vi.fn()}
            killSwitchActive={false}
            onOpenKillSwitch={vi.fn()}
            dailyPnL={8120.25}
            mobileNavOpen={false}
            onToggleMobileNav={vi.fn()}
          />
        </NotificationProvider>
      </AuthProvider>
    );

    expect(html).toContain('ATLAS Command Centre');
    expect(html).not.toContain('v2.4-INST');
    expect(html).not.toContain('Open notification box');
    expect(html).not.toContain('Notification Box');
    expect(html).toContain('Operations &amp; Governance');
    expect(html).toContain('Alert Console');
    expect(html).toContain('+$8,120.25');
    expect(html).toContain('Kill Switch');
  });

  it('renders PipelineArchitectureCanvas with all 6 stages, Retraining Pipeline loop, and Observability bus', () => {
    const html = renderToStaticMarkup(
      <PipelineArchitectureCanvas
        activeTab="ARATE_ENGINE"
        onNavigateTab={vi.fn()}
        telemetry={{
          symbol: 'BTC/USD',
          timeframe: '15M',
          assetsCount: 16,
          streamStatus: 'CONNECTED',
          autopilotCycles: 12,
        }}
      />
    );

    expect(html).toContain('Retraining Pipeline');
    expect(html).toContain('Data Sources Layer');
    expect(html).toContain('Ingestion Layer');
    expect(html).toContain('Feature Engineering &amp; Feature Store');
    expect(html).toContain('Model Training &amp; Registry');
    expect(html).toContain('Model Inference Layer (API + Edge)');
    expect(html).toContain('Prediction / Decision Layer');
    expect(html).toContain('Observability &amp; Monitoring');
    expect(html).toContain('Data observability');
    expect(html).toContain('Model observability');
    expect(html).toContain('System observability');
  });

  it('renders AlertConsole with unboxed metadata, search controls, and empty state', () => {
    const populatedHtml = renderToStaticMarkup(
      <AlertConsole
        incidents={INITIAL_INCIDENTS}
        onAcknowledgeIncident={vi.fn()}
        onResolveIncident={vi.fn()}
        onTriggerTestAlert={vi.fn()}
      />
    );

    expect(populatedHtml).toContain('Alert &amp; Incident Console');
    expect(populatedHtml).not.toContain('P6 Observability');
    expect(populatedHtml).toContain('All States');
    expect(populatedHtml).toContain('All Severities');
    expect(populatedHtml).toContain('Search incidents');

    const emptyHtml = renderToStaticMarkup(
      <AlertConsole
        incidents={[]}
        onAcknowledgeIncident={vi.fn()}
        onResolveIncident={vi.fn()}
        onTriggerTestAlert={vi.fn()}
      />
    );

    expect(emptyHtml).toContain('No incidents match the active filters');
    expect(emptyHtml).toContain('Trigger Test Alert');
  });

  it('renders SystemAdmin with 4-tab console switcher and clean governance header', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <SystemAdmin auditLogs={INITIAL_AUDIT_LOGS} />
      </AuthProvider>
    );

    expect(html).toContain('Control Plane &amp; System Governance');
    expect(html).not.toContain('(P2)');
    expect(html).toContain('Autonomy &amp; MAS');
    expect(html).toContain('Validation &amp; Readiness');
    expect(html).toContain('Identity &amp; Flags');
    expect(html).toContain('Audit &amp; Saga Trail');
  });

  it('always renders AutonomyLevelBanner with active Master Phase, gate state, and percentage progress', () => {
    const html = renderToStaticMarkup(
      <AutonomyLevelBanner
        autonomyLevel="L0_SHADOW_PAPER"
        liveTradingEnabled={false}
        onOpenControlPlane={vi.fn()}
        onOpenCloudAutonomy={vi.fn()}
        onOpenRoadmap={vi.fn()}
      />
    );

    expect(html).toContain('Phase 13/13');
    expect(html).toContain('TESTING (T3)');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('Master Roadmap Progress');
    expect(html).toContain('Built');
    expect(html).toContain('Phase Map');
    expect(html).toContain('L0 Shadow / Paper');
  });

  it('renders WorkspaceScreenFrame with EADI module code, sibling sub-screen tabs, and Switch Module trigger', () => {
    const html = renderToStaticMarkup(
      <WorkspaceScreenFrame
        activeTab="ARATE_ENGINE"
        onTabChange={vi.fn()}
        selectedAsset={INITIAL_ASSETS[0]}
        onOpenCommandPalette={vi.fn()}
        streamStatus="CONNECTED"
      />
    );

    expect(html).toContain('EADI-03');
    expect(html).toContain('Analytical Core');
    expect(html).toContain('Observatory');
    expect(html).toContain('ARATE Engine');
    expect(html).toContain('Switch Module');
  });

  it('renders GeminiResearchGatewayPanel with ARCH-001 advisory lock and 3-tab cockpit', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <GeminiResearchGatewayPanel selectedAssetSymbol="BTC/USD" timeframe="15M" />
      </AuthProvider>
    );

    expect(html).toContain('ATLAS-GEMINI-ARCH-001 v1.0');
    expect(html).toContain('ADVISORY_ONLY');
    expect(html).toContain('Live Gateway (6 Capabilities)');
    expect(html).toContain('Arm A / B / C &amp; DSR');
    expect(html).toContain('Security &amp; Crosswalk');
  });
});
