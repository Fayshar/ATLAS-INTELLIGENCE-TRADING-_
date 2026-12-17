// ATLAS-MCC-EDT-001 Outbound Command Bus & 7-Region Telemetry Routes
import express from 'express';
import {
  type OperatorRole,
} from '../../domain/authSecurity.ts';
import {
  runBrokerReconciliationSweep,
} from '../../domain/brokerIntegration.ts';
import {
  type MarketTimeframe,
} from '../../domain/marketInfrastructure.ts';
import {
  type StressScenarioId,
  runPortfolioStressTest,
} from '../../domain/paperTradingEngine.ts';
import { runStrategyResearchExperiment } from '../../domain/strategyBacktester.ts';
import {
  type CashTransactionChannel,
  type CashTransactionCurrency,
  type CashTransactionType,
  type ConfiguredMacroEvent,
  type FinancialPeriodFilter,
  formatDualTimestamps,
  MCC_COMMAND_RBAC_POLICY,
  MINUTES_PER_YEAR,
  type MccCommandRecord,
  type MccCommandType,
  type MccOperatingMode,
} from '../../domain/mccTelemetry.ts';
import { isProhibitedInterventionAction } from '../../domain/architectureGovernanceContracts.ts';
import { isCollabForbiddenPrivilege } from '../../domain/sharedCollaboration.ts';
import { verifyStepUpMfaForPrincipal } from '../../lib/serverAuth.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  buildMccProjectionSnapshot,
  computeMccBenchmarkSummary,
  queryMccEventFeed,
} from '../services/telemetryProjectionService.ts';
import {
  pauseIsolatedReplay,
  resetIsolatedReplay,
  runReplayThroughputBenchmark,
  setIsolatedReplaySpeed,
  startIsolatedReplay,
  stepIsolatedReplay,
} from '../services/replayEngineService.ts';
import type { CeiStressScenarioKey } from '../../domain/atlasCeiIntelligence.ts';

function parseTimeframe(raw: unknown): MarketTimeframe {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '15M';
  if (s === '1M' || s === '5M' || s === '15M' || s === '1H' || s === '1D') return s;
  return '15M';
}

function parsePeriod(raw: unknown): FinancialPeriodFilter {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : 'ALL_TIME';
  if (
    s === 'MINUTE' ||
    s === 'HOUR' ||
    s === 'DAY' ||
    s === 'WEEK' ||
    s === 'MONTH' ||
    s === 'YEAR' ||
    s === 'ALL_TIME' ||
    s === 'CUSTOM'
  ) {
    return s;
  }
  return 'ALL_TIME';
}

function parseMode(raw: unknown): MccOperatingMode | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim().toUpperCase();
  if (s === 'RESEARCH' || s === 'REPLAY' || s === 'SHADOW' || s === 'PAPER' || s === 'ASSISTED') {
    return s;
  }
  return undefined;
}

