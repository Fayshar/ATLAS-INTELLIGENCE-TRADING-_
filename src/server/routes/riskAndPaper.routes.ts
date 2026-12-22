import crypto from 'crypto';
import express from 'express';
import { hasPermission } from '../../domain/authSecurity.ts';
import {
  dispatchToBrokerAdapter,
  evaluateBrokerRoutingGate,
  resolveAdapterIdForSymbol,
} from '../../domain/brokerIntegration.ts';
import {
  PaperFillRecord,
  PaperRiskLimits,
  StressScenarioId,
  createSeededPaperState,
  evaluatePaperOrderPreTrade,
  matchPaperOrder,
  runPortfolioStressTest,
} from '../../domain/paperTradingEngine.ts';
import {
  ShortLivedAuthorizationToken,
} from '../../domain/riskAuthorization.ts';
import { resolveBrokerCapability } from '../../domain/brokerCapabilityRegistry.ts';
import { evaluateVenueExecutionPolicy } from '../../domain/phase3Readiness.ts';
import { verifyStepUpMfaForPrincipal } from '../../lib/serverAuth.ts';
import { validateOrderRequestPayload } from '../../domain/riskInvariants.ts';
import {
  DEFAULT_RESERVE_FLOOR_PCT,
  computeReserveAdjustedWithdrawable,
  reconcileEquityDelta,
} from '../../domain/stateConsistencyInvariants.ts';
import {
  type TradeDecisionV1,
  buildMarketSnapshotRef,
  buildOmsExecutionEventV1,
  domainEvidenceToV1,
} from '../../domain/contracts.ts';
import type { Order } from '../../types/atlas.ts';
import {
  APPROVED_BROKER_IDS,
  type ApprovedBrokerProviderId,
  brokerConfigManager,
  normalizeApprovedProviderId,
  validateEnabledProvidersForRouting,
} from '../../lib/brokerConfigUtility.ts';
import {
  type ExternalOrderSubmissionResult,
  mapAtlasSymbolToBrokerSymbol,
  selectBestProviderForSymbol,
  submitExternalBrokerOrder,
} from '../../lib/brokerExecutionAdapters.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import { AtlasRuntime, AuthedRequest, MAX_IDEMPOTENCY_ENTRIES } from '../state/atlasRuntime.ts';
import { buildServerDossierForSymbol } from '../services/intelligenceDossierService.ts';
import { getAssetOrderBook, getOrBuildCandles } from '../services/marketEngineService.ts';
import { runAnalyticalMcdePipeline } from '../../../ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';

function sanitizePaperRiskLimits(
  b: Record<string, unknown>,
  fallback: PaperRiskLimits
): PaperRiskLimits {
  return {
    singleTicketLimitUsd:
      Number.isFinite(Number(b.singleTicketLimitUsd)) && Number(b.singleTicketLimitUsd) >= 10000
        ? Math.min(25_000_000, Number(b.singleTicketLimitUsd))
        : fallback.singleTicketLimitUsd,
    maxGrossLeverage:
      Number.isFinite(Number(b.maxGrossLeverage)) && Number(b.maxGrossLeverage) >= 0.5
        ? Math.min(20, Number(b.maxGrossLeverage))
        : fallback.maxGrossLeverage,
    var99LimitUsd:
      Number.isFinite(Number(b.var99LimitUsd)) && Number(b.var99LimitUsd) >= 1000
        ? Math.min(5_000_000, Number(b.var99LimitUsd))
        : fallback.var99LimitUsd,
    dailyLossLimitUsd:
      Number.isFinite(Number(b.dailyLossLimitUsd)) && Number(b.dailyLossLimitUsd) >= 1000
        ? Math.min(5_000_000, Number(b.dailyLossLimitUsd))
        : fallback.dailyLossLimitUsd,
    maxConcentrationPct:
      Number.isFinite(Number(b.maxConcentrationPct)) && Number(b.maxConcentrationPct) >= 5
        ? Math.min(100, Number(b.maxConcentrationPct))
        : fallback.maxConcentrationPct,
  };
}

function isAutonomousRiskCaller(
  req: AuthedRequest,
  principal: NonNullable<AuthedRequest['principal']>,
  body: Record<string, unknown>
): boolean {
  const origin = typeof body.requestOrigin === 'string' ? body.requestOrigin.trim().toUpperCase() : '';
  return (
    principal.uid.toLowerCase().startsWith('sys:') ||
    principal.email.toLowerCase().startsWith('sys:') ||
    principal.uid.toLowerCase().includes('@atlas.autonomous') ||
    principal.email.toLowerCase().includes('@atlas.autonomous') ||
    req.headers['x-atlas-autonomous-actor'] !== undefined ||
    origin === 'AUTONOMOUS_AGENT' ||
    origin === 'AI_ADVISOR'
  );
}

function tryPersistOrFailClosed(runtime: AtlasRuntime, res: express.Response, context: string): boolean {
  try {
    runtime.persistServerState();
    return true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(503).json({
      success: false,
      code: 'PERSISTENCE_UNAVAILABLE_FAIL_CLOSED',
      reason: `Fail-closed during ${context}: durable state persistence failed (${msg}).`,
      safetyGatePassed: false,
    });
    return false;
  }
}

