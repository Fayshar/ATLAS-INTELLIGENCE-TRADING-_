// Pure Domain Layer — Enhanced AACI Supervisory Intelligence Engine
// Zero I/O, Zero process.env, Zero network/framework imports.

export * from '../../aaciEngine.ts';
export * from './aaciInputs.ts';
export * from './aaciOutputs.ts';
export * from './aaciInvariants.ts';

import type { AaciContextSnapshot, AaciPredictiveAlert } from '../../aaciContracts.ts';
import { formatDualTimestamps } from '../../mccTelemetry.ts';
import { computeHealthBanner, type AuditSeverityLevel } from '../../stateConsistencyInvariants.ts';
import type { AaciSupervisorSweepInput } from './aaciInputs.ts';
import type {
  AaciSupervisorAnomaly,
  AaciSupervisorHealthSummary,
  AaciSupervisorPlaneReport,
  AaciSupervisorPlaneStatus,
} from './aaciOutputs.ts';

/**
 * Computes a complete multi-plane supervisory health synthesis covering autonomous buy/sell execution,
 * Risk Guardian gates, market intelligence calibration, broker connectivity, outbox durability,
 * dual-currency USD/UGX treasury posture, and AI engine readiness.
 */
export function buildAaciSupervisorHealthSummary(
  input: AaciSupervisorSweepInput,
  ctx: AaciContextSnapshot,
  activeAlerts: AaciPredictiveAlert[]
): AaciSupervisorHealthSummary {
  const nowMs = input.nowMs ?? Date.now();
  const dual = formatDualTimestamps(nowMs);
  const anomalies: AaciSupervisorAnomaly[] = [];
  let penalty = 0;

  // 1. Risk Guardian & Live Lock Plane
  const riskCritical = input.killSwitchActive || input.killSwitchState !== 'ARMED' || !input.auditChainValid;
  const riskDegraded = !riskCritical && (input.gatesPassedCount < input.totalGatesCount || input.drawdownPct >= 3);
  if (input.killSwitchActive || input.killSwitchState !== 'ARMED') {
    penalty += 35;
    anomalies.push({
      code: 'KILL_SWITCH_NOT_ARMED',
      severity: 'CRITICAL',
      plane: 'RISK_GUARDIAN',
      message: `Global Kill Switch is ${input.killSwitchState} (active=${input.killSwitchActive}); autonomous orders halted.`,
      recommendedAction: 'Audit daily drawdown and broker drift before staged Kill Switch recovery.',
    });
  }
  if (!input.auditChainValid) {
    penalty += 30;
    anomalies.push({
      code: 'AUDIT_CHAIN_FAULT',
      severity: 'CRITICAL',
      plane: 'RISK_GUARDIAN',
      message: `SHA-256 audit chain integrity check failed across ${input.auditCheckedEventsCount} events.`,
      recommendedAction: 'Quarantine exports and invoke Security Monitoring Agent diagnostic.',
    });
  }
  if (input.gatesPassedCount < input.totalGatesCount) {
    penalty += 10;
    anomalies.push({
      code: 'RISK_GATES_DEGRADED',
      severity: 'WARNING',
      plane: 'RISK_GUARDIAN',
      message: `Only ${input.gatesPassedCount}/${input.totalGatesCount} Risk Guardian gates passing.`,
      recommendedAction: 'Inspect portfolio exposure, margin utilization, and recent rejections.',
    });
  }

  // 2. Autonomous Execution Plane
  const execDegraded = !input.autopilotEnabled && input.openPositionsCount > 0;
  if (execDegraded) {
    penalty += 8;
    anomalies.push({
      code: 'AUTOPILOT_PAUSED_WITH_OPEN_RISK',
      severity: 'WARNING',
      plane: 'AUTONOMOUS_EXECUTION',
      message: `Autopilot paused while ${input.openPositionsCount} open position(s) remain active.`,
      recommendedAction: 'Verify SL/TP bracket protection or resume Paper/Auto loop.',
    });
  }

  // 3. Broker Adapters & Reconciliation Plane
  const brokerCritical = input.unknownOrdersCount > 0;
  const brokerDegraded = !brokerCritical && (input.openDriftCount > 0 || input.connectedBrokersCount === 0);
  if (input.unknownOrdersCount > 0) {
    penalty += 25;
    anomalies.push({
      code: 'UNKNOWN_ORDERS_DETECTED',
      severity: 'CRITICAL',
      plane: 'BROKER_ADAPTERS',
      message: `${input.unknownOrdersCount} order(s) remain in UNKNOWN/RECONCILIATION_REQUIRED state.`,
      recommendedAction: 'Execute Broker Drop-Copy Reconciliation sweep immediately.',
    });
  }
  if (input.openDriftCount > 0) {
    penalty += 12;
    anomalies.push({
      code: 'BROKER_DRIFT_OPEN',
      severity: 'WARNING',
      plane: 'BROKER_ADAPTERS',
      message: `${input.openDriftCount} open broker reconciliation drift item(s) detected.`,
      recommendedAction: 'Trigger RequestBrokerReconciliation to align Shadow OMS and broker state.',
    });
  }

  // 4. Infrastructure & Outbox Plane
  const infraDegraded = input.outboxDeadLetterCount > 0 || !input.probesHealthy || ctx.dataStale;
  if (input.outboxDeadLetterCount > 0) {
    penalty += 15;
    anomalies.push({
      code: 'OUTBOX_DEAD_LETTERS',
      severity: 'WARNING',
      plane: 'INFRASTRUCTURE_OUTBOX',
      message: `${input.outboxDeadLetterCount} dead-letter outbox event(s) require inspection.`,
      recommendedAction: 'Inspect outbox relay backoff and retry failed deliveries.',
    });
  }
  if (!input.probesHealthy) {
    penalty += 10;
    anomalies.push({
      code: 'READINESS_PROBE_DEGRADED',
      severity: 'WARNING',
      plane: 'INFRASTRUCTURE_OUTBOX',
      message: `Health probe(s) degraded: ${input.degradedProbes.join(', ') || 'runtime'}.`,
      recommendedAction: 'Check database, broker connector, and sidecar connectivity.',
    });
  }

  // 5. Market & Mathematical Intelligence Plane
  const intelCritical = input.volatilityShockGuardActive;
  const intelDegraded = !intelCritical && !input.calibrationPassed;
  if (input.volatilityShockGuardActive) {
    penalty += 12;
    anomalies.push({
      code: 'VOLATILITY_SHOCK_GUARD_ACTIVE',
      severity: 'WARNING',
      plane: 'MARKET_INTELLIGENCE',
      message: `Macro/Volatility Shock Guard triggered on ${input.symbol}.`,
      recommendedAction: 'Restrict aggressive entries to reducing exits until volatility normalizes.',
    });
  }

  // 6. Treasury Plane
  const treasuryCritical = input.drawdownPct >= 6;
  const treasuryDegraded = !treasuryCritical && input.drawdownPct >= 3;
  if (input.drawdownPct >= 3) {
    penalty += treasuryCritical ? 25 : 10;
    anomalies.push({
      code: 'PORTFOLIO_DRAWDOWN_ELEVATED',
      severity: treasuryCritical ? 'CRITICAL' : 'WARNING',
      plane: 'TREASURY_LEDGER',
      message: `Portfolio drawdown at ${input.drawdownPct.toFixed(2)}% (Equity $${Math.round(input.equityUsd).toLocaleString()}).`,
      recommendedAction: 'Review Risk Budget multipliers and reduce open notional if threshold nears.',
    });
  }

  const planes: AaciSupervisorPlaneReport[] = [
    {
      plane: 'AUTONOMOUS_EXECUTION',
      status: execDegraded ? 'DEGRADED' : 'NOMINAL',
      summary: `Autopilot ${input.autopilotEnabled ? 'ACTIVE' : 'PAUSED'} (${input.autopilotCycles} cycles · BUYs=${input.autopilotBuysTotal} · SELLs=${input.autopilotSellsTotal} · SignalExits=${input.autopilotSignalExitsTotal})`,
      metrics: {
        autopilotEnabled: input.autopilotEnabled,
        cycles: input.autopilotCycles,
        buysTotal: input.autopilotBuysTotal,
        sellsTotal: input.autopilotSellsTotal,
        signalExitsTotal: input.autopilotSignalExitsTotal,
        openPositions: input.openPositionsCount,
        workingOrders: input.workingOrdersCount,
        lastCycleMs: input.lastAutopilotCycleMs,
      },
    },
    {
      plane: 'RISK_GUARDIAN',
      status: riskCritical ? 'CRITICAL' : riskDegraded ? 'DEGRADED' : 'NOMINAL',
      summary: `Kill Switch ${input.killSwitchState} · Gates ${input.gatesPassedCount}/${input.totalGatesCount} · Live Gate=${input.liveTradingAllowed ? 'UNLOCKED' : 'LOCKED'}`,
      metrics: {
        killSwitchState: input.killSwitchState,
        gatesPassed: input.gatesPassedCount,
        totalGates: input.totalGatesCount,
        liveTradingAllowed: input.liveTradingAllowed,
        auditChainValid: input.auditChainValid,
      },
    },
    {
      plane: 'MARKET_INTELLIGENCE',
      status: intelCritical ? 'CRITICAL' : intelDegraded ? 'DEGRADED' : 'NOMINAL',
      summary: `${input.symbol} (${input.timeframe}) · Calibration ${input.calibrationPassed ? 'PASS' : 'HOLD'} (ECE=${input.ece}) · ShockGuard=${input.volatilityShockGuardActive ? 'ACTIVE' : 'CLEAR'}`,
      metrics: {
        symbol: input.symbol,
        calibrationPassed: input.calibrationPassed,
        ece: input.ece,
        volatilityShockGuardActive: input.volatilityShockGuardActive,
      },
    },
    {
      plane: 'BROKER_ADAPTERS',
      status: brokerCritical ? 'CRITICAL' : brokerDegraded ? 'DEGRADED' : 'NOMINAL',
      summary: `Brokers ${input.connectedBrokersCount}/${input.totalBrokersCount} connected · OpenDrift=${input.openDriftCount} · UnknownOrders=${input.unknownOrdersCount}`,
      metrics: {
        connected: input.connectedBrokersCount,
        total: input.totalBrokersCount,
        openDrift: input.openDriftCount,
        unknownOrders: input.unknownOrdersCount,
      },
    },
    {
      plane: 'INFRASTRUCTURE_OUTBOX',
      status: infraDegraded ? 'DEGRADED' : 'NOMINAL',
      summary: `Outbox pending=${input.outboxPendingCount}, deadLetter=${input.outboxDeadLetterCount} · Probes=${input.probesHealthy ? 'UP' : 'DEGRADED'}`,
      metrics: {
        outboxPending: input.outboxPendingCount,
        outboxDeadLetter: input.outboxDeadLetterCount,
        probesHealthy: input.probesHealthy,
        dataStale: ctx.dataStale,
      },
    },
    {
      plane: 'TREASURY_LEDGER',
      status: treasuryCritical ? 'CRITICAL' : treasuryDegraded ? 'DEGRADED' : 'NOMINAL',
      summary: `Equity $${Math.round(input.equityUsd).toLocaleString()} (UGX ${Math.round(input.equityUgx).toLocaleString()}) · Daily PnL $${input.dailyPnlUsd.toFixed(2)} · DD ${input.drawdownPct.toFixed(2)}%`,
      metrics: {
        equityUsd: input.equityUsd,
        equityUgx: input.equityUgx,
        dailyPnlUsd: input.dailyPnlUsd,
        drawdownPct: input.drawdownPct,
      },
    },
    {
      plane: 'AI_ENGINE',
      status: input.aiConfigured ? 'NOMINAL' : 'DEGRADED',
      summary: `Supervisor 12 Agents Online · Gemini=${input.aiConfigured ? 'CONFIGURED' : 'FALLBACK_ONLY'} · Last=${input.aiLastExecutionStatus}`,
      metrics: {
        aiConfigured: input.aiConfigured,
        lastStatus: input.aiLastExecutionStatus,
        activeAlertsCount: activeAlerts.filter((a) => a.status === 'ACTIVE' || a.status === 'ESCALATED').length,
      },
    },
  ];

  const overallStatus: AaciSupervisorPlaneStatus = planes.some((p) => p.status === 'CRITICAL')
    ? 'CRITICAL'
    : planes.some((p) => p.status === 'DEGRADED')
    ? 'DEGRADED'
    : 'NOMINAL';

  const worstSeverity: AuditSeverityLevel = anomalies.some((a) => a.severity === 'CRITICAL') || overallStatus === 'CRITICAL'
    ? 'CRITICAL'
    : anomalies.some((a) => a.severity === 'WARNING') || overallStatus === 'DEGRADED'
    ? 'HIGH'
    : 'NONE';

  const rawScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const banner = computeHealthBanner(worstSeverity, rawScore);
  const postureScore = banner.postureScore;
  const telemetryFacts = [
    `Overall Posture: ${overallStatus} (${postureScore}/100) · Mode=${input.operatingMode}`,
    `Autopilot: ${input.autopilotEnabled ? 'ENABLED' : 'PAUSED'} · Cycles=${input.autopilotCycles}, Buys=${input.autopilotBuysTotal}, Sells=${input.autopilotSellsTotal}, SignalExits=${input.autopilotSignalExitsTotal}`,
    `Risk Guardian: KillSwitch=${input.killSwitchState}, Gates=${input.gatesPassedCount}/${input.totalGatesCount}, LiveTrading=${input.liveTradingAllowed ? 'UNLOCKED' : 'LOCKED'} (${input.liveTradingLockReason})`,
    `Treasury: Equity=$${Math.round(input.equityUsd).toLocaleString()} (UGX ${Math.round(input.equityUgx).toLocaleString()}), DailyPnL=$${input.dailyPnlUsd.toFixed(2)}, Drawdown=${input.drawdownPct.toFixed(2)}%`,
    `Brokers & Outbox: Connected=${input.connectedBrokersCount}/${input.totalBrokersCount}, Drift=${input.openDriftCount}, UnknownOrders=${input.unknownOrdersCount}, OutboxPending=${input.outboxPendingCount}, DeadLetter=${input.outboxDeadLetterCount}`,
    anomalies.length > 0
      ? `Active Anomalies (${anomalies.length}): ${anomalies.map((a) => `[${a.severity}] ${a.code}: ${a.message}`).join(' | ')}`
      : 'Anomalies: None detected across all 7 supervised planes.',
  ];

  const deterministicBriefing =
    anomalies.length === 0
      ? `ATLAS Supervisor [${overallStatus} · ${postureScore}/100]: Autonomous loop healthy (${input.autopilotCycles} cycles, ${input.autopilotBuysTotal} buys / ${input.autopilotSellsTotal} sells, ${input.openPositionsCount} open positions). Risk Guardian ARMED (${input.gatesPassedCount}/${input.totalGatesCount} gates), audit chain verified, and dual-currency treasury at $${Math.round(input.equityUsd).toLocaleString()} (UGX ${Math.round(input.equityUgx).toLocaleString()}).`
      : `ATLAS Supervisor [${overallStatus} · ${postureScore}/100]: Detected ${anomalies.length} condition(s) requiring attention — ${anomalies.map((a) => a.message).join(' ')}`;

  return {
    reportId: `SUP-${nowMs.toString(36).toUpperCase()}`,
    capturedAtUtc: dual.utcIso,
    capturedAtEat: dual.eatIso,
    postureScore,
    overallStatus,
    planes,
    anomalies,
    deterministicBriefing,
    telemetryDigest: telemetryFacts.join('\n'),
    telemetryFacts,
  };
}