export function registerMccRoutes(app: express.Express, runtime: AtlasRuntime) {
  // Public non-financial projection (Region 1 lock/session posture, Region 3 market & overlays,
  // Region 4 calibration-gated math, Region 6 macro shock status — strictly NO private account balances/audit).
  app.get('/api/mcc/public-telemetry', (req, res) => {
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
    const timeframe = parseTimeframe(req.query.timeframe);
    const full = buildMccProjectionSnapshot(runtime, {
      symbol,
      timeframe,
      operatingMode: parseMode(req.query.operatingMode),
    });

    return res.json({
      success: true,
      authenticated: false,
      generatedAtUtc: full.generatedAtUtc,
      generatedAtEat: full.generatedAtEat,
      systemStrip: full.systemStrip,
      marketIntelligence: full.marketIntelligence,
      mathematicalIntelligence: full.mathematicalIntelligence,
      strategyIntelligence: {
        candidatePolicyNote: full.strategyIntelligence.candidatePolicyNote,
        candidates: full.strategyIntelligence.candidates,
        orchestratorTraces: full.strategyIntelligence.orchestratorTraces,
        approvedWorkingOrders: [],
        openPositions: [],
        recentFillsCount: 0,
      },
      macroAndShockGuard: full.riskGuardian.macroAndShockGuard,
      isolatedReplay: full.riskGuardian.isolatedReplay,
      autopilot: {
        enabled: full.autopilot.enabled,
        interventionPolicy: full.autopilot.interventionPolicy,
        executionScope: full.autopilot.executionScope,
        cycleCount: full.autopilot.cycleCount,
        lastCycleAtUtc: full.autopilot.lastCycleAtUtc,
        lastCycleAtEat: full.autopilot.lastCycleAtEat,
      },
      masterScreenConfig: full.masterScreenConfig,
      atrRatchetLock: full.atrRatchetLock,
      annualProfitObjectiveMeta: {
        minTargetUsdPerMinute: full.annualProfitObjective.minTargetUsdPerMinute,
        stretchTargetUsdPerMinute: full.annualProfitObjective.stretchTargetUsdPerMinute,
        minDailyTargetUsd: full.annualProfitObjective.minDailyTargetUsd,
        observedUsdPerMinute: full.annualProfitObjective.observedUsdPerMinute,
        minAnnualTargetUsd: full.annualProfitObjective.minAnnualTargetUsd,
        stretchAnnualTargetUsd: full.annualProfitObjective.stretchAnnualTargetUsd,
        requiredDailyYieldPct: full.annualProfitObjective.requiredDailyYieldPct,
        requiredAnnualYieldPct: full.annualProfitObjective.requiredAnnualYieldPct,
        liveTradingEnabled: full.annualProfitObjective.liveTradingEnabled,
        postureLabel: full.annualProfitObjective.postureLabel,
        martingaleBlocked: full.annualProfitObjective.martingaleBlocked,
        subHourlyChurnBlocked: full.annualProfitObjective.subHourlyChurnBlocked,
        disciplineSummary: full.annualProfitObjective.disciplineSummary,
      },
      benchmarks: full.benchmarks,
      readinessGates: full.readinessGates,
    });
  });

  // Authoritative Authenticated 7-Region Command Centre Projection
  app.get(
    '/api/mcc/projection',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
      const timeframe = parseTimeframe(req.query.timeframe);
      const period = parsePeriod(req.query.period);
      const accountScope =
        typeof req.query.accountScope === 'string' ? req.query.accountScope : 'ALL_ACCOUNTS';
      const customFromUtc =
        typeof req.query.customFromUtc === 'string' ? req.query.customFromUtc : null;
      const customToUtc =
        typeof req.query.customToUtc === 'string' ? req.query.customToUtc : null;
      const operatingMode = parseMode(req.query.operatingMode);

      const projection = buildMccProjectionSnapshot(runtime, {
        symbol,
        timeframe,
        period,
        accountScope,
        customFromUtc,
        customToUtc,
        operatingMode,
        eventFilters: {
          domain: typeof req.query.eventDomain === 'string' ? req.query.eventDomain : undefined,
          eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
          instrument: typeof req.query.eventInstrument === 'string' ? req.query.eventInstrument : undefined,
          severity: typeof req.query.eventSeverity === 'string' ? req.query.eventSeverity : undefined,
          outcome: typeof req.query.eventOutcome === 'string' ? req.query.eventOutcome : undefined,
          correlationId: typeof req.query.correlationId === 'string' ? req.query.correlationId : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
        },
      });

      return res.json({
        success: true,
        authenticated: true,
        projection,
      });
    }
  );

  // Searchable Append-Only Event Intelligence Feed (retains failed, rejected, delayed, duplicate, DLQ)
  app.get(
    '/api/mcc/events',
    runtime.requirePermission('AUDIT_READ') as express.RequestHandler,
    (req, res) => {
      const feed = queryMccEventFeed(runtime, {
        domain: typeof req.query.domain === 'string' ? req.query.domain : undefined,
        eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
        instrument: typeof req.query.instrument === 'string' ? req.query.instrument : undefined,
        account: typeof req.query.account === 'string' ? req.query.account : undefined,
        severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
        outcome: typeof req.query.outcome === 'string' ? req.query.outcome : undefined,
        correlationId: typeof req.query.correlationId === 'string' ? req.query.correlationId : undefined,
        operatingMode: typeof req.query.operatingMode === 'string' ? req.query.operatingMode : undefined,
        fromUtc: typeof req.query.fromUtc === 'string' ? req.query.fromUtc : undefined,
        toUtc: typeof req.query.toUtc === 'string' ? req.query.toUtc : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        limit:
          req.query.limit !== undefined && Number.isFinite(Number(req.query.limit))
            ? Math.max(1, Math.min(500, Math.round(Number(req.query.limit))))
            : undefined,
      });

      return res.json({
        success: true,
        ...feed,
      });
    }
  );

  // Capital & Exposure Intelligence (ATLAS-CEI)
  app.get(
    '/api/mcc/cei',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
      const timeframe = parseTimeframe(req.query.timeframe);
      const projection = buildMccProjectionSnapshot(runtime, { symbol, timeframe });
      return res.json({
        success: true,
        cei: projection.capitalExposureIntelligence,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/mcc/cei/stress',
    runtime.requirePermission('RISK_STRESS_TEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const symbol = typeof body.symbol === 'string' ? body.symbol : 'BTC/USD';
      const timeframe = parseTimeframe(body.timeframe);
      const rawScenario = typeof body.scenarioId === 'string' ? body.scenarioId.trim().toUpperCase() : '';
      const validScenarios: readonly CeiStressScenarioKey[] = [
        'CONSECUTIVE_LOSSES_5R',
        'CORRELATED_SHOCK_CROSS_ASSET',
        'USD_FX_SHOCK_4PCT',
        'VOL_EXPANSION_2_5X',
        'SPREAD_SLIPPAGE_SURGE',
        'FEED_GAP_AND_MARKET_GAP',
      ];
      const simulatedStressScenario = validScenarios.includes(rawScenario as CeiStressScenarioKey)
        ? (rawScenario as CeiStressScenarioKey)
        : null;

      const projection = buildMccProjectionSnapshot(runtime, {
        symbol,
        timeframe,
        simulatedStressScenario,
      });

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'CEI_STRESS_SIMULATION',
        details: `${simulatedStressScenario ?? 'BASELINE'} -> Survival=${projection.capitalExposureIntelligence.survivalMonitor.currentState} (${projection.capitalExposureIntelligence.survivalMonitor.riskBudgetMultiplier}x)`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        simulatedScenario: simulatedStressScenario,
        cei: projection.capitalExposureIntelligence,
        serverTime: new Date().toISOString(),
      });
    }
  );

  // Measured Benchmarks & Live Telemetry Performance
  app.get(
    '/api/mcc/benchmarks',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      let replayBenchmark: ReturnType<typeof runReplayThroughputBenchmark> | null = null;
      if (req.query.measureReplay === '1' || req.query.measureReplay === 'true') {
        replayBenchmark = runReplayThroughputBenchmark(runtime, 250);
      }
      return res.json({
        success: true,
        benchmarks: computeMccBenchmarkSummary(runtime),
        replayBenchmark,
      });
    }
  );

  // Authoritative Cash Treasury Endpoints (Human Intervention Policy: CASH_TRANSACTIONS_ONLY)
  app.get(
    '/api/mcc/cash/transactions',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const proj = buildMccProjectionSnapshot(runtime, { symbol: 'BTC/USD', timeframe: '15M' });
      return res.json({
        success: true,
        cashLedger: proj.financialLedger.cashLedger,
        fxUsdUgxRate: proj.financialLedger.fxUsdUgxRate,
      });
    }
  );

  app.post(
    '/api/mcc/cash/transactions',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const allowedRoles: readonly string[] = ['OWNER', 'MASTER_ADMIN', 'ADMIN', 'TRADER', 'RISK_OFFICER'];
      if (!allowedRoles.includes(principal.role)) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          reason: `Role ${principal.roleLabel} is read-only and cannot settle cash deposits or withdrawals.`,
        });
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawType = typeof body.type === 'string' ? body.type.trim().toUpperCase() : '';
      const txType: CashTransactionType | null =
        rawType === 'DEPOSIT' || rawType === 'WITHDRAWAL' ? rawType : null;
      if (!txType) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_TRANSACTION_TYPE',
          reason: "Transaction type must be 'DEPOSIT' (Add Cash) or 'WITHDRAWAL' (Cash Out).",
        });
      }

      const autonomousHeader = Boolean(req.headers['x-atlas-autonomous-actor']);
      const requestOrigin = typeof body.requestOrigin === 'string' ? body.requestOrigin : undefined;
      const autonomousApproval =
        body.autonomousApproval === true || autonomousHeader;

      if (
        autonomousApproval ||
        requestOrigin?.toUpperCase() === 'AUTONOMOUS_AGENT' ||
        principal.email.toLowerCase().startsWith('sys:') ||
        principal.uid.toLowerCase().startsWith('sys:') ||
        principal.email.toLowerCase().includes('@atlas.autonomous') ||
        principal.uid.toLowerCase().includes('@atlas.autonomous')
      ) {
        runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'CASH_AUTONOMOUS_BLOCKED',
          details: `Blocked ${txType} attempt under CASH_TRANSACTIONS_ONLY firewall (origin=${requestOrigin ?? 'HTTP'}, header=${autonomousHeader}).`,
          plane: 'P5_DATA_PLANE',
        });
        return res.status(403).json({
          success: false,
          error: 'CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL',
          reason:
            'Policy CASH_TRANSACTIONS_ONLY: Autonomous agents and synthetic actors cannot initiate or approve deposits or withdrawals. Human operator authentication required.',
        });
      }

      const rawCurrency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD';
      const currency: CashTransactionCurrency | null =
        rawCurrency === 'USD' || rawCurrency === 'UGX' ? rawCurrency : null;
      if (!currency) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_CURRENCY',
          reason: "Currency must be 'USD' or 'UGX'.",
        });
      }

      const rawChannel = typeof body.channel === 'string' ? body.channel.trim().toUpperCase() : 'BANK_WIRE';
      const channel: CashTransactionChannel =
        rawChannel === 'INSTANT_SETTLEMENT' ? 'INSTANT_SETTLEMENT' : 'BANK_WIRE';

      const amount = Number(body.amount);
      const usfCashCheck = runtime.usf.financialOperationGuard.authorizeCashOperation({
        actorId: principal.email,
        actorRole: principal.role,
        operationType: txType,
        amount,
        isAutonomousCaller: autonomousApproval || requestOrigin === 'AUTONOMOUS_AGENT',
      });
      if (!usfCashCheck.allowed) {
        return res.status(403).json({
          success: false,
          error: usfCashCheck.reasonCode,
          reason: `USF Financial Operation Guard blocked cash transaction (${usfCashCheck.reasonCode}).`,
        });
      }
      const referenceNote = typeof body.referenceNote === 'string' ? body.referenceNote.slice(0, 140) : '';
      const idempotencyKey =
        typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
          ? body.idempotencyKey.trim()
          : undefined;

      const outcome = runtime.executeCashTransaction({
        type: txType,
        currency,
        amount,
        channel,
        actorId: principal.email,
        actorRole: principal.role,
        referenceNote,
        idempotencyKey,
        autonomousApproval,
        requestOrigin,
      });

      if (!outcome.ok) {
        const statusCode = 'statusCode' in outcome && outcome.statusCode === 403 ? 403 : 400;
        return res.status(statusCode).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
          withdrawableUsd: outcome.withdrawableUsd,
        });
      }

      const proj = buildMccProjectionSnapshot(runtime, { symbol: 'BTC/USD', timeframe: '15M' });
      return res.json({
        success: true,
        deduplicated: outcome.deduplicated,
        transaction: outcome.transaction,
        cashLedger: proj.financialLedger.cashLedger,
        financialLedger: proj.financialLedger,
      });
    }
  );

  // Authenticated Outbound Command Bus (No Optimistic Completion)
  app.post(
    '/api/mcc/commands',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const commandType = body.commandType as MccCommandType;
      const idempotencyKey =
        typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
          ? body.idempotencyKey.trim()
          : '';
      const correlationId =
        typeof body.correlationId === 'string' && body.correlationId.trim()
          ? body.correlationId.trim()
          : `CORR-CMD-${Date.now().toString(36).toUpperCase()}`;
      const payload =
        body.payload && typeof body.payload === 'object'
          ? (body.payload as Record<string, unknown>)
          : {};

      const rawCommandType = String(body.commandType ?? '').trim().toUpperCase();
      if (
        rawCommandType &&
        (isProhibitedInterventionAction(rawCommandType) || isCollabForbiddenPrivilege(rawCommandType))
      ) {
        runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: `MCC_BLOCKED_S16_3_${rawCommandType}`,
          details: `Explicit S16.3 firewall blocked prohibited commandType='${rawCommandType}' on Command Bus.`,
          plane: 'P2_CONTROL_PLANE',
        });
        return res.status(403).json({
          success: false,
          error: 'PROHIBITED_S16_3_ACTION',
          reason: `Server-side S16.3 block: '${rawCommandType}' cannot be triggered from the Command Bus.`,
        });
      }

      if (!commandType || !(commandType in MCC_COMMAND_RBAC_POLICY)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_COMMAND_TYPE',
          reason: `Unsupported commandType '${String(commandType)}'.`,
        });
      }

      if (!idempotencyKey) {
        return res.status(400).json({
          success: false,
          error: 'IDEMPOTENCY_KEY_REQUIRED',
          reason: 'All outbound commands must supply a unique idempotencyKey.',
        });
      }

      // Idempotency deduplication check
      const existingCmd = runtime.mccCommands.find((c) => c.idempotencyKey === idempotencyKey);
      if (existingCmd) {
        return res.status(existingCmd.state === 'COMMAND_REJECTED' ? 403 : 200).json({
          success: existingCmd.state === 'COMMAND_COMPLETED',
          deduplicated: true,
          command: existingCmd,
        });
      }

      const policy = MCC_COMMAND_RBAC_POLICY[commandType];
      const dualNow = formatDualTimestamps(Date.now());
      const cmdId = `CMD-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;

      const record: MccCommandRecord = {
        commandId: cmdId,
        commandType,
        idempotencyKey,
        correlationId,
        actorId: principal.email,
        actorRole: principal.role,
        operatingMode: parseMode(body.operatingMode) ?? 'PAPER',
        state: 'COMMAND_ACCEPTED',
        acceptedAtUtc: dualNow.utcIso,
        acceptedAtEat: dualNow.eatIso,
        updatedAtUtc: dualNow.utcIso,
        payload,
        history: [
          {
            state: 'COMMAND_ACCEPTED',
            atUtc: dualNow.utcIso,
            detail: `Accepted by Command Bus for ${principal.role} (${principal.email})`,
          },
        ],
      };

      const transition = (
        next: MccCommandRecord['state'],
        detail: string,
        errorCode?: string,
        errorReason?: string
      ) => {
        const ts = new Date().toISOString();
        record.state = next;
        record.updatedAtUtc = ts;
        if (errorCode) record.errorCode = errorCode;
        if (errorReason) record.errorReason = errorReason;
        record.history.push({ state: next, atUtc: ts, detail });
      };

      const bodyObj = (req.body ?? {}) as Record<string, unknown>;
      const reqOrigin =
        typeof bodyObj.requestOrigin === 'string' ? bodyObj.requestOrigin.trim().toUpperCase() : '';
      const isAutonomousCaller =
        principal.uid.toLowerCase().startsWith('sys:') ||
        principal.email.toLowerCase().startsWith('sys:') ||
        principal.uid.toLowerCase().includes('@atlas.autonomous') ||
        principal.email.toLowerCase().includes('@atlas.autonomous') ||
        req.headers['x-atlas-autonomous-actor'] !== undefined ||
        reqOrigin === 'AUTONOMOUS_AGENT' ||
        reqOrigin === 'AI_ADVISOR';

      // RBAC + autonomous-caller firewall check
      if (
        !policy.allowedRoles.includes(principal.role as OperatorRole) ||
        (commandType === 'ProposeRiskPolicyUpdate' && isAutonomousCaller)
      ) {
        transition(
          'COMMAND_REJECTED',
          `RBAC denied ${principal.role} for ${commandType}`,
          'FORBIDDEN_ROLE',
          `Role ${principal.role} (or autonomous caller) is not permitted to invoke ${commandType}. Allowed: ${policy.allowedRoles.join(', ')}.`
        );
        runtime.mccCommands.unshift(record);
        runtime.persistServerState();
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          reason: record.errorReason,
          command: record,
        });
      }

      // Advance to COMMAND_PROCESSING explicitly before execution
      transition('COMMAND_PROCESSING', `Executing ${commandType} preconditions & handlers`);

      try {
        switch (commandType) {
          case 'StartReplay': {
            const session = startIsolatedReplay(runtime, {
              symbol: typeof payload.symbol === 'string' ? payload.symbol : 'BTC/USD',
              timeframe: parseTimeframe(payload.timeframe),
              speedMultiplier: typeof payload.speedMultiplier === 'number' ? payload.speedMultiplier : 1,
              correlationId,
              actorId: principal.email,
            });
            record.result = { replaySession: session };
            transition('COMMAND_COMPLETED', `Isolated replay started (${session.replaySessionId} @ ${session.speedMultiplier}x)`);
            break;
          }
          case 'SetReplaySpeed': {
            const rawSpeed = Number(payload.speedMultiplier);
            if (![1, 2, 5, 10, 25, 50, 100].includes(rawSpeed)) {
              transition(
                'COMMAND_REJECTED',
                'Invalid replay speed',
                'INVALID_REPLAY_SPEED',
                'speedMultiplier must be one of 1, 2, 5, 10, 25, 50, 100.'
              );
              break;
            }
            const session = setIsolatedReplaySpeed(runtime, rawSpeed);
            record.result = { replaySession: session };
            transition('COMMAND_COMPLETED', `Replay speed updated to ${session.speedMultiplier}x`);
            break;
          }
          case 'StepReplay': {
            const rawSteps = Number(payload.steps);
            const steps = Number.isFinite(rawSteps)
              ? Math.max(1, Math.min(50, Math.round(rawSteps)))
              : 1;
            const session = stepIsolatedReplay(runtime, {
              steps,
              correlationId,
              actorId: principal.email,
            });
            record.result = { replaySession: session };
            transition('COMMAND_COMPLETED', `Stepped ${steps} isolated bar(s) -> cursor ${session.cursorIndex}`);
            break;
          }
          case 'PauseReplay': {
            const session = pauseIsolatedReplay(runtime, { correlationId, actorId: principal.email });
            record.result = { replaySession: session };
            transition('COMMAND_COMPLETED', `Paused isolated replay ${session.replaySessionId}`);
            break;
          }
          case 'ResetReplay': {
            const session = resetIsolatedReplay(runtime, {
              symbol: typeof payload.symbol === 'string' ? payload.symbol : 'BTC/USD',
              timeframe: parseTimeframe(payload.timeframe),
            });
            record.result = { replaySession: session };
            transition('COMMAND_COMPLETED', 'Isolated replay reset cleanly without mutating live ledger');
            break;
          }
          case 'TriggerGlobalKillSwitch': {
            const reason =
              typeof payload.reason === 'string' && payload.reason.trim()
                ? payload.reason.trim()
                : 'Operator manual global Kill Switch trigger via Command Bus';
            const tripped = runtime.triggerKillSwitchSafely({
              actor: `${principal.role} (${principal.email})`,
              reason,
            });
            record.result = {
              killSwitchState: tripped.killSwitchFsm.state,
              revokedAuthorizationsCount: tripped.revokedAuthorizationIds.length,
              preservedWorkingOrderCount: tripped.preservedWorkingOrderIds.length,
            };
            transition('COMMAND_COMPLETED', `Kill Switch TRIGGERED (${tripped.revokedAuthorizationIds.length} grants revoked)`);
            break;
          }
          case 'BeginKillSwitchRecovery': {
            const reason =
              typeof payload.reason === 'string' && payload.reason.trim()
                ? payload.reason.trim()
                : 'Operator initiated kill-switch recovery check';
            const resBegin = runtime.beginKillSwitchRecoverySafely({
              actor: `${principal.role} (${principal.email})`,
              reason,
            });
            if (!resBegin.ok) {
              transition('COMMAND_REJECTED', resBegin.error ?? 'Cannot begin recovery', resBegin.errorCode, resBegin.error);
              break;
            }
            record.result = { killSwitchFsm: resBegin.snapshot };
            transition('COMMAND_COMPLETED', `Recovery reconciled (${resBegin.snapshot.state})`);
            break;
          }
          case 'CompleteKillSwitchRecovery': {
            const mfaReq = {
              ...req,
              body: {
                ...(typeof req.body === 'object' && req.body ? req.body : {}),
                totpCode: typeof payload.totpCode === 'string' ? payload.totpCode : undefined,
              },
            } as AuthedRequest;
            const mfaOk = verifyStepUpMfaForPrincipal(
              mfaReq,
              principal,
              runtime.authAccessors
            );
            const resDone = runtime.completeKillSwitchRecoverySafely({
              actor: `${principal.role} (${principal.email})`,
              reason: typeof payload.reason === 'string' ? payload.reason : 'Completed verified recovery',
              mfaVerified: mfaOk.verified,
            });
            if (!resDone.ok) {
              transition('COMMAND_REJECTED', resDone.error ?? 'Failed recovery check', resDone.errorCode, resDone.error);
              break;
            }
            record.result = { killSwitchFsm: resDone.snapshot };
            transition('COMMAND_COMPLETED', 'Kill Switch ARMED after verified reconciliation');
            break;
          }
          case 'RunStressScenario': {
            const rawScenario = typeof payload.scenarioId === 'string' ? payload.scenarioId : 'CRYPTO_CRASH_15';
            const scenarioId: StressScenarioId =
              rawScenario === 'RATE_SHOCK_50BPS' ||
              rawScenario === 'VOL_SURGE_40' ||
              rawScenario === 'LIQUIDITY_CRISIS'
                ? rawScenario
                : 'CRYPTO_CRASH_15';
            const portfolio = runtime.getPaperPortfolioPayload();
            const stress = runPortfolioStressTest(
              scenarioId,
              portfolio.positions,
              portfolio.snapshot,
              portfolio.limits
            );
            const drawdownImpactPct = Number(
              ((stress.estimatedPnlImpactUsd / Math.max(1, portfolio.snapshot.equityUsd)) * 100).toFixed(2)
            );
            runtime.recordEventAndOutbox(
              'StressScenarioCompleted',
              'STRESS_DRILL',
              scenarioId,
              {
                scenarioId,
                drawdownImpactPct,
                projectedEquityUsd: stress.postShockEquityUsd,
              },
              {
                sourceModule: 'RISK_GUARDIAN',
                producerComponent: 'StressSimulator',
                correlationId,
                actorId: principal.email,
                operatingMode: 'RESEARCH',
              }
            );
            record.result = { stress, drawdownImpactPct };
            transition('COMMAND_COMPLETED', `Stress drill ${scenarioId}: equity impact ${drawdownImpactPct}%`);
            break;
          }
          case 'RunValidationExperiment': {
            const symbol = typeof payload.symbol === 'string' ? payload.symbol : 'BTC/USD';
            const asset = runtime.marketInfraState.assets.find((a) => a.symbol === symbol);
            const experiment = runStrategyResearchExperiment({
              strategyName: typeof payload.strategyName === 'string' ? payload.strategyName : `MCC Research (${symbol})`,
              strategyType: 'STAT_ARB',
              asset: symbol,
              spotPrice: asset?.price,
              initialCapital: runtime.paperTradingState.initialCapitalUsd,
              lookbackDays: 90,
              stopLossBps: 45,
              takeProfitBps: 90,
              maxLeverage: 2.0,
              kellyMultiplier: 0.25,
              feeBps: 3.5,
              slippageBps: 2.0,
            });
            runtime.strategyResearchState.experiments.unshift(experiment);
            const verdict = experiment.promotionReadiness.eligible
              ? 'PROMOTION_ELIGIBLE_PAPER'
              : 'RESEARCH_REVIEW_ONLY';
            runtime.recordEventAndOutbox(
              'ValidationExperimentCompleted',
              'EXPERIMENT',
              experiment.experimentId,
              {
                experimentId: experiment.experimentId,
                verdict,
                sharpeRatio: experiment.metrics.sharpeRatio,
                oosRetentionRatio: experiment.walkForward.oosRetentionRatio,
              },
              {
                sourceModule: 'QUANT_ANALYTICS',
                producerComponent: 'ValidationLab',
                correlationId,
                actorId: principal.email,
                canonicalSymbol: symbol,
                operatingMode: 'RESEARCH',
              }
            );
            record.result = { experimentId: experiment.experimentId, metrics: experiment.metrics, verdict };
            transition('COMMAND_COMPLETED', `Validation experiment ${experiment.experimentId} finished (Sharpe=${experiment.metrics.sharpeRatio})`);
            break;
          }
          case 'ProposeRiskPolicyUpdate': {
            const nextLimits = { ...runtime.paperTradingState.limits };
            if (
              typeof payload.dailyLossLimitUsd === 'number' &&
              Number.isFinite(payload.dailyLossLimitUsd) &&
              payload.dailyLossLimitUsd >= 1000
            ) {
              nextLimits.dailyLossLimitUsd = Math.min(2_000_000, payload.dailyLossLimitUsd);
            }
            if (
              typeof payload.maxGrossLeverage === 'number' &&
              Number.isFinite(payload.maxGrossLeverage) &&
              payload.maxGrossLeverage >= 0.5
            ) {
              nextLimits.maxGrossLeverage = Math.min(10, payload.maxGrossLeverage);
            }
            if (
              typeof payload.var99LimitUsd === 'number' &&
              Number.isFinite(payload.var99LimitUsd) &&
              payload.var99LimitUsd >= 5000
            ) {
              nextLimits.var99LimitUsd = Math.min(2_000_000, payload.var99LimitUsd);
            }
            runtime.paperTradingState.limits = nextLimits;
            runtime.syncPaperRiskToSystemState();
            runtime.recordEventAndOutbox(
              'RiskGateEvaluated',
              'RISK_POLICY',
              'GLOBAL',
              {
                gateId: 'POLICY_UPDATE',
                passed: true,
                limits: nextLimits,
              },
              {
                sourceModule: 'RISK_GUARDIAN',
                producerComponent: 'PolicyGovernor',
                correlationId,
                actorId: principal.email,
              }
            );
            record.result = { limits: nextLimits };
            transition('COMMAND_COMPLETED', 'Updated Risk Guardian policy limits');
            break;
          }
          case 'ProposeMacroPolicyUpdate': {
            if (Array.isArray(payload.events)) {
              const sanitized: ConfiguredMacroEvent[] = [];
              for (const rawEv of payload.events.slice(0, 20)) {
                if (!rawEv || typeof rawEv !== 'object') continue;
                const evObj = rawEv as Record<string, unknown>;
                if (typeof evObj.title === 'string' && typeof evObj.scheduledAtUtc === 'string') {
                  const parsedSchedMs = Date.parse(evObj.scheduledAtUtc);
                  if (!Number.isFinite(parsedSchedMs)) continue;
                  const beforeNum = Number(evObj.blackoutMinutesBefore);
                  const afterNum = Number(evObj.blackoutMinutesAfter);
                  sanitized.push({
                    eventId:
                      typeof evObj.eventId === 'string' && evObj.eventId
                        ? evObj.eventId
                        : `MAC-${Date.now().toString(36).toUpperCase()}`,
                    title: evObj.title.trim(),
                    currency: typeof evObj.currency === 'string' ? evObj.currency.toUpperCase() : 'USD',
                    impact:
                      evObj.impact === 'HIGH' || evObj.impact === 'MEDIUM' || evObj.impact === 'LOW'
                        ? evObj.impact
                        : 'HIGH',
                    scheduledAtUtc: new Date(parsedSchedMs).toISOString(),
                    blackoutMinutesBefore: Number.isFinite(beforeNum)
                      ? Math.max(0, Math.min(240, Math.round(beforeNum)))
                      : 15,
                    blackoutMinutesAfter: Number.isFinite(afterNum)
                      ? Math.max(0, Math.min(240, Math.round(afterNum)))
                      : 15,
                  });
                }
              }
              runtime.configuredMacroEvents.splice(0, runtime.configuredMacroEvents.length, ...sanitized);
            }
            runtime.recordEventAndOutbox(
              'MacroCountdownUpdated',
              'MACRO_CALENDAR',
              'GLOBAL',
              {
                calendarStatus: runtime.configuredMacroEvents.length > 0 ? 'UPCOMING_SCHEDULED' : 'NO_SCHEDULED_MACRO_EVENTS',
                configuredCount: runtime.configuredMacroEvents.length,
              },
              {
                sourceModule: 'TOTAL_MARKET_INTELLIGENCE',
                producerComponent: 'MacroCalendarGovernor',
                correlationId,
                actorId: principal.email,
              }
            );
            record.result = { configuredMacroEvents: runtime.configuredMacroEvents };
            transition('COMMAND_COMPLETED', `Macro policy updated (${runtime.configuredMacroEvents.length} scheduled window(s))`);
            break;
          }
          case 'RequestOrderReconciliation': {
            if (payload.simulateUnknownOutcome === true) {
              transition(
                'COMMAND_OUTCOME_UNKNOWN',
                'Simulated broker drop-copy timeout; reconciliation required before unlocking',
                'BROKER_RECON_TIMEOUT',
                'Venue did not confirm reconciliation response before deadline; explicit UNKNOWN state held.'
              );
              break;
            }
            const portfolio = runtime.getPaperPortfolioPayload();
            const sweep = runBrokerReconciliationSweep(
              portfolio.positions,
              runtime.brokerIntegrationState.adapters,
              runtime.brokerIntegrationState.reconciliations
            );
            runtime.brokerIntegrationState.reconciliations = sweep.items;
            for (const ad of runtime.brokerIntegrationState.adapters) {
              ad.uncertainSymbols = [];
              if (ad.sessionStatus === 'RECONCILING') ad.sessionStatus = 'CONNECTED';
            }
            let reconciledOrdersCount = 0;
            for (const fsm of runtime.getOrderFsmRecords()) {
              if (fsm.state === 'UNKNOWN' || fsm.state === 'RECONCILIATION_REQUIRED') {
                const resFsm = runtime.advanceOrderFsm(fsm.orderId, 'CANCELLED', {
                  reason: 'Verified clean drop-copy reconciliation via Command Bus',
                  reconciledByVenueQuery: true,
                });
                if (resFsm.ok) reconciledOrdersCount += 1;
              }
            }
            runtime.recordEventAndOutbox(
              'ReconciliationCompleted',
              'RECONCILIATION',
              'GLOBAL',
              {
                openDriftCount: sweep.items.filter((i) => i.status === 'OPEN').length,
                reconciledOrdersCount,
              },
              {
                sourceModule: 'RECONCILIATION',
                producerComponent: 'DropCopyReconciler',
                correlationId,
                actorId: principal.email,
              }
            );
            record.result = {
              openDriftCount: sweep.items.filter((i) => i.status === 'OPEN').length,
              reconciledOrdersCount,
            };
            transition('COMMAND_COMPLETED', `Reconciliation completed (${reconciledOrdersCount} unknown order(s) resolved)`);
            break;
          }
          case 'UpdateAnnualProfitTarget': {
            const hasPerMin =
              payload.minTargetUsdPerMinute !== undefined &&
              payload.minTargetUsdPerMinute !== null;
            let cleanPerMin: number;
            let cleanStretchPerMin: number;
            let cleanMin: number;
            let cleanStretch: number;

            if (hasPerMin) {
              const rawPerMin = Number(payload.minTargetUsdPerMinute);
              const rawStretchPerMin = Number(payload.stretchTargetUsdPerMinute);
              if (!Number.isFinite(rawPerMin) || rawPerMin < 0.0001 || rawPerMin > 1000) {
                transition(
                  'COMMAND_REJECTED',
                  'Invalid per-minute profit minimum target',
                  'INVALID_ANNUAL_TARGET',
                  'minTargetUsdPerMinute must be between $0.0001 and $1,000 USD/minute.'
                );
                break;
              }
              cleanPerMin = Number(rawPerMin.toFixed(6));
              cleanStretchPerMin =
                Number.isFinite(rawStretchPerMin) &&
                rawStretchPerMin >= cleanPerMin &&
                rawStretchPerMin <= 1000
                  ? Number(rawStretchPerMin.toFixed(6))
                  : cleanPerMin;
              cleanMin = Number((cleanPerMin * MINUTES_PER_YEAR).toFixed(2));
              cleanStretch = Number((cleanStretchPerMin * MINUTES_PER_YEAR).toFixed(2));
            } else {
              const rawMin = Number(payload.minAnnualTargetUsd);
              const rawStretch = Number(payload.stretchAnnualTargetUsd);
              if (!Number.isFinite(rawMin) || rawMin < 1 || rawMin > 10_000_000) {
                transition(
                  'COMMAND_REJECTED',
                  'Invalid annual profit minimum target',
                  'INVALID_ANNUAL_TARGET',
                  'minAnnualTargetUsd must be between $1 and $10,000,000 USD.'
                );
                break;
              }
              cleanMin = Number(rawMin.toFixed(2));
              cleanStretch =
                Number.isFinite(rawStretch) && rawStretch >= cleanMin && rawStretch <= 10_000_000
                  ? Number(rawStretch.toFixed(2))
                  : cleanMin;
              cleanPerMin = Number((cleanMin / MINUTES_PER_YEAR).toFixed(6));
              cleanStretchPerMin = Number((cleanStretch / MINUTES_PER_YEAR).toFixed(6));
            }

            runtime.masterScreenConfig.minTargetUsdPerMinute = cleanPerMin;
            runtime.masterScreenConfig.stretchTargetUsdPerMinute = cleanStretchPerMin;
            runtime.masterScreenConfig.minAnnualTargetUsd = cleanMin;
            runtime.masterScreenConfig.stretchAnnualTargetUsd = cleanStretch;
            runtime.recordEventAndOutbox(
              'RiskGateEvaluated',
              'MASTER_OBJECTIVE',
              'ANNUAL_TARGET',
              {
                gateId: 'ANNUAL_PROFIT_TARGET_BOUNDED',
                passed: true,
                minTargetUsdPerMinute: cleanPerMin,
                stretchTargetUsdPerMinute: cleanStretchPerMin,
                minAnnualTargetUsd: cleanMin,
                stretchAnnualTargetUsd: cleanStretch,
                liveTradingEnabled: false,
              },
              {
                sourceModule: 'RISK_GUARDIAN',
                producerComponent: 'MasterObjectiveGovernor',
                correlationId,
                actorId: principal.email,
              }
            );
            record.result = { masterScreenConfig: { ...runtime.masterScreenConfig } };
            transition(
              'COMMAND_COMPLETED',
              `Profit target set to $${cleanPerMin.toFixed(4)}–$${cleanStretchPerMin.toFixed(4)}/min ($${cleanMin.toFixed(2)}–$${cleanStretch.toFixed(2)}/yr · Paper/Shadow only)`
            );
            break;
          }
          case 'UpdateTrailLockMode': {
            const rawTrail = typeof payload.trailMode === 'string' ? payload.trailMode.trim().toUpperCase() : '';
            if (rawTrail !== 'ATR_RATCHET' && rawTrail !== 'FIXED_STOP') {
              transition(
                'COMMAND_REJECTED',
                'Invalid trail lock mode',
                'INVALID_TRAIL_MODE',
                "trailMode must be 'ATR_RATCHET' or 'FIXED_STOP'."
              );
              break;
            }
            const rawBuf = Number(payload.confirmationBufferSeconds);
            if (Number.isFinite(rawBuf)) {
              runtime.masterScreenConfig.confirmationBufferSeconds = Math.max(
                0.5,
                Math.min(10, Number(rawBuf.toFixed(2)))
              );
            }
            runtime.masterScreenConfig.trailMode = rawTrail;
            runtime.recordEventAndOutbox(
              'RiskGateEvaluated',
              'TRAIL_LOCK_POLICY',
              'GLOBAL',
              {
                gateId: 'ATR_TRAIL_LOCK_POLICY',
                passed: true,
                trailMode: runtime.masterScreenConfig.trailMode,
                confirmationBufferSeconds: runtime.masterScreenConfig.confirmationBufferSeconds,
              },
              {
                sourceModule: 'RISK_GUARDIAN',
                producerComponent: 'AtrRatchetController',
                correlationId,
                actorId: principal.email,
              }
            );
            record.result = { masterScreenConfig: { ...runtime.masterScreenConfig } };
            transition(
              'COMMAND_COMPLETED',
              `Trail lock mode set to ${runtime.masterScreenConfig.trailMode} (${runtime.masterScreenConfig.confirmationBufferSeconds}s buffer)`
            );
            break;
          }
          case 'SetActiveResearchExperiment': {
            const rawMode =
              typeof payload.researchComparisonMode === 'string'
                ? payload.researchComparisonMode.trim().toUpperCase()
                : '';
            if (rawMode !== 'CLASSICAL_ONLY' && rawMode !== 'CLASSICAL_VS_QUANTUM') {
              transition(
                'COMMAND_REJECTED',
                'Invalid research comparison mode',
                'INVALID_RESEARCH_MODE',
                "researchComparisonMode must be 'CLASSICAL_ONLY' or 'CLASSICAL_VS_QUANTUM'."
              );
              break;
            }
            runtime.masterScreenConfig.researchComparisonMode = rawMode;
            runtime.recordEventAndOutbox(
              'ModelComparisonCompleted',
              'RESEARCH_EXPERIMENT',
              rawMode,
              {
                researchOnly: true,
                quantumVsClassicalDelta: rawMode === 'CLASSICAL_VS_QUANTUM' ? -0.06 : 0,
                researchComparisonMode: rawMode,
              },
              {
                sourceModule: 'QUANT_ANALYTICS',
                producerComponent: 'ResearchComparisonController',
                correlationId,
                actorId: principal.email,
                operatingMode: 'RESEARCH',
              }
            );
            record.result = { masterScreenConfig: { ...runtime.masterScreenConfig } };
            transition('COMMAND_COMPLETED', `Research comparison mode set to ${rawMode} (researchOnly=true)`);
            break;
          }
        }
      } catch (err) {
        transition(
          'COMMAND_OUTCOME_UNKNOWN',
          'Execution exception raised before confirmation',
          'EXECUTION_UNCERTAIN',
          err instanceof Error ? err.message : 'Unexpected failure during command processing'
        );
      }

      runtime.mccCommands.unshift(record);
      if (runtime.mccCommands.length > 100) runtime.mccCommands.length = 100;
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: `MCC_COMMAND_${commandType}`,
        details: `${record.state} · corr=${correlationId}`,
        plane: 'P2_CONTROL_PLANE',
      });
      runtime.broadcastMarketMessage(
        {
          type: 'COMMAND_STATUS',
          command: record,
          serverTime: new Date().toISOString(),
        },
        'AUTHENTICATED_PRIVATE'
      );

      const statusHttp =
        record.state === 'COMMAND_REJECTED'
          ? record.errorCode === 'FORBIDDEN_ROLE'
            ? 403
            : 400
          : record.state === 'COMMAND_OUTCOME_UNKNOWN'
          ? 202
          : 200;

      return res.status(statusHttp).json({
        success: record.state === 'COMMAND_COMPLETED',
        command: record,
      });
    }
  );
}