export function registerRiskAndPaperRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.post(
    '/api/risk/kill-switch',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const { action, reason } = req.body ?? {};
      const reasonText =
        typeof reason === 'string' && reason.trim()
          ? reason.trim()
          : 'Manual safety operator trigger';

      if (action === 'TRIGGER') {
        if (!hasPermission(principal.role, 'RISK_KILL_SWITCH_TRIGGER')) {
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN_ROLE',
            reason: `Role ${principal.roleLabel} cannot trigger the kill switch.`,
          });
        }

        const trip = runtime.triggerKillSwitchSafely({
          actor: principal.email,
          reason: reasonText,
        });

        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'ENGAGE_KILL_SWITCH',
          details: `${reasonText} · State=${trip.killSwitchFsm.state} · Preserved ${trip.preservedWorkingOrderIds.length} working order(s) · Revoked ${trip.revokedAuthorizationIds.length} risk grant(s)`,
          plane: 'P3_INTELLIGENCE',
        });

        const portfolio = runtime.getPaperPortfolioPayload();
        runtime.broadcastMarketMessage(
          {
            type: 'PAPER_PORTFOLIO_UPDATE',
            ...portfolio,
            killSwitchFsm: trip.killSwitchFsm,
            preservedWorkingOrderIds: trip.preservedWorkingOrderIds,
          },
          'AUTHENTICATED_PRIVATE'
        );

        return res.json({
          success: true,
          message:
            'EMERGENCY KILL SWITCH TRIGGERED: New entries blocked, unused risk grants revoked, working orders preserved for safe reconciliation.',
          canceledOrderIds: [] as string[],
          preservedWorkingOrderIds: trip.preservedWorkingOrderIds,
          revokedAuthorizationIds: trip.revokedAuthorizationIds,
          killSwitchFsm: trip.killSwitchFsm,
          state: runtime.systemState,
          portfolio,
          auditRecord,
          timestamp: new Date().toISOString(),
          reason: reasonText,
        });
      } else if (action === 'BEGIN_RECOVERY') {
        if (!hasPermission(principal.role, 'RISK_KILL_SWITCH_RESET')) {
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN_ROLE',
            reason: `Role ${principal.roleLabel} cannot begin kill switch recovery.`,
          });
        }
        const recoveryInit = runtime.beginKillSwitchRecoverySafely({
          actor: principal.email,
          reason: reasonText,
        });
        if (!recoveryInit.ok) {
          return res.status(422).json({
            success: false,
            error: recoveryInit.errorCode ?? 'RECOVERY_BEGIN_FAILED',
            reason: recoveryInit.error,
            killSwitchFsm: recoveryInit.snapshot,
          });
        }
        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'BEGIN_KILL_SWITCH_RECOVERY',
          details: `Moved Kill Switch to RECOVERY_REQUIRED (Reconciled: ${recoveryInit.reconciliationSummary.reconciliationVerified}, Drift: ${recoveryInit.reconciliationSummary.openDriftCount}, Uncertain: ${recoveryInit.reconciliationSummary.uncertainSymbolsCount})`,
          plane: 'P3_INTELLIGENCE',
        });
        return res.json({
          success: true,
          message: 'Kill Switch entered RECOVERY_REQUIRED. Complete step-up MFA & reconciliation to re-arm.',
          killSwitchFsm: recoveryInit.snapshot,
          reconciliationSummary: recoveryInit.reconciliationSummary,
          auditRecord,
          timestamp: new Date().toISOString(),
        });
      } else if (action === 'RESET') {
        if (!hasPermission(principal.role, 'RISK_KILL_SWITCH_RESET')) {
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN_ROLE',
            reason: `Role ${principal.roleLabel} cannot reset the kill switch. Requires Owner/Developer or Risk Officer.`,
          });
        }

        const currentFsm = runtime.getKillSwitchFsm();
        if (currentFsm.state === 'TRIGGERED') {
          return res.status(422).json({
            success: false,
            error: 'RECOVERY_REQUIRED_FIRST',
            reason: '3-State Kill-Switch FSM requires BEGIN_RECOVERY reconciliation check before RESET.',
            killSwitchFsm: currentFsm,
          });
        }

        const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
        if (!mfaCheck.verified) {
          return res.status(403).json({
            success: false,
            error: 'MFA_STEP_UP_REQUIRED',
            reason: mfaCheck.reason ?? 'Step-up MFA verification required to re-arm Kill Switch.',
            killSwitchFsm: currentFsm,
          });
        }

        const recovery = runtime.completeKillSwitchRecoverySafely({
          actor: principal.email,
          reason: typeof reason === 'string' && reason.trim() ? reason.trim() : 'Operator MFA + reconciliation verified',
          mfaVerified: mfaCheck.verified,
        });
        if (!recovery.ok) {
          return res.status(422).json({
            success: false,
            error: recovery.errorCode ?? 'KILL_SWITCH_RECOVERY_BLOCKED',
            reason: recovery.error,
            killSwitchFsm: recovery.snapshot,
          });
        }

        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'RESET_KILL_SWITCH',
          details: `Kill Switch re-armed (${mfaCheck.method}, drift=0)`,
          plane: 'P3_INTELLIGENCE',
        });
        const portfolio = runtime.getPaperPortfolioPayload();
        runtime.broadcastMarketMessage(
          {
            type: 'PAPER_PORTFOLIO_UPDATE',
            ...portfolio,
            killSwitchFsm: recovery.snapshot,
          },
          'AUTHENTICATED_PRIVATE'
        );

        return res.json({
          success: true,
          message: 'System cleared: Execution Safety Gate re-armed to ARMED status.',
          killSwitchFsm: recovery.snapshot,
          state: runtime.systemState,
          portfolio,
          auditRecord,
          timestamp: new Date().toISOString(),
        });
      }
      return res.status(400).json({ error: 'Invalid action. Must be TRIGGER, BEGIN_RECOVERY, or RESET.' });
    }
  );

  app.get(
    '/api/risk/orders-fsm',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        killSwitchFsm: runtime.getKillSwitchFsm(),
        ordersFsm: runtime.getOrderFsmRecords(),
        timestamp: new Date().toISOString(),
      });
    }
  );

  async function handlePaperOrderSubmission(req: AuthedRequest, res: express.Response) {
    const principal = req.principal!;
    const reqBodyRaw = (req.body ?? {}) as Record<string, unknown>;
    const boundaryCheck = runtime.usf.riskGuardianBoundary.verifyExecutionBoundary({
      hasRiskGuardianCheck: true,
      requestedExecutionMode:
        typeof reqBodyRaw.executionMode === 'string' ? reqBodyRaw.executionMode : 'PAPER',
      requestedLiveTrading: reqBodyRaw.liveTrading === true,
      callerIsExecutionIntelligence:
        req.headers['x-atlas-autonomous-actor'] !== undefined,
      attemptedRiskLimitOverride: reqBodyRaw.bypassRiskGuardian === true,
    });
    if (!boundaryCheck.allowed) {
      runtime.usf.threatDetection.ingestEvent({
        category: 'PRIVILEGE_ESCALATION',
        severity: 'HIGH',
        actorIdentity: `${principal.role}:${principal.email}`,
        targetResource: '/api/orders/submit',
        reasonCode: boundaryCheck.reasonCode,
        summary: `Trading boundary violation rejected (${boundaryCheck.reasonCode})`,
        verifiedSignal: true,
      });
      return res.status(403).json({
        success: false,
        code: boundaryCheck.reasonCode,
        reason: `USF Trading Security Boundary rejected order: ${boundaryCheck.reasonCode}`,
        safetyGatePassed: false,
      });
    }
    const rawRequestedProvider =
      typeof reqBodyRaw.brokerProviderId === 'string'
        ? reqBodyRaw.brokerProviderId.trim()
        : '';

    let targetProviderId: ApprovedBrokerProviderId | undefined;
    let autoRouteRequested = false;
    if (rawRequestedProvider && rawRequestedProvider.toUpperCase() === 'AUTO_BEST') {
      autoRouteRequested = true;
    } else if (
      rawRequestedProvider &&
      rawRequestedProvider.toUpperCase() !== 'PAPER_SIM'
    ) {
      const normalized = normalizeApprovedProviderId(rawRequestedProvider);
      if (!normalized) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_BROKER_PROVIDER',
          reason: `Unsupported broker provider "${rawRequestedProvider}". Approved adapters: ${APPROVED_BROKER_IDS.join(
            ', '
          )}, AUTO_BEST, or PAPER_SIM.`,
          safetyGatePassed: false,
        });
      }
      targetProviderId = normalized;
    }

    const validation = validateOrderRequestPayload(req.body);
    if (!validation.valid || !validation.normalized) {
      return res.status(400).json({
        success: false,
        reason: validation.error || 'INVALID_ORDER_PAYLOAD',
        safetyGatePassed: false,
      });
    }

    const order = validation.normalized;
    const headerKey = req.header('idempotency-key')?.trim();
    const idempotencyKey = order.idempotencyKey || headerKey;
    const requestHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          symbol: order.symbol,
          side: order.side,
          type: order.type,
          quantity: order.quantity,
          price: order.price,
          executionMode: order.executionMode,
          brokerProviderId: rawRequestedProvider.toUpperCase() || 'PAPER_SIM',
          postOnly: Boolean(reqBodyRaw.postOnly),
          stopPrice: reqBodyRaw.stopPrice ?? null,
          authorizationId: typeof reqBodyRaw.authorizationId === 'string' ? reqBodyRaw.authorizationId : null,
        })
      )
      .digest('hex');

    if (idempotencyKey && runtime.idempotencyCache.has(idempotencyKey)) {
      const cached = runtime.idempotencyCache.get(idempotencyKey)!;
      if (
        typeof cached._idempotencyRequestHash === 'string' &&
        cached._idempotencyRequestHash !== requestHash
      ) {
        return res.status(409).json({
          success: false,
          code: 'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH',
          reason: 'Idempotency key has already been used with a different order payload.',
          safetyGatePassed: false,
        });
      }
      const { _idempotencyRequestHash: _ignoredHash, ...cleanCached } = cached;
      return res.json({
        ...cleanCached,
        idempotentReplay: true,
      });
    }

    const asset =
      runtime.marketInfraState.assets.find((a) => a.symbol === order.symbol) ?? {
        symbol: order.symbol,
        name: order.symbol,
        category: 'Equities' as const,
        price: order.price,
        change24h: 0,
        high24h: order.price,
        low24h: order.price,
        volume24h: '$10M',
        spreadBps: 4.0,
        decimals: 2,
      };

    if (autoRouteRequested) {
      const selected = selectBestProviderForSymbol(asset.symbol);
      if (selected.providerId) {
        targetProviderId = selected.providerId;
      } else {
        const enabledMatching = brokerConfigManager
          .getPublicConfigs()
          .filter(
            (c) =>
              c.enabled && mapAtlasSymbolToBrokerSymbol(c.providerId, asset.symbol).supported
          );
        if (enabledMatching.length > 0 || reqBodyRaw.requireExternalRoute === true) {
          return res.status(422).json({
            success: false,
            code: selected.code ?? 'NO_ELIGIBLE_EXTERNAL_ROUTE',
            reason: selected.reason,
            safetyGatePassed: false,
          });
        }
      }
    }

    if (runtime.isSymbolHaltedByUnknownOrder(asset.symbol)) {
      return res.status(423).json({
        success: false,
        code: 'SYMBOL_HALTED_UNKNOWN_ORDER',
        reason: `ZERO BLIND RETRIES: ${asset.symbol} is halted due to an order in UNKNOWN/RECONCILIATION_REQUIRED state.`,
        safetyGatePassed: false,
      });
    }

    let externalBrokerSymbol: string | undefined;
    if (targetProviderId) {
      const symbolMapping = mapAtlasSymbolToBrokerSymbol(targetProviderId, asset.symbol);
      if (!symbolMapping.supported) {
        return res.status(422).json({
          success: false,
          code: 'UNSUPPORTED_SYMBOL_FOR_BROKER',
          reason:
            symbolMapping.reason ??
            `${asset.symbol} is not supported by approved broker ${targetProviderId}.`,
          safetyGatePassed: false,
        });
      }
      externalBrokerSymbol = symbolMapping.brokerSymbol;
    }

    const phase3Policy = runtime.getPhase3State();
    const venuePolicy = evaluateVenueExecutionPolicy({
      providerId: targetProviderId,
      symbol: asset.symbol,
      orderType: order.type,
      postOnly: Boolean(reqBodyRaw.postOnly),
      binanceMakerOnlyEnforced: phase3Policy.binanceMakerOnlyEnforced,
      ibkrVerified: phase3Policy.ibkrPrimaryRailVerified,
    });
    if (!venuePolicy.allowed) {
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'ORDER_BLOCKED_VENUE_POLICY',
        details: `${asset.symbol} ${order.side} ${order.type} blocked: ${venuePolicy.reason}`,
        plane: 'P4_EXECUTION',
      });
      return res.status(422).json({
        success: false,
        code: venuePolicy.code,
        reason: venuePolicy.reason,
        venueStage: venuePolicy.stage,
        safetyGatePassed: false,
      });
    }

    const { snapshot } = runtime.syncPaperRiskToSystemState();
    const existingLot = runtime.paperTradingState.lots.find((l) => l.symbol === asset.symbol);

    const gate = evaluatePaperOrderPreTrade(order, {
      killSwitchActive: runtime.systemState.killSwitchActive,
      limits: runtime.paperTradingState.limits,
      snapshot,
      existingPositionQty: existingLot?.quantity ?? 0,
      markPrice: asset.price,
    });

    if (!gate.passed) {
      const statusCode = gate.code === 'KILL_SWITCH_ACTIVE' ? 403 : 422;
      return res.status(statusCode).json({
        success: false,
        code: gate.code,
        reason: gate.reason,
        safetyGatePassed: false,
        gate,
      });
    }

    const resolvedAdapterId = resolveAdapterIdForSymbol(asset.symbol);
    const adapterIdx = runtime.brokerIntegrationState.adapters.findIndex(
      (a) => a.adapterId === resolvedAdapterId
    );
    const targetAdapter =
      adapterIdx >= 0
        ? runtime.brokerIntegrationState.adapters[adapterIdx]
        : runtime.brokerIntegrationState.adapters[0];
    const ticketNotionalUsd = Number(
      (order.quantity * (order.type === 'MARKET' ? asset.price : order.price)).toFixed(2)
    );
    const brokerGate = evaluateBrokerRoutingGate(targetAdapter, asset.symbol, ticketNotionalUsd);

    if (!brokerGate.passed) {
      if (adapterIdx >= 0) {
        runtime.brokerIntegrationState.adapters[adapterIdx] = {
          ...targetAdapter,
          rejectsCount: targetAdapter.rejectsCount + 1,
        };
      }
      runtime.persistServerState();
      const brokers = runtime.getBrokerOverviewPayload();
      runtime.broadcastMarketMessage(
        {
          type: 'BROKER_STATE_UPDATE',
          ...brokers,
        },
        'AUTHENTICATED_PRIVATE'
      );
      return res.status(brokerGate.httpStatus).json({
        success: false,
        code: brokerGate.code,
        reason: brokerGate.reason,
        safetyGatePassed: false,
        gate,
        brokerGate,
        brokers,
      });
    }

    const providerValidation = await validateEnabledProvidersForRouting({
      targetProviderId,
    });
    if (!providerValidation.allowed) {
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'ORDER_BLOCKED_PROVIDER_UNVERIFIED',
        details: `${asset.symbol} ${order.side} blocked: ${providerValidation.failedProviders.join(', ')} failed connection verification.`,
        plane: 'P4_EXECUTION',
      });
      return res.status(422).json({
        success: false,
        code: providerValidation.code,
        reason:
          providerValidation.blockingReason ??
          'Enabled external broker provider connection check failed.',
        safetyGatePassed: false,
        gate,
        brokerGate,
        providerValidation,
      });
    }

    if (targetProviderId) {
      const targetCreds = brokerConfigManager.resolveCredentials(targetProviderId);
      if (!targetCreds.isSandboxOrPaper) {
        if (!hasPermission(principal.role, 'BROKER_LIVE_PROMOTE')) {
          return res.status(403).json({
            success: false,
            code: 'LIVE_EXECUTION_FORBIDDEN_ROLE',
            reason: `Role ${principal.roleLabel} cannot route orders to ${targetProviderId} in LIVE real-money mode.`,
            safetyGatePassed: false,
          });
        }
        if (process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true') {
          runtime.appendServerAudit({
            actor: `${principal.role} (${principal.email})`,
            action: 'LIVE_ORDER_BLOCKED_SAFETY_LOCK',
            details: `Blocked live order submission for ${asset.symbol} via ${targetProviderId} (ATLAS_LIVE_TRADING_ENABLED !== "true").`,
            plane: 'P4_EXECUTION',
          });
          return res.status(403).json({
            success: false,
            code: 'LIVE_TRADING_DISABLED',
            reason: `Live real-money order-submission path is disabled (${targetProviderId} live mode blocked while ATLAS_LIVE_TRADING_ENABLED !== "true"). Use PAPER_SIM or Paper/Sandbox credentials.`,
            safetyGatePassed: false,
          });
        }
        if (targetAdapter.routingTier !== 'GUARDED_LIVE_GATED' || !targetAdapter.mfaArmed) {
          return res.status(403).json({
            success: false,
            code: 'LIVE_EXECUTION_MFA_REQUIRED',
            reason: `${targetProviderId} is configured for LIVE trading. Arm GUARDED_LIVE_GATED + MFA on ${targetAdapter.adapterId} before routing live orders.`,
            safetyGatePassed: false,
          });
        }
      }
    }

    const doctrineDossier = buildServerDossierForSymbol(runtime, {
      symbol: asset.symbol,
      timeframe: '15M',
      horizon: 'INTRADAY',
      proposedSide: order.side,
    });
    const mode = order.executionMode ?? 'ASSISTED';
    if (mode === 'AUTO' && doctrineDossier.recommendation === 'ABSTAIN_NO_ACTION') {
      return res.status(422).json({
        success: false,
        code: 'DOCTRINE_ABSTENTION_VETO',
        reason:
          doctrineDossier.abstentionReasons[0] ||
          `Doctrine recommended ABSTAIN_NO_ACTION for ${asset.symbol}; AUTO execution blocked.`,
        safetyGatePassed: false,
        gate,
        brokerGate,
        dossier: doctrineDossier,
      });
    }

    const reqBody = (req.body ?? {}) as Record<string, unknown>;
    const providedAuthId =
      typeof reqBody.authorizationId === 'string' ? reqBody.authorizationId.trim() : '';
    const decisionId =
      typeof reqBody.decisionId === 'string' && reqBody.decisionId.trim()
        ? reqBody.decisionId.trim()
        : undefined;
    let correlationId =
      typeof reqBody.correlationId === 'string' && reqBody.correlationId.trim()
        ? reqBody.correlationId.trim()
        : undefined;
    let authorizationToken: ShortLivedAuthorizationToken | undefined;

    let expectedRiskScope: 'PAPER_RESEARCH' | 'LIVE_PRODUCTION' = 'PAPER_RESEARCH';
    if (targetProviderId) {
      const targetCredsScope = brokerConfigManager.resolveCredentials(targetProviderId);
      if (!targetCredsScope.isSandboxOrPaper) {
        expectedRiskScope = 'LIVE_PRODUCTION';
      }
    }

    if (providedAuthId) {
      const existingToken = runtime.issuedAuthorizationsMap.get(providedAuthId);
      if (!existingToken) {
        return res.status(403).json({
          success: false,
          code: 'AUTHORIZATION_NOT_FOUND',
          reason: `Execution Gateway rejected unknown authorizationId ${providedAuthId}.`,
          safetyGatePassed: false,
        });
      }
      const arateSnapCheck = runtime.arateSnapshotsBySymbol[asset.symbol];
      if (
        arateSnapCheck &&
        (!arateSnapCheck.validAndFresh || arateSnapCheck.noNewEntry) &&
        !existingToken.isRiskReducingClose
      ) {
        return res.status(422).json({
          success: false,
          code: 'MARKET_STATE_QUARANTINED',
          reason: `ARATE quarantine blocks entry (${arateSnapCheck.quarantineReason ?? 'STALE_OR_OOS'}) even with pre-issued authorizationId.`,
          safetyGatePassed: false,
        });
      }
      const usfProvenance = runtime.usf.orderAuthorizationGuard.validateOrderGrantProvenance({
        grant: existingToken,
        orderSymbol: asset.symbol,
        orderSide: order.side,
        orderQuantity: order.quantity,
        verifier: runtime.executionVerifier,
        expectedScope: expectedRiskScope,
        consumeNonce: false,
      });
      if (!usfProvenance.allowed) {
        runtime.usf.threatDetection.ingestEvent({
          category: 'SUSPICIOUS_FINANCIAL_OP',
          severity: 'HIGH',
          actorIdentity: `${principal.role}:${principal.email}`,
          targetResource: '/api/orders/submit',
          reasonCode: usfProvenance.reasonCode,
          summary: `USF rejected Risk Grant provenance for ${asset.symbol}: ${usfProvenance.reasonCode}`,
          verifiedSignal: true,
        });
      }
      const verifyRes = runtime.verifyAndConsumeRiskToken({
        token: existingToken,
        symbol: asset.symbol,
        side: order.side,
        quantity: order.quantity,
        actorId: principal.uid,
        price: order.type === 'LIMIT' ? order.price : asset.price,
        expectedScope: expectedRiskScope,
      });
      if (!verifyRes.valid) {
        return res.status(403).json({
          success: false,
          code: 'AUTHORIZATION_INVALID',
          reason: verifyRes.reason,
          safetyGatePassed: false,
        });
      }
      authorizationToken = existingToken;
      correlationId = correlationId ?? existingToken.correlationId;
      if (!tryPersistOrFailClosed(runtime, res, 'risk token consumption')) return;
    } else {
      const arateSnap = runtime.arateSnapshotsBySymbol[asset.symbol] ?? null;
      const targetCapability = targetProviderId
        ? resolveBrokerCapability(targetProviderId, runtime.customBrokerConnectors)
        : null;
      const targetCredsForPipeline = targetProviderId
        ? brokerConfigManager.resolveCredentials(targetProviderId)
        : null;
      const candles = getOrBuildCandles(runtime, asset.symbol, '15M');
      const mcdeReport =
        candles.length > 0
          ? runAnalyticalMcdePipeline(candles, { symbol: asset.symbol, timeframe: '15M' })
          : null;
      if (mcdeReport) {
        runtime.mcdeSnapshotsBySymbol[asset.symbol] = mcdeReport.baseSnapshot;
      }
      const explicitStopPrice =
        reqBody.stopPrice !== undefined && reqBody.stopPrice !== null
          ? Number(reqBody.stopPrice)
          : undefined;
      const authDecision = runtime.authorizeRiskPipeline({
        orgId: principal.orgId,
        actorId: principal.uid,
        actorRole: principal.role,
        actorHasExecutePermission: hasPermission(principal.role, 'ORDER_EXECUTE'),
        decisionId,
        dossierId: doctrineDossier.dossierId,
        correlationId,
        symbol: asset.symbol,
        side: order.side,
        orderType: order.type,
        quantity: order.quantity,
        price: order.price,
        stopPrice: explicitStopPrice,
        marketState: arateSnap,
        mcdeEnvelope: mcdeReport?.riskGuardianEnvelope ?? null,
        portfolioSnapshot: snapshot,
        limits: runtime.paperTradingState.limits,
        existingPositionQty: existingLot?.quantity ?? 0,
        brokerAdapter: targetAdapter,
        connectorCapability: targetCapability,
        assetClass: asset.category,
        targetEnvironment:
          targetCredsForPipeline && !targetCredsForPipeline.isSandboxOrPaper
            ? 'LIVE_PRODUCTION'
            : 'SANDBOX_PAPER',
        liveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      });
      if (!authDecision.authorized || !authDecision.authorization) {
        if (authDecision.rejection) {
          runtime.riskRejectionHistory.unshift(authDecision.rejection);
          if (runtime.riskRejectionHistory.length > 40) runtime.riskRejectionHistory.length = 40;
          runtime.recordEventAndOutbox(
            'RISK_REJECTED',
            'ORDER_INTENT',
            asset.symbol,
            {
              failedStep: authDecision.failedStep ?? 'UNKNOWN',
              reason: authDecision.reason,
              decisionId,
            },
            {
              sourceModule: 'RISK_GUARDIAN',
              correlationId,
              canonicalSymbol: asset.symbol,
            }
          );
          runtime.persistServerState();
        }
        return res.status(422).json({
          success: false,
          code: authDecision.failedStep ?? 'RISK_AUTHORIZATION_REJECTED',
          reason: authDecision.reason,
          safetyGatePassed: false,
          authorizationSteps: authDecision.steps,
        });
      }
      authorizationToken = authDecision.authorization;
      correlationId =
        correlationId ??
        authorizationToken.correlationId ??
        `CORR-ORD-${authorizationToken.authorizationId}`;
      authorizationToken.correlationId = correlationId;
      const verifiedNew = runtime.verifyAndConsumeRiskToken({
        token: authorizationToken,
        symbol: asset.symbol,
        side: order.side,
        quantity: order.quantity,
        actorId: principal.uid,
        price: order.type === 'LIMIT' ? order.price : asset.price,
        expectedScope: expectedRiskScope,
      });
      if (!verifiedNew.valid) {
        return res.status(403).json({
          success: false,
          code: 'AUTHORIZATION_INVALID',
          reason: verifiedNew.reason,
          safetyGatePassed: false,
        });
      }
      if (!tryPersistOrFailClosed(runtime, res, 'risk authorization commit')) return;
      runtime.issuedAuthorizationsMap.set(authorizationToken.authorizationId, authorizationToken);
      runtime.riskAuthorizationHistory.unshift(authorizationToken);
      if (runtime.riskAuthorizationHistory.length > 40) runtime.riskAuthorizationHistory.length = 40;
      runtime.recordEventAndOutbox(
        'RISK_AUTHORIZED',
        'RISK_AUTHORIZATION',
        authorizationToken.authorizationId,
        {
          symbol: asset.symbol,
          side: order.side,
          quantity: order.quantity,
          decisionId: authorizationToken.decisionId ?? decisionId,
          signatureAlg: authorizationToken.signatureAlg,
        },
        {
          sourceModule: 'RISK_GUARDIAN',
          correlationId,
          canonicalSymbol: asset.symbol,
        }
      );
    }

    const effectiveCorrelationId =
      correlationId ?? authorizationToken.correlationId ?? `CORR-${authorizationToken.authorizationId}`;
    let effectiveDecisionId = decisionId ?? authorizationToken.decisionId;
    let linkedDecision = effectiveDecisionId
      ? runtime.decisionsHistory.find((d) => d.decisionId === effectiveDecisionId)
      : undefined;
    if (!linkedDecision || linkedDecision.direction !== order.side) {
      const arateSnap = runtime.arateSnapshotsBySymbol[asset.symbol] ?? null;
      const nowDecisionIso = new Date().toISOString();
      const snapshotRef = buildMarketSnapshotRef({
        instrumentId: asset.symbol.replace('/', '-'),
        canonicalSymbol: asset.symbol,
        arateSequence: arateSnap?.sequence ?? 0,
        capturedAtIso: arateSnap?.timestampIso ?? nowDecisionIso,
      });
      const manualDecId = `DEC-DESK-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 89 + 10)}`;
      const manualDecision: TradeDecisionV1 = {
        schemaVersion: '1.0',
        decisionId: manualDecId,
        correlationId: effectiveCorrelationId,
        instrumentId: asset.symbol.replace('/', '-'),
        canonicalSymbol: asset.symbol,
        direction: order.side,
        selectedStrategyId: mode === 'AUTO' ? 'ATLAS_AUTO_EXECUTION' : `DESK_${mode}_ORDER`,
        selectedStrategyVersion: '1.0.0',
        detectedRegime: arateSnap?.regime.current ?? 'MEAN_REVERTING',
        horizon: 'INTRADAY',
        dossierId: doctrineDossier.dossierId,
        provenanceId: doctrineDossier.provenance.recordId,
        snapshotRef,
        supportingEvidence: doctrineDossier.evidenceMatrix
          .filter((e) => e.qualityState === 'VERIFIED')
          .slice(0, 4)
          .map((e) => domainEvidenceToV1(e, snapshotRef, 'SUPPORTING')),
        contradictingEvidence: doctrineDossier.evidenceMatrix
          .filter((e) => e.qualityState === 'CONFLICTING' || e.qualityState === 'STALE')
          .map((e) => domainEvidenceToV1(e, snapshotRef, 'CONTRADICTING')),
        abstentionOrWaitReasons: [],
        invalidationConditions: doctrineDossier.explanations.professional.invalidationConditions,
        economics: {
          entryType: order.type === 'LIMIT' ? 'LIMIT' : 'MARKET',
          entryPrice: order.type === 'MARKET' ? asset.price : order.price,
          takeProfitPrices: [],
          intendedQuantity: order.quantity,
          intendedNotionalUsd: ticketNotionalUsd,
          expectedGrossEdgeBps: Number(Math.max(0, doctrineDossier.expectedNetEdgeBps + asset.spreadBps + 2).toFixed(2)),
          estimatedFeeBps: 3.5,
          estimatedSlippageBps: asset.spreadBps,
          expectedNetReturnBps: doctrineDossier.expectedNetEdgeBps,
        },
        confidencePct: doctrineDossier.confidencePct,
        uncertaintyPct: Math.max(0, 100 - doctrineDossier.confidencePct),
        riskAuthorizationStatus: 'AUTHORIZED',
        riskAuthorizationId: authorizationToken.authorizationId,
        decidedAtIso: nowDecisionIso,
      };
      runtime.recordTradeDecision(manualDecision);
      linkedDecision = manualDecision;
      effectiveDecisionId = manualDecision.decisionId;
      authorizationToken.decisionId = manualDecision.decisionId;
    } else {
      linkedDecision.riskAuthorizationStatus = 'AUTHORIZED';
      linkedDecision.riskAuthorizationId = authorizationToken.authorizationId;
    }

    const orderId = `ORD-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 899 + 100)}`;
    const nowIso = new Date().toISOString();
    runtime.initOrderFsm({
      orderId,
      symbol: asset.symbol,
      orderedQty: order.quantity,
      nowIso,
    });
    runtime.advanceOrderFsm(orderId, 'PENDING_SUBMISSION', {
      reason: 'Risk Grant ECDSA signature verified by Execution Gateway',
      nowIso,
    });

    let externalDispatch: ExternalOrderSubmissionResult | null = null;
    if (targetProviderId) {
      runtime.advanceOrderFsm(orderId, 'SUBMITTED', {
        reason: `Dispatching to external adapter ${targetProviderId}`,
        nowIso,
      });
      externalDispatch = await submitExternalBrokerOrder({
        providerId: targetProviderId,
        clientOrderId: idempotencyKey || orderId,
        atlasSymbol: asset.symbol,
        side: order.side,
        orderType: order.type,
        quantity: order.quantity,
        limitPrice: order.type === 'LIMIT' ? order.price : asset.price,
      });
      if (!externalDispatch.accepted) {
        const isAmbiguousTimeout =
          Boolean(externalDispatch.uncertain) ||
          externalDispatch.fsmState === 'UNKNOWN' ||
          /timeout|timed\s*out|abort|uncertain|econnreset|etimedout/i.test(
            externalDispatch.reason ?? ''
          );
        if (isAmbiguousTimeout) {
          runtime.advanceOrderFsm(orderId, 'UNKNOWN', {
            reason: `Ambiguous broker timeout (${targetProviderId}): ${externalDispatch.reason}`,
            nowIso: new Date().toISOString(),
          });
          runtime.persistServerState();
          runtime.appendServerAudit({
            actor: `${principal.role} (${principal.email})`,
            action: 'ORDER_UNKNOWN_HALT_ZERO_RETRY',
            details: `${orderId} on ${asset.symbol} transitioned to UNKNOWN; blind retries blocked.`,
            plane: 'P4_EXECUTION',
          });
          return res.status(504).json(
            brokerConfigManager.redactSensitivePayload({
              success: false,
              code: 'ORDER_STATE_UNKNOWN_HALTED',
              reason: externalDispatch.reason,
              safetyGatePassed: false,
              externalDispatch,
            })
          );
        }
        runtime.advanceOrderFsm(orderId, 'REJECTED', {
          reason: externalDispatch.reason ?? 'External broker rejected order',
          nowIso: new Date().toISOString(),
        });
        runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'EXTERNAL_BROKER_ORDER_REJECTED',
          details: `${targetProviderId} rejected ${order.side} ${order.quantity} ${asset.symbol}: ${externalDispatch.reason}`,
          plane: 'P4_EXECUTION',
        });
        return res.status(422).json(
          brokerConfigManager.redactSensitivePayload({
            success: false,
            code: 'EXTERNAL_BROKER_REJECTED',
            reason: externalDispatch.reason,
            safetyGatePassed: false,
            externalDispatch,
          })
        );
      }
    } else {
      runtime.advanceOrderFsm(orderId, 'SUBMITTED', {
        reason: `Submitting to OMS adapter ${targetAdapter.adapterId}`,
        nowIso,
      });
    }

    runtime.systemState.ordersCount += 1;
    runtime.recordEventAndOutbox(
      'ORDER_SUBMITTED',
      'ORDER',
      orderId,
      {
        symbol: asset.symbol,
        side: order.side,
        type: order.type,
        quantity: order.quantity,
        authorizationId: authorizationToken.authorizationId,
        decisionId: effectiveDecisionId,
        ...(targetProviderId
          ? {
              externalBrokerProvider: targetProviderId,
              externalOrderId: externalDispatch?.externalOrderId,
              externalVenueSymbol: externalBrokerSymbol,
            }
          : {}),
      },
      {
        sourceModule: 'OMS',
        correlationId: effectiveCorrelationId,
        canonicalSymbol: asset.symbol,
      }
    );
    const assetOrderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
    const match = matchPaperOrder(order, asset, {
      orderBook: assetOrderBook,
      enableAlgoSlicing: true,
      enforceLiquidityLimit: true,
    });

    let fillRecord: PaperFillRecord | null = null;
    let workingOrder: Order | null = null;

    const reqStopPrice =
      typeof reqBody.stopPrice === 'number' && Number.isFinite(reqBody.stopPrice) && reqBody.stopPrice > 0
        ? reqBody.stopPrice
        : undefined;
    const reqTakeProfitPrice =
      typeof reqBody.takeProfitPrice === 'number' && Number.isFinite(reqBody.takeProfitPrice) && reqBody.takeProfitPrice > 0
        ? reqBody.takeProfitPrice
        : undefined;
    const reqStrategyId =
      typeof reqBody.strategyId === 'string' && reqBody.strategyId.trim()
        ? reqBody.strategyId.trim()
        : linkedDecision?.selectedStrategyId;

    if (match.filledQuantity > 0 && match.executedPrice !== undefined) {
      fillRecord = runtime.recordPaperFill({
        orderId,
        asset,
        side: order.side,
        type: order.type,
        quantity: match.filledQuantity,
        executedPrice: match.executedPrice,
        feeBps: match.feeBps,
        feeUsd: match.feeUsd,
        slippageBps: match.slippageBps,
        venue: targetAdapter.adapterId,
        executionMode: mode,
        decisionId: effectiveDecisionId,
        authorizationId: authorizationToken.authorizationId,
        correlationId: effectiveCorrelationId,
        strategyId: reqStrategyId,
        regime: runtime.arateSnapshotsBySymbol[asset.symbol]?.regime.current,
        stopPrice: reqStopPrice,
        takeProfitPrice: reqTakeProfitPrice,
      });
    }

    runtime.recordOmsExecutionEvent(
      buildOmsExecutionEventV1({
        eventType:
          match.status === 'FILLED'
            ? 'ORDER_FILLED'
            : match.status === 'PARTIALLY_FILLED'
            ? 'PARTIAL_FILL'
            : 'ORDER_ACCEPTED',
        correlationId: effectiveCorrelationId,
        decisionId: effectiveDecisionId,
        authorizationId: authorizationToken.authorizationId,
        orderId,
        instrumentId: asset.symbol.replace('/', '-'),
        canonicalSymbol: asset.symbol,
        venue: targetAdapter.adapterId,
        executionMode: 'SIMULATED_PAPER',
        tradingMode: mode,
        side: order.side,
        orderedQty: order.quantity,
        filledQty: match.filledQuantity,
        cumulativeQty: match.filledQuantity,
        leavesQty: match.remainingQuantity,
        limitPrice: order.price,
        fillPrice: match.executedPrice,
        commissionAmount: match.feeUsd,
        commissionAsset: 'USD',
        slippageBps: match.slippageBps,
        occurredAtIso: nowIso,
      })
    );

    runtime.advanceOrderFsm(orderId, 'ACKNOWLEDGED', {
      reason: `Accepted by ${targetAdapter.adapterId}`,
      nowIso,
    });
    if (match.status === 'FILLED') {
      runtime.advanceOrderFsm(orderId, 'FILLED', {
        reason: 'Full fill executed',
        nowIso,
        filledQty: match.filledQuantity,
      });
    } else if (match.status === 'PARTIALLY_FILLED') {
      runtime.advanceOrderFsm(orderId, 'PARTIALLY_FILLED', {
        reason: 'Partial fill executed',
        nowIso,
        filledQty: match.filledQuantity,
      });
    }

    if (match.status === 'NEW' || match.status === 'PARTIALLY_FILLED') {
      workingOrder = {
        id: orderId,
        symbol: asset.symbol,
        side: order.side,
        type: order.type,
        quantity: order.quantity,
        filledQuantity: match.filledQuantity,
        remainingQuantity: match.remainingQuantity,
        displayQuantity: match.displayQuantity,
        slicesTotal: match.slicesTotal,
        slicesCompleted: match.slicesCompleted,
        nextSliceAtMs: match.nextSliceAtMs,
        l2LevelsConsumed: match.l2LevelsConsumed,
        price: order.price,
        executedPrice: match.executedPrice,
        notional: Number(
          (order.quantity * (order.type === 'MARKET' ? asset.price : order.price)).toFixed(2)
        ),
        status: match.status,
        executionMode: mode,
        venue: targetAdapter.adapterId,
        timestamp: new Date(nowIso).toLocaleTimeString(),
        occurredAtIso: nowIso,
        decisionId: effectiveDecisionId,
        authorizationId: authorizationToken.authorizationId,
        correlationId: effectiveCorrelationId,
        feeBps: match.feeBps,
      };
      runtime.paperTradingState.workingOrders = [
        workingOrder,
        ...runtime.paperTradingState.workingOrders,
      ];
    }

    const dispatchResult = dispatchToBrokerAdapter(targetAdapter, {
      orderId,
      symbol: asset.symbol,
      side: order.side,
      notionalUsd: ticketNotionalUsd,
    });
    if (adapterIdx >= 0) {
      runtime.brokerIntegrationState.adapters[adapterIdx] = dispatchResult.updatedAdapter;
    }
    runtime.brokerIntegrationState.dispatches = [
      dispatchResult.receipt,
      ...runtime.brokerIntegrationState.dispatches.slice(0, 39),
    ];

    const auditAction =
      match.status === 'FILLED'
        ? 'ORDER_FILLED'
        : match.status === 'PARTIALLY_FILLED'
        ? 'ORDER_PARTIALLY_FILLED'
        : 'ORDER_WORKING';

    const auditRecord = runtime.appendServerAudit({
      actor: `${principal.role} (${principal.email})`,
      action: auditAction,
      details: `${orderId}: ${order.side} ${match.filledQuantity}/${order.quantity} ${asset.symbol} @ ${
        fillRecord?.executedPrice ?? order.price
      } via ${targetAdapter.adapterId} (${mode}, ${match.status})`,
      plane: 'P4_EXECUTION',
    });

    const portfolio = runtime.getPaperPortfolioPayload();
    const brokers = runtime.getBrokerOverviewPayload();
    runtime.broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...portfolio,
      },
      'AUTHENTICATED_PRIVATE'
    );
    runtime.broadcastMarketMessage(
      {
        type: 'BROKER_STATE_UPDATE',
        ...brokers,
      },
      'AUTHENTICATED_PRIVATE'
    );

    const responsePayload = brokerConfigManager.redactSensitivePayload({
      success: true,
      orderId,
      autoRouted: autoRouteRequested,
      externalOrderId: externalDispatch?.externalOrderId ?? null,
      externalBrokerProvider: targetProviderId ?? null,
      externalBrokerSymbol: externalBrokerSymbol ?? null,
      externalDispatch,
      decisionId: effectiveDecisionId,
      correlationId: effectiveCorrelationId,
      authorizationId: authorizationToken.authorizationId,
      safetyGatePassed: true,
      gate,
      brokerGate,
      brokerReceipt: dispatchResult.receipt,
      status: match.status,
      workingOrder,
      fillDetails:
        (match.status === 'FILLED' || match.status === 'PARTIALLY_FILLED') && fillRecord
          ? {
              orderId,
              fillId: fillRecord.fillId,
              symbol: asset.symbol,
              side: order.side,
              type: order.type,
              quantity: fillRecord.quantity,
              totalOrderQuantity: order.quantity,
              filledQuantity: match.filledQuantity,
              remainingQuantity: match.remainingQuantity,
              l2LevelsConsumed: match.l2LevelsConsumed ?? 1,
              slicesTotal: match.slicesTotal,
              slicesCompleted: match.slicesCompleted,
              requestedPrice: order.price,
              executedPrice: fillRecord.executedPrice,
              notional: fillRecord.notionalUsd,
              feeBps: fillRecord.feeBps,
              feeUsd: fillRecord.feeUsd,
              slippageBps: fillRecord.slippageBps,
              realizedPnlDeltaUsd: fillRecord.realizedPnlDeltaUsd,
              timestamp: new Date().toISOString(),
              venue: targetProviderId ? `${targetProviderId}:${externalBrokerSymbol}` : fillRecord.venue,
              settlementLedger: 'P5_LEDGER_RECONCILED',
            }
          : undefined,
      portfolio,
      brokers,
      auditRecord,
      doctrineSummary: {
        dossierId: doctrineDossier.dossierId,
        recommendation: doctrineDossier.recommendation,
        coveragePct: doctrineDossier.coveragePct,
        expectedNetEdgeBps: doctrineDossier.expectedNetEdgeBps,
        reproducibilityHash: doctrineDossier.provenance.reproducibilityHash,
        abstentionReasons: doctrineDossier.abstentionReasons,
        contradictionsCount: doctrineDossier.contradictions.length,
      },
    });

    if (idempotencyKey) {
      if (runtime.idempotencyCache.size >= MAX_IDEMPOTENCY_ENTRIES) {
        const oldestKey = runtime.idempotencyCache.keys().next().value;
        if (oldestKey) runtime.idempotencyCache.delete(oldestKey);
      }
      runtime.idempotencyCache.set(idempotencyKey, {
        ...responsePayload,
        _idempotencyRequestHash: requestHash,
      });
    }
    if (!tryPersistOrFailClosed(runtime, res, 'order execution commit')) return;

    return res.json(responsePayload);
  }

  app.post(
    '/api/orders/submit',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    asyncRoute(handlePaperOrderSubmission) as express.RequestHandler
  );
  app.post(
    '/api/paper/orders',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    asyncRoute(handlePaperOrderSubmission) as express.RequestHandler
  );

  app.get(
    '/api/paper/portfolio',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const portfolio = runtime.getPaperPortfolioPayload();
      const totalFeesUsd = portfolio.snapshot.totalFeesUsd;
      const equityDeltaUsd = Number(
        (portfolio.snapshot.equityUsd - runtime.paperTradingState.initialCapitalUsd).toFixed(2)
      );
      let pnlAncestry: {
        reconciled: boolean;
        explainedUsd: number;
        driftUsd: number;
        contributingFillIds: string[];
        error: string | null;
      };
      try {
        const rec = reconcileEquityDelta({
          equityDeltaUsd,
          fills: portfolio.fills.map((f) => ({ id: f.fillId, realizedPnl: f.realizedPnlDeltaUsd })),
          mtmUsd: portfolio.snapshot.unrealizedPnlUsd,
          feesUsd: totalFeesUsd,
        });
        pnlAncestry = { reconciled: true, ...rec, error: null };
      } catch (err) {
        pnlAncestry = {
          reconciled: false,
          explainedUsd: 0,
          driftUsd: equityDeltaUsd,
          contributingFillIds: portfolio.fills.map((f) => f.fillId),
          error: err instanceof Error ? err.message : 'Unexplained P&L drift',
        };
      }
      const reserveAdjustedWithdrawable = computeReserveAdjustedWithdrawable({
        equityUsd: portfolio.snapshot.equityUsd,
        reserveFloorPct: DEFAULT_RESERVE_FLOOR_PCT,
        lockedMarginUsd: portfolio.snapshot.marginUsedUsd,
      });
      return res.json({
        success: true,
        ...portfolio,
        pnlAncestry,
        reserveAdjustedWithdrawable,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/paper/orders/:orderId/cancel',
    runtime.requirePermission('ORDER_CANCEL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const { orderId } = req.params;
      const idx = runtime.paperTradingState.workingOrders.findIndex((o) => o.id === orderId);
      if (idx === -1) {
        return res
          .status(404)
          .json({ success: false, error: `Working order ${orderId} not found.` });
      }
      const [removed] = runtime.paperTradingState.workingOrders.splice(idx, 1);
      const nowIso = new Date().toISOString();
      runtime.advanceOrderFsm(orderId, 'CANCEL_PENDING', {
        reason: `Cancel requested by ${principal.email}`,
        nowIso,
      });
      runtime.advanceOrderFsm(orderId, 'CANCELLED', {
        reason: `Canceled by ${principal.email}`,
        nowIso,
      });
      const canceledOrder: Order = { ...removed, status: 'CANCELLED', occurredAtIso: nowIso };

      runtime.recordOmsExecutionEvent(
        buildOmsExecutionEventV1({
          eventType: 'ORDER_CANCELED',
          correlationId: removed.correlationId ?? `CORR-${orderId}`,
          decisionId: removed.decisionId,
          authorizationId: removed.authorizationId,
          orderId,
          instrumentId: removed.symbol.replace('/', '-'),
          canonicalSymbol: removed.symbol,
          venue: removed.venue,
          executionMode: 'SIMULATED_PAPER',
          tradingMode: removed.executionMode,
          side: removed.side,
          orderedQty: removed.quantity,
          filledQty: removed.filledQuantity ?? 0,
          cumulativeQty: removed.filledQuantity ?? 0,
          leavesQty: removed.remainingQuantity ?? removed.quantity,
          limitPrice: removed.price,
          reason: `Canceled by ${principal.email}`,
          occurredAtIso: nowIso,
        })
      );
      runtime.recordEventAndOutbox(
        'ORDER_CANCELED',
        'ORDER',
        orderId,
        {
          symbol: removed.symbol,
          side: removed.side,
          remainingQuantity: removed.remainingQuantity ?? removed.quantity,
        },
        {
          sourceModule: 'OMS',
          correlationId: removed.correlationId ?? `CORR-${orderId}`,
          canonicalSymbol: removed.symbol,
        }
      );

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'CANCEL_WORKING_ORDER',
        details: `Canceled resting ${removed.side} ${removed.quantity} ${removed.symbol} (${orderId})`,
        plane: 'P4_EXECUTION',
      });

      const portfolio = runtime.getPaperPortfolioPayload();
      runtime.broadcastMarketMessage(
        {
          type: 'PAPER_PORTFOLIO_UPDATE',
          ...portfolio,
        },
        'AUTHENTICATED_PRIVATE'
      );

      return res.json({
        success: true,
        canceledOrder,
        portfolio,
        auditRecord,
      });
    }
  );

  // Hardened: position close now passes through the full 8-step Risk Authorization Pipeline
  // with `isRiskReducingClose: true` + short-lived single-use token verification & Outbox events.
  app.post(
    '/api/paper/positions/:symbol/close',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      let symbol: string;
      try {
        symbol = decodeURIComponent(req.params.symbol);
      } catch {
        return res.status(400).json({
          success: false,
          error: 'INVALID_SYMBOL',
          reason: 'Malformed URL-encoded symbol parameter.',
        });
      }
      const lot = runtime.paperTradingState.lots.find(
        (l) => l.symbol === symbol && Math.abs(l.quantity) > 1e-10
      );
      if (!lot) {
        return res.status(404).json({ success: false, error: `No open position for ${symbol}.` });
      }
      if (runtime.systemState.killSwitchActive) {
        return res.status(403).json({
          success: false,
          code: 'KILL_SWITCH_ACTIVE',
          reason: 'Kill Switch active — clear circuit breaker before routing close orders.',
        });
      }

      const asset = runtime.marketInfraState.assets.find((a) => a.symbol === symbol);
      if (!asset) {
        return res
          .status(404)
          .json({ success: false, error: `Market asset ${symbol} unavailable.` });
      }

      const closeSide: 'BUY' | 'SELL' = lot.quantity > 0 ? 'SELL' : 'BUY';
      const closeQty = Math.abs(lot.quantity);
      const closeNotionalUsd = Number((closeQty * asset.price).toFixed(2));
      const resolvedAdapterId = resolveAdapterIdForSymbol(asset.symbol);
      const adapterIdx = runtime.brokerIntegrationState.adapters.findIndex(
        (a) => a.adapterId === resolvedAdapterId
      );
      const targetAdapter =
        adapterIdx >= 0
          ? runtime.brokerIntegrationState.adapters[adapterIdx]
          : runtime.brokerIntegrationState.adapters[0];

      const { snapshot } = runtime.syncPaperRiskToSystemState();
      const brokerGate = evaluateBrokerRoutingGate(
        targetAdapter,
        asset.symbol,
        closeNotionalUsd
      );
      if (!brokerGate.passed) {
        return res.status(brokerGate.httpStatus).json({
          success: false,
          code: brokerGate.code,
          reason: brokerGate.reason,
        });
      }

      const providerValidation = await validateEnabledProvidersForRouting();
      if (!providerValidation.allowed) {
        runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'CLOSE_BLOCKED_PROVIDER_UNVERIFIED',
          details: `${asset.symbol} flatten blocked: ${providerValidation.failedProviders.join(', ')} failed connection verification.`,
          plane: 'P4_EXECUTION',
        });
        return res.status(422).json({
          success: false,
          code: providerValidation.code,
          reason:
            providerValidation.blockingReason ??
            'Enabled external broker provider connection check failed.',
          providerValidation,
        });
      }

      const providedAuthId =
        typeof (req.body as Record<string, unknown>)?.authorizationId === 'string'
          ? ((req.body as Record<string, unknown>).authorizationId as string).trim()
          : '';
      let authorizationToken: ShortLivedAuthorizationToken | undefined;

      if (providedAuthId) {
        const existingToken = runtime.issuedAuthorizationsMap.get(providedAuthId);
        if (!existingToken) {
          return res.status(403).json({
            success: false,
            code: 'AUTHORIZATION_NOT_FOUND',
            reason: `Execution Gateway rejected unknown authorizationId ${providedAuthId}.`,
          });
        }
        const verifyRes = runtime.verifyAndConsumeRiskToken({
          token: existingToken,
          symbol: asset.symbol,
          side: closeSide,
          quantity: closeQty,
          actorId: principal.uid,
          price: asset.price,
        });
        if (!verifyRes.valid) {
          return res.status(403).json({
            success: false,
            code: 'AUTHORIZATION_INVALID',
            reason: verifyRes.reason,
          });
        }
        if (!tryPersistOrFailClosed(runtime, res, 'position close token consumption')) return;
        authorizationToken = existingToken;
      } else {
        const arateSnap = runtime.arateSnapshotsBySymbol[asset.symbol] ?? null;
        const candles = getOrBuildCandles(runtime, asset.symbol, '15M');
        const mcdeReport =
          candles.length > 0
            ? runAnalyticalMcdePipeline(candles, { symbol: asset.symbol, timeframe: '15M' })
            : null;
        if (mcdeReport) {
          runtime.mcdeSnapshotsBySymbol[asset.symbol] = mcdeReport.baseSnapshot;
        }
        const authDecision = runtime.authorizeRiskPipeline({
          orgId: principal.orgId,
          actorId: principal.uid,
          actorRole: principal.role,
          actorHasExecutePermission: hasPermission(principal.role, 'ORDER_EXECUTE'),
          symbol: asset.symbol,
          side: closeSide,
          orderType: 'MARKET',
          quantity: closeQty,
          price: asset.price,
          marketState: arateSnap,
          mcdeEnvelope: mcdeReport?.riskGuardianEnvelope ?? null,
          portfolioSnapshot: snapshot,
          limits: runtime.paperTradingState.limits,
          existingPositionQty: lot.quantity,
          brokerAdapter: targetAdapter,
          isRiskReducingClose: true,
        });

        if (!authDecision.authorized || !authDecision.authorization) {
          if (authDecision.rejection) {
            runtime.riskRejectionHistory.unshift(authDecision.rejection);
            if (runtime.riskRejectionHistory.length > 40) runtime.riskRejectionHistory.length = 40;
            runtime.recordEventAndOutbox('RISK_REJECTED', 'ORDER_INTENT', asset.symbol, {
              failedStep: authDecision.failedStep ?? 'UNKNOWN',
              reason: authDecision.reason,
            });
            runtime.persistServerState();
          }
          return res.status(422).json({
            success: false,
            code: authDecision.failedStep ?? 'RISK_AUTHORIZATION_REJECTED',
            reason: authDecision.reason,
            authorizationSteps: authDecision.steps,
          });
        }

        authorizationToken = authDecision.authorization;
        const verifiedClose = runtime.verifyAndConsumeRiskToken({
          token: authorizationToken,
          symbol: asset.symbol,
          side: closeSide,
          quantity: closeQty,
          actorId: principal.uid,
          price: asset.price,
        });
        if (!verifiedClose.valid) {
          return res.status(403).json({
            success: false,
            code: 'AUTHORIZATION_INVALID',
            reason: verifiedClose.reason,
          });
        }
        if (!tryPersistOrFailClosed(runtime, res, 'position close authorization commit')) return;
        runtime.issuedAuthorizationsMap.set(
          authorizationToken.authorizationId,
          authorizationToken
        );
        runtime.riskAuthorizationHistory.unshift(authorizationToken);
        if (runtime.riskAuthorizationHistory.length > 40) runtime.riskAuthorizationHistory.length = 40;
        runtime.recordEventAndOutbox(
          'RISK_AUTHORIZED',
          'RISK_AUTHORIZATION',
          authorizationToken.authorizationId,
          {
            symbol: asset.symbol,
            side: closeSide,
            quantity: closeQty,
            isRiskReducingClose: true,
            signatureAlg: authorizationToken.signatureAlg,
          }
        );
      }

      const assetOrderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
      const match = matchPaperOrder(
        {
          symbol: asset.symbol,
          side: closeSide,
          type: 'MARKET',
          quantity: closeQty,
          price: asset.price,
          executionMode: 'MANUAL',
        },
        asset,
        { orderBook: assetOrderBook }
      );

      const closeCorrelationId = `CORR-FLT-${authorizationToken.authorizationId}`;
      runtime.systemState.ordersCount += 1;
      const orderId = `ORD-FLT-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 899 + 100)}`;
      const closeNowIso = new Date().toISOString();
      runtime.initOrderFsm({
        orderId,
        symbol: asset.symbol,
        orderedQty: closeQty,
        nowIso: closeNowIso,
      });
      runtime.advanceOrderFsm(orderId, 'PENDING_SUBMISSION', {
        reason: 'Risk Grant ECDSA signature verified for position flatten',
        nowIso: closeNowIso,
      });
      runtime.advanceOrderFsm(orderId, 'SUBMITTED', {
        reason: `Submitting close order to ${targetAdapter.adapterId}`,
        nowIso: closeNowIso,
      });
      runtime.recordEventAndOutbox(
        'ORDER_SUBMITTED',
        'ORDER',
        orderId,
        {
          symbol: asset.symbol,
          side: closeSide,
          type: 'MARKET',
          quantity: closeQty,
          authorizationId: authorizationToken.authorizationId,
          isRiskReducingClose: true,
        },
        {
          sourceModule: 'OMS',
          correlationId: closeCorrelationId,
          canonicalSymbol: asset.symbol,
        }
      );

      const fillRecord = runtime.recordPaperFill({
        orderId,
        asset,
        side: closeSide,
        type: 'MARKET',
        quantity: closeQty,
        executedPrice: match.executedPrice ?? asset.price,
        feeBps: match.feeBps,
        feeUsd: match.feeUsd,
        slippageBps: match.slippageBps,
        venue: targetAdapter.adapterId,
        executionMode: 'MANUAL',
        authorizationId: authorizationToken.authorizationId,
        correlationId: closeCorrelationId,
      });
      runtime.advanceOrderFsm(orderId, 'ACKNOWLEDGED', {
        reason: `Accepted close order by ${targetAdapter.adapterId}`,
        nowIso: fillRecord.occurredAtIso,
      });
      runtime.advanceOrderFsm(orderId, 'FILLED', {
        reason: 'Position close order filled',
        nowIso: fillRecord.occurredAtIso,
        filledQty: closeQty,
      });

      runtime.recordOmsExecutionEvent(
        buildOmsExecutionEventV1({
          eventType: 'ORDER_FILLED',
          correlationId: closeCorrelationId,
          authorizationId: authorizationToken.authorizationId,
          orderId,
          instrumentId: asset.symbol.replace('/', '-'),
          canonicalSymbol: asset.symbol,
          venue: targetAdapter.adapterId,
          executionMode: 'SIMULATED_PAPER',
          tradingMode: 'MANUAL',
          side: closeSide,
          orderedQty: closeQty,
          filledQty: closeQty,
          cumulativeQty: closeQty,
          leavesQty: 0,
          fillPrice: fillRecord.executedPrice,
          commissionAmount: fillRecord.feeUsd,
          commissionAsset: 'USD',
          slippageBps: fillRecord.slippageBps,
          occurredAtIso: fillRecord.occurredAtIso,
        })
      );

      const dispatchResult = dispatchToBrokerAdapter(targetAdapter, {
        orderId,
        symbol: asset.symbol,
        side: closeSide,
        notionalUsd: closeNotionalUsd,
      });
      if (adapterIdx >= 0) {
        runtime.brokerIntegrationState.adapters[adapterIdx] = dispatchResult.updatedAdapter;
      }
      runtime.brokerIntegrationState.dispatches = [
        dispatchResult.receipt,
        ...runtime.brokerIntegrationState.dispatches.slice(0, 39),
      ];

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'FLATTEN_POSITION',
        details: `Flattened ${symbol} via ${closeSide} ${closeQty} @ ${fillRecord.executedPrice} (Realized PnL: ${fillRecord.realizedPnlDeltaUsd}, Auth: ${authorizationToken.authorizationId})`,
        plane: 'P4_EXECUTION',
      });

      const portfolio = runtime.getPaperPortfolioPayload();
      const brokers = runtime.getBrokerOverviewPayload();
      runtime.broadcastMarketMessage(
        {
          type: 'PAPER_PORTFOLIO_UPDATE',
          ...portfolio,
        },
        'AUTHENTICATED_PRIVATE'
      );
      runtime.broadcastMarketMessage(
        {
          type: 'BROKER_STATE_UPDATE',
          ...brokers,
        },
        'AUTHENTICATED_PRIVATE'
      );

      return res.json({
        success: true,
        orderId,
        authorizationId: authorizationToken.authorizationId,
        fillDetails: fillRecord,
        brokerReceipt: dispatchResult.receipt,
        portfolio,
        brokers,
        auditRecord,
      });
    })
  );

  app.post(
    '/api/paper/reset',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const mode = req.body?.mode === 'SEEDED' ? 'SEEDED' : 'CLEAN';
      runtime.paperTradingState.workingOrders = [];
      if (mode === 'CLEAN') {
        runtime.paperTradingState.lots = [];
        runtime.paperTradingState.fills = [];
      } else {
        runtime.paperTradingState.lots = createSeededPaperState(runtime.marketInfraState.assets);
      }
      runtime.paperTradingState.dailyBaselineEquityUsd =
        runtime.paperTradingState.initialCapitalUsd;
      runtime.paperTradingState.dailyBaselineDateUtc = new Date().toISOString().slice(0, 10);
      runtime.resetAuflcgeLedgerForPaperReset(principal.email);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'RESET_PAPER_ACCOUNT',
        details: `Paper OMS ledger reset (${mode} baseline)`,
        plane: 'P4_EXECUTION',
      });
      const portfolio = runtime.getPaperPortfolioPayload();
      runtime.broadcastMarketMessage(
        {
          type: 'PAPER_PORTFOLIO_UPDATE',
          ...portfolio,
        },
        'AUTHENTICATED_PRIVATE'
      );
      return res.json({
        success: true,
        mode,
        portfolio,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/risk/limits',
    runtime.requirePermission('RISK_LIMITS_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (isAutonomousRiskCaller(req, principal, b)) {
        return res.status(403).json({
          success: false,
          error: 'AUTONOMOUS_RISK_MUTATION_FORBIDDEN',
          reason: 'Autonomous agents and AI advisors cannot modify Risk Guardian limits.',
        });
      }
      const nextLimits = sanitizePaperRiskLimits(b, runtime.paperTradingState.limits);
      runtime.paperTradingState.limits = nextLimits;
      runtime.syncPaperRiskToSystemState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'UPDATE_RISK_LIMITS',
        details: `VaR99 $${nextLimits.var99LimitUsd.toLocaleString()} · Lev ${nextLimits.maxGrossLeverage}x · DailyLoss $${nextLimits.dailyLossLimitUsd.toLocaleString()} · SingleTicket $${nextLimits.singleTicketLimitUsd.toLocaleString()} · MaxConc ${nextLimits.maxConcentrationPct}%`,
        plane: 'P3_INTELLIGENCE',
      });

      const portfolio = runtime.getPaperPortfolioPayload();
      runtime.broadcastMarketMessage(
        {
          type: 'PAPER_PORTFOLIO_UPDATE',
          ...portfolio,
        },
        'AUTHENTICATED_PRIVATE'
      );
      return res.json({
        success: true,
        limits: nextLimits,
        portfolio,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/risk/sync',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const b = (req.body ?? {}) as Record<string, unknown>;
      const changes: string[] = [];

      if (typeof b.killSwitchActive === 'boolean') {
        if (b.killSwitchActive && !runtime.systemState.killSwitchActive) {
          if (hasPermission(principal.role, 'RISK_KILL_SWITCH_TRIGGER')) {
            runtime.triggerKillSwitchSafely({
              actor: principal.email,
              reason: 'Persisted risk profile sync kill-switch engagement',
            });
            changes.push('killSwitch=ACTIVE');
          }
        } else if (!b.killSwitchActive && runtime.systemState.killSwitchActive) {
          if (hasPermission(principal.role, 'RISK_KILL_SWITCH_RESET')) {
            const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
            if (mfaCheck.verified) {
              runtime.beginKillSwitchRecoverySafely({
                actor: principal.email,
                reason: 'Risk sync pre-reset reconciliation',
              });
              const resRec = runtime.completeKillSwitchRecoverySafely({
                actor: principal.email,
                reason: 'Risk sync recovery',
                mfaVerified: true,
              });
              if (resRec.ok) {
                changes.push('killSwitch=CLEAR');
              }
            }
          }
        }
      }

      if (isAutonomousRiskCaller(req, principal, b)) {
        return res.status(403).json({
          success: false,
          error: 'AUTONOMOUS_RISK_MUTATION_FORBIDDEN',
          reason: 'Autonomous agents and AI advisors cannot modify Risk Guardian state via sync.',
        });
      }

      const attemptedLimitFields = [
        'singleTicketLimitUsd',
        'maxGrossLeverage',
        'var99LimitUsd',
        'dailyLossLimitUsd',
        'maxConcentrationPct',
      ].some((k) => b[k] !== undefined);

      if (attemptedLimitFields && !hasPermission(principal.role, 'RISK_LIMITS_WRITE')) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          reason: `Role ${principal.roleLabel} cannot alter risk limits during sync.`,
        });
      }

      if (hasPermission(principal.role, 'RISK_LIMITS_WRITE')) {
        const candidate = sanitizePaperRiskLimits(b, runtime.paperTradingState.limits);
        const changedLimits =
          candidate.var99LimitUsd !== runtime.paperTradingState.limits.var99LimitUsd ||
          candidate.maxGrossLeverage !== runtime.paperTradingState.limits.maxGrossLeverage ||
          candidate.dailyLossLimitUsd !== runtime.paperTradingState.limits.dailyLossLimitUsd ||
          candidate.singleTicketLimitUsd !== runtime.paperTradingState.limits.singleTicketLimitUsd ||
          candidate.maxConcentrationPct !== runtime.paperTradingState.limits.maxConcentrationPct;

        if (changedLimits) {
          runtime.paperTradingState.limits = candidate;
          runtime.syncPaperRiskToSystemState();
          changes.push(
            `limits(VaR=${candidate.var99LimitUsd},Lev=${candidate.maxGrossLeverage},Daily=${candidate.dailyLossLimitUsd},Ticket=${candidate.singleTicketLimitUsd},Conc=${candidate.maxConcentrationPct}%)`
          );
        }
      }

      let auditRecord = null;
      if (changes.length > 0) {
        auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'RISK_STATE_SYNCED',
          details: `Synchronized persisted risk profile to control plane: ${changes.join(' · ')}`,
          plane: 'P3_INTELLIGENCE',
        });
      }

      const portfolio = runtime.getPaperPortfolioPayload();
      if (changes.length > 0) {
        runtime.broadcastMarketMessage(
          {
            type: 'PAPER_PORTFOLIO_UPDATE',
            ...portfolio,
          },
          'AUTHENTICATED_PRIVATE'
        );
      }

      return res.json({
        success: true,
        syncedChanges: changes,
        killSwitchActive: runtime.systemState.killSwitchActive,
        limits: runtime.paperTradingState.limits,
        portfolio,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/risk/stress-test',
    runtime.requirePermission('RISK_STRESS_TEST') as express.RequestHandler,
    (req, res) => {
      const rawId =
        typeof req.body?.scenarioId === 'string' ? req.body.scenarioId : 'CRYPTO_CRASH_15';
      const validIds: StressScenarioId[] = [
        'CRYPTO_CRASH_15',
        'RATE_SHOCK_50BPS',
        'VOL_SURGE_40',
        'LIQUIDITY_CRISIS',
      ];
      const scenarioId: StressScenarioId = validIds.includes(rawId as StressScenarioId)
        ? (rawId as StressScenarioId)
        : 'CRYPTO_CRASH_15';
      const { positions, snapshot } = runtime.syncPaperRiskToSystemState();
      const result = runPortfolioStressTest(
        scenarioId,
        positions,
        snapshot,
        runtime.paperTradingState.limits
      );
      return res.json({
        success: true,
        result,
        timestamp: new Date().toISOString(),
      });
    }
  );
}
