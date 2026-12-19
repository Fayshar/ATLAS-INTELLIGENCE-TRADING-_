import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext';
import { MasterCommandCentre } from './MasterCommandCentre';
import { SystemAdmin } from './SystemAdmin';
import { RiskDesk } from './RiskDesk';
import {
  INITIAL_ASSETS,
  INITIAL_AUDIT_LOGS,
  INITIAL_INCIDENTS,
  generateHistoricalCandles,
  generateInitialHourlyPnL,
} from '../data/mockMarketData';
import type { PaperRiskLimits, PortfolioRiskSnapshot } from '../domain/paperTradingEngine';

const SAMPLE_LIMITS: PaperRiskLimits = {
  var99LimitUsd: 120000,
  maxGrossLeverage: 4,
  dailyLossLimitUsd: 60000,
  singleTicketLimitUsd: 250000,
  maxConcentrationPct: 35,
};

const SAMPLE_SNAPSHOT: PortfolioRiskSnapshot = {
  initialCapitalUsd: 1000000,
  cashBalanceUsd: 920000,
  equityUsd: 1012400,
  grossNotionalUsd: 180000,
  netNotionalUsd: 95000,
  marginUsedUsd: 45000,
  freeMarginUsd: 967400,
  grossLeverage: 0.18,
  unrealizedPnlUsd: 4000,
  realizedPnlUsd: 8400,
  totalFeesUsd: 420,
  dailyPnlUsd: 12400,
  var99Usd: 14200,
  expectedShortfall99Usd: 18500,
  varUtilizationPct: 11.8,
  leverageUtilizationPct: 4.5,
  dailyDrawdownPct: 0,
  dailyLossBreached: false,
  exposuresByClass: [],
};

describe('Rebuilt Command & Control Panel & Migrated Workspaces', () => {
  it('renders MasterCommandCentre as executive Command & Control Panel without duplicated pipeline or directory tables', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <MasterCommandCentre
          assets={INITIAL_ASSETS}
          selectedAsset={INITIAL_ASSETS[0]}
          onSelectAsset={vi.fn()}
          timeframe="15M"
          onTimeframeChange={vi.fn()}
          streamStatus="CONNECTED"
          killSwitchActive={false}
          onToggleKillSwitch={vi.fn()}
          dailyPnL={12400}
          incidents={INITIAL_INCIDENTS}
          onAcknowledgeIncident={vi.fn()}
          onResolveIncident={vi.fn()}
          onDiagnoseIncident={vi.fn()}
          paperPositions={[]}
          workingOrders={[]}
          portfolioSnapshot={SAMPLE_SNAPSHOT}
          riskLimits={SAMPLE_LIMITS}
          onOrderSubmitted={vi.fn()}
          onTriggerSimulatedCycle={vi.fn()}
          onOpenCopilot={vi.fn()}
          onOpenInvestigation={vi.fn()}
          onNavigateTab={vi.fn()}
          candles={generateHistoricalCandles(INITIAL_ASSETS[0].price, 24)}
          hourlyPnLSeries={generateInitialHourlyPnL(12400)}
          auditLogs={INITIAL_AUDIT_LOGS}
        />
      </AuthProvider>
    );

    expect(html).toContain('Owner Capital &amp; Outcome Command');
    expect(html).toContain('Verified Capital');
    expect(html).toContain('Net Profit');
    expect(html).toContain('Available Withdrawals');
    expect(html).toContain('Capital Protection');
    expect(html).toContain('Exceptional Alerts');
    expect(html).toContain('Autonomous Self-Interrogation Engine');
    expect(html).toContain('ATLAS SOVEREIGN COMMAND');
    expect(html).toContain('ATLAS_LIVE_TRADING_ENABLED=false');
    expect(html).toContain('Emergency Halt');
    expect(html).toContain('Issue Intent');
    expect(html).toContain('Net Consolidated Equity');
    expect(html).toContain('Risk Guardian Authority');
    expect(html).toContain('Live Market Watch &amp; Execution Screener');
    expect(html).toContain('Live Market Overview');
    expect(html).toContain('Portfolio Performance');
    expect(html).toContain('Account Allocation');
    expect(html).toContain('System Health Dashboard');
    expect(html).toContain('ATLAS Activity Feed');
    expect(html).toContain('Direct Order Ticket &amp; System Command Bus');
    expect(html).toContain('Live Paper Positions &amp; Protective Brackets');
    expect(html).toContain('OOS Evidence');
    expect(html).toContain('Operational Plane Posture Summary');
    expect(html).toContain('Recent Command Ledger');

    // Screen-launcher cards & legacy directory grids remain excluded from Command Centre
    expect(html).not.toContain('ATLAS Intelligence Domains');
    expect(html).not.toContain('Unified 100-Dashboard Telemetry Registry');
    expect(html).not.toContain('STAGE 01 · DATA SOURCES');
  });

  it('hosts migrated Capability Registry tab inside SystemAdmin alongside existing governance tabs', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <SystemAdmin
          auditLogs={INITIAL_AUDIT_LOGS}
          assets={INITIAL_ASSETS}
          selectedAsset={INITIAL_ASSETS[0]}
          onSelectDashboard={vi.fn()}
        />
      </AuthProvider>
    );

    expect(html).toContain('Autonomy &amp; MAS');
    expect(html).toContain('Validation &amp; Readiness');
    expect(html).toContain('Identity &amp; Flags');
    expect(html).toContain('Audit &amp; Saga Trail');
    expect(html).toContain('Capability Registry');
  });

  it('hosts migrated Capital & Cash Treasury and Survival CEI switcher inside RiskDesk', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <RiskDesk
          killSwitchActive={false}
          onToggleKillSwitch={vi.fn()}
          dailyPnL={12400}
          hourlyPnLSeries={generateInitialHourlyPnL(12400)}
          assets={INITIAL_ASSETS}
          positions={[]}
          portfolioSnapshot={SAMPLE_SNAPSHOT}
          riskLimits={SAMPLE_LIMITS}
          onUpdateRiskLimits={vi.fn().mockResolvedValue({ success: true })}
          onNavigateToExecution={vi.fn()}
        />
      </AuthProvider>
    );

    expect(html).toContain('Risk Guardrails &amp; Matrix');
    expect(html).toContain('Capital &amp; Cash Treasury (USD+UGX)');
    expect(html).toContain('Survival CEI, G1-G5 &amp; Macro Replay');
  });
});
