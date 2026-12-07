import express from 'express';
import {
  ALL_TRADING_ASSET_CLASSES,
  DEFAULT_INSTRUMENT_REGISTRY,
  buildInstrumentStrategyPortfolios,
} from '../../domain/tradingIntelligence.ts';
import { CANONICAL_SPEC_ROLES } from '../../domain/authSecurity.ts';
import { runElevenStepDecisionPipeline } from '../../domain/ciee/decisionLifecycle.ts';
import { CIEE_CONCEPT_FAMILIES } from '../../domain/ciee/families.ts';
import { evaluateGmosSessionWindow, toEatTimeParts } from '../../domain/gmosCalendar.ts';
import {
  MAS_MODULE_CATALOG,
  type AdminActionType,
  type AutonomyLevel,
  type MasModuleId,
  appendSystemConfigVersion,
  evaluateAutonomyChangeGuard,
  proposeAdministrativeAction,
  reviewAdministrativeAction,
} from '../../domain/masGovernance.ts';
import {
  type StrategyLifecycleStatus,
  evaluateStrategyMonitoringReport,
} from '../../domain/smsMonitor.ts';
import { buildUraTaxLedgerFromFills, summarizeUraTaxLedger } from '../../domain/uraTaxLedger.ts';
import { buildUraLedgerCsvString, buildUraLedgerPdfBuffer } from '../../lib/uraExport.ts';
import { computeLiveArateSnapshot } from '../services/quantIntelService.ts';
import { getOrBuildCandles } from '../services/marketEngineService.ts';
import { verifyStepUpMfaForPrincipal } from '../../lib/serverAuth.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import type { MarketTimeframe } from '../../domain/marketInfrastructure.ts';

function resolveMasStepUpVerification(
  req: AuthedRequest,
  principal: NonNullable<AuthedRequest['principal']>,
  runtime: AtlasRuntime
): { verified: boolean; method: string; reason?: string } {
  return verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
}

export function registerMasRoutes(app: express.Express, runtime: AtlasRuntime) {
  // ---------------------------------------------------------------------------
  // MAS (Master Administration System) & Autonomy Ladder (L0–L5)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/mas/overview',
    runtime.requirePermission('MAS_GOVERNANCE_READ') as express.RequestHandler,
    (_req, res) => {
      const state = runtime.getMasGovernanceState();
      const users = Object.values(runtime.durableStore.authUsers ?? {}).map((u) => ({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        role: u.role,
        mfaEnabled: u.mfaEnabled,
        emailVerified: u.emailVerified,
        lastLoginIso: u.lastLoginIso,
      }));
      return res.json({
        success: true,
        state,
        modules: MAS_MODULE_CATALOG,
        canonicalRoles: CANONICAL_SPEC_ROLES,
        users,
        envLiveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
        serverTimeEat: toEatTimeParts().eatTimestampIso,
      });
    }
  );

  app.post(
    '/api/mas/actions',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const moduleIdRaw = String(body.moduleId ?? 'GOVERNANCE_POLICY').toUpperCase() as MasModuleId;
      const validModule = MAS_MODULE_CATALOG.some((m) => m.moduleId === moduleIdRaw);
      if (!validModule) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_MAS_MODULE',
          reason: `Unknown MAS module '${moduleIdRaw}'.`,
        });
      }
      const actionTypeRaw = String(body.actionType ?? 'POLICY_CHANGE').toUpperCase() as AdminActionType;
      const validTypes: AdminActionType[] = [
        'AUTONOMY_CHANGE',
        'POLICY_CHANGE',
        'SECURITY_GOVERNANCE',
        'OWNERSHIP_TRANSFER',
        'SYSTEM_CONFIG_UPDATE',
        'USER_ROLE_CHANGE',
        'INTEGRATION_CHANGE',
        'RECOVERY_DRILL',
      ];
      if (!validTypes.includes(actionTypeRaw)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_ACTION_TYPE',
          reason: `Unsupported MAS actionType '${actionTypeRaw}'.`,
        });
      }
      const summary =
        typeof body.summary === 'string' && body.summary.trim().length >= 5
          ? body.summary.trim()
          : `${actionTypeRaw} proposed under ${moduleIdRaw}`;
      const payload =
        body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? (body.payload as Record<string, unknown>)
          : {};

      const current = runtime.getMasGovernanceState();
      const { state: nextState, action } = proposeAdministrativeAction(current, {
        moduleId: moduleIdRaw,
        actionType: actionTypeRaw,
        summary,
        payload,
        requesterUid: principal.uid,
        requesterEmail: principal.email,
        requesterRole: principal.role,
      });
      runtime.setMasGovernanceState(nextState);
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'MAS_ACTION_PROPOSED',
        details: `${action.actionId} [${action.moduleId}/${action.actionType}]: ${action.summary}`,
        plane: 'P2_CONTROL_PLANE',
      });
      runtime.persistServerState();

      return res.status(201).json({
        success: true,
        action,
        state: nextState,
      });
    }
  );

  app.post(
    '/api/mas/actions/:actionId/review',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const decision = String(body.decision ?? 'APPROVE').toUpperCase();
      if (decision !== 'APPROVE' && decision !== 'REJECT') {
        return res.status(400).json({
          success: false,
          error: 'INVALID_DECISION',
          reason: "decision must be 'APPROVE' or 'REJECT'.",
        });
      }
      const stepUp = resolveMasStepUpVerification(req, principal, runtime);
      const reviewNote = typeof body.reviewNote === 'string' ? body.reviewNote.trim() : undefined;

      const current = runtime.getMasGovernanceState();
      const targetAction = current.actions.find((a) => a.actionId === req.params.actionId);
      if (targetAction?.actionType === 'AUTONOMY_CHANGE' && decision === 'APPROVE') {
        // Check autonomy promotion permission explicitly as well
        if (principal.role !== 'OWNER' && principal.role !== 'MASTER_ADMIN') {
          return res.status(403).json({
            success: false,
            error: 'MAS_AUTONOMY_PROMOTE_REQUIRED',
            reason: 'Only OWNER or MASTER_ADMIN may approve autonomy level changes.',
          });
        }
      }

      const result = reviewAdministrativeAction(current, {
        actionId: req.params.actionId,
        decision: decision as 'APPROVE' | 'REJECT',
        approverUid: principal.uid,
        approverEmail: principal.email,
        approverRole: principal.role,
        stepUpMfaVerified: stepUp.verified,
        reviewNote,
      });

      if (!result.ok) {
        const statusCode =
          result.code === 'NOT_FOUND'
            ? 404
            : result.code === 'ALREADY_REVIEWED'
            ? 409
            : 403;
        return res.status(statusCode).json({
          success: false,
          error: result.code,
          reason: result.error,
        });
      }

      runtime.setMasGovernanceState(result.state);
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: `MAS_ACTION_${decision}D`,
        details: `${result.action?.actionId} -> ${result.action?.status} (${result.action?.summary})`,
        plane: 'P2_CONTROL_PLANE',
      });
      runtime.persistServerState();

      return res.json({
        success: true,
        action: result.action,
        state: result.state,
      });
    }
  );

  app.post(
    '/api/mas/autonomy',
    runtime.requirePermission('MAS_AUTONOMY_PROMOTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetLevel = String(body.targetLevel ?? 'L0_SHADOW_PAPER').toUpperCase() as AutonomyLevel;
      const validLevels: AutonomyLevel[] = [
        'L0_SHADOW_PAPER',
        'L1_ASSISTED_COPILOT',
        'L2_GUARDED_PAPER_AUTO',
        'L3_SUPERVISED_LIVE',
        'L4_BOUNDED_AUTO_LIVE',
        'L5_FULL_AUTONOMOUS',
      ];
      if (!validLevels.includes(targetLevel)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_AUTONOMY_LEVEL',
          reason: `Unsupported autonomy level '${targetLevel}'.`,
        });
      }

      const stepUp = resolveMasStepUpVerification(req, principal, runtime);
      const guard = evaluateAutonomyChangeGuard({
        targetLevel,
        liveTradingRequested: Boolean(body.liveTradingRequested),
        envLiveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
        stepUpMfaVerified: stepUp.verified,
      });

      if (!guard.allowed) {
        return res.status(403).json({
          success: false,
          error: guard.code,
          reason: guard.code === 'MFA_STEP_UP_REQUIRED' && stepUp.reason ? stepUp.reason : guard.reason,
        });
      }

      const current = runtime.getMasGovernanceState();
      const { state: nextState, version } = appendSystemConfigVersion(current, {
        authoredBy: `${principal.role} (${principal.email})`,
        approvedBy: 'MAS_STEP_UP_VERIFIED',
        summary: `Autonomy transitioned to ${targetLevel} (Phase 2 Paper/Shadow ceiling)`,
        patch: { autonomyLevel: targetLevel },
      });
      runtime.setMasGovernanceState(nextState);
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'MAS_AUTONOMY_LEVEL_UPDATED',
        details: `Autonomy -> ${targetLevel} (config v${version.versionNumber}, liveTradingEnabled=false)`,
        plane: 'P2_CONTROL_PLANE',
      });
      runtime.persistServerState();

      return res.json({
        success: true,
        state: nextState,
        version,
      });
    }
  );

  app.post(
    '/api/mas/config',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const summary =
        typeof body.summary === 'string' && body.summary.trim().length >= 3
          ? body.summary.trim()
          : 'Updated Phase 2 system risk parameters';

      const current = runtime.getMasGovernanceState();
      const patch: Record<string, unknown> = {};
      if (typeof body.maxCostRatio === 'number' && body.maxCostRatio > 0 && body.maxCostRatio <= 0.25) {
        patch.maxCostRatio = Number(body.maxCostRatio.toFixed(4));
      }
      if (typeof body.fractionalKellyCap === 'number' && body.fractionalKellyCap > 0 && body.fractionalKellyCap <= 0.25) {
        patch.fractionalKellyCap = Number(body.fractionalKellyCap.toFixed(4));
      }
      if (typeof body.minEceThreshold === 'number' && body.minEceThreshold > 0 && body.minEceThreshold <= 0.1) {
        patch.minEceThreshold = Number(body.minEceThreshold.toFixed(4));
      }
      if (typeof body.minDsrThreshold === 'number' && body.minDsrThreshold >= 0.8 && body.minDsrThreshold <= 0.999) {
        patch.minDsrThreshold = Number(body.minDsrThreshold.toFixed(4));
      }

      const { state: nextState, version } = appendSystemConfigVersion(current, {
        authoredBy: `${principal.role} (${principal.email})`,
        approvedBy: principal.role,
        summary,
        patch,
      });
      runtime.setMasGovernanceState(nextState);
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'MAS_CONFIG_VERSION_CREATED',
        details: `Config v${version.versionNumber} (${version.configId}): ${summary}`,
        plane: 'P2_CONTROL_PLANE',
      });
      runtime.persistServerState();

      return res.status(201).json({
        success: true,
        version,
        state: nextState,
      });
    }
  );

  // ---------------------------------------------------------------------------
  // SMS (Strategy Monitoring System) — 5 Layers, 9 Dimensions, 7 Drift Detectors
  // ---------------------------------------------------------------------------
  const buildObservedSmsInputsForSymbol = (symbol: string) => {
    const cleanSym = symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const symbolFills = runtime.paperTradingState.fills.filter((f) => {
      const fClean = f.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      return fClean === cleanSym;
    });
    const closedFills = symbolFills.filter((f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-9);
    const tradeSampleCount = symbolFills.length;
    const winRatePct =
      closedFills.length > 0
        ? Number(
            (
              (closedFills.filter((f) => f.realizedPnlDeltaUsd > 0).length / closedFills.length) *
              100
            ).toFixed(1)
          )
        : null;

    let realizedSharpe: number | null = null;
    if (closedFills.length >= 20) {
      const rets = closedFills.map((f) =>
        f.notionalUsd > 0 ? f.realizedPnlDeltaUsd / f.notionalUsd : 0
      );
      const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
      const variance =
        rets.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / Math.max(1, rets.length - 1);
      const std = Math.sqrt(variance);
      realizedSharpe = std > 1e-9 ? Number(((mean / std) * Math.sqrt(252)).toFixed(2)) : 0;
    }

    const recentSlippageBps =
      symbolFills.length > 0
        ? Number(
            (
              symbolFills
                .slice(-20)
                .reduce((s, f) => s + (Number.isFinite(f.slippageBps) ? f.slippageBps : 0), 0) /
              Math.min(20, symbolFills.length)
            ).toFixed(2)
          )
        : null;

    const totalFeesUsd = symbolFills.reduce((s, f) => s + Math.max(0, f.feeUsd), 0);
    const totalNotionalUsd = symbolFills.reduce((s, f) => s + Math.max(0, f.notionalUsd), 0);
    const recentCostRatio =
      totalNotionalUsd > 0 ? Number((totalFeesUsd / totalNotionalUsd).toFixed(4)) : null;

    const { snapshot } = runtime.syncPaperRiskToSystemState();
    const maxDrawdownPct =
      symbolFills.length > 0 ? Number(snapshot.dailyDrawdownPct.toFixed(2)) : null;

    const matchingFeeds = runtime.marketInfraState.feeds;
    const feedConnected = matchingFeeds.some((f) => f.status === 'CONNECTED');
    const latestTickMs = matchingFeeds.reduce((latest, f) => {
      const parsed = f.lastHeartbeatIso ? Date.parse(f.lastHeartbeatIso) : NaN;
      return Number.isFinite(parsed) && parsed > latest ? parsed : latest;
    }, 0);
    const dataStaleMs = latestTickMs > 0 ? Math.max(0, Date.now() - latestTickMs) : null;

    const latestVal = runtime.validationReports.find(
      (r) =>
        r.instrumentSymbol.toUpperCase() === symbol.toUpperCase() ||
        r.instrumentSymbol.replace(/[^A-Z0-9]/gi, '').toUpperCase() === cleanSym
    );

    const closedReturns =
      closedFills.length >= 10
        ? closedFills.map((f) => (f.notionalUsd > 0 ? f.realizedPnlDeltaUsd / f.notionalUsd : 0))
        : undefined;

    return {
      tradeSampleCount,
      winRatePct,
      realizedSharpe,
      recentSlippageBps,
      recentCostRatio,
      maxDrawdownPct,
      feedConnected,
      dataStaleMs,
      latestVal: latestVal ?? null,
      liveReturns: closedReturns,
    };
  };

  app.get(
    '/api/sms/overview',
    runtime.requirePermission('SMS_MONITOR_READ') as express.RequestHandler,
    (req, res) => {
      const forceRefresh = req.query.refresh === '1' || runtime.smsReports.length === 0;
      if (forceRefresh) {
        const registry = [...DEFAULT_INSTRUMENT_REGISTRY, ...runtime.customInstruments];
        const portfolios = buildInstrumentStrategyPortfolios({
          registry,
          assets: runtime.marketInfraState.assets,
          approvedProposals: runtime.shadowPromotionProposals,
        });
        const evaluated = registry.slice(0, 6).map((inst) => {
          const snap =
            runtime.arateSnapshotsBySymbol[inst.symbol] ??
            computeLiveArateSnapshot(runtime, inst.symbol, '15M');
          const matchedPortfolio = portfolios.find(
            (p) => p.instrumentSymbol.toUpperCase() === inst.symbol.toUpperCase()
          );
          const lifecycle: StrategyLifecycleStatus =
            matchedPortfolio?.lifecycleStage === 'PAPER'
              ? 'PAPER_TRADING'
              : matchedPortfolio?.lifecycleStage === 'SHADOW'
              ? 'VALIDATION'
              : inst.isFlagship
              ? 'PAPER_TRADING'
              : 'RESEARCH';
          const observed = buildObservedSmsInputsForSymbol(inst.symbol);
          return evaluateStrategyMonitoringReport({
            strategyId: `STRAT-SMS-${inst.symbol}`,
            strategyName: `${inst.symbol} ARATE/CIEE Sleeve`,
            symbol: inst.symbol,
            assetClass: inst.assetClass,
            lifecycleStatus: lifecycle,
            realizedSharpe: observed.realizedSharpe,
            expectedSharpe: 1.45,
            maxDrawdownPct: observed.maxDrawdownPct,
            drawdownLimitPct: 12.0,
            recentSlippageBps: observed.recentSlippageBps,
            modeledSlippageBps: 2.0,
            recentCostRatio: observed.recentCostRatio,
            winRatePct: observed.winRatePct,
            tradeSampleCount: observed.tradeSampleCount,
            volBucket: snap?.volBucket ?? 'V2_NORMAL_VOL',
            dataStaleMs: observed.dataStaleMs,
            feedConnected: observed.feedConnected,
            quarantinedTicks: runtime.marketInfraState.totalTicksQuarantined,
            validationReport: observed.latestVal,
            liveReturns: observed.liveReturns,
            liveTradingUnlocked: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
          });
        });
        runtime.smsReports.splice(0, runtime.smsReports.length, ...evaluated);
      }

      return res.json({
        success: true,
        reports: runtime.smsReports,
        gmosNow: evaluateGmosSessionWindow({ assetClass: 'FOREX', symbol: 'EURUSD' }),
        serverTimeEat: toEatTimeParts().eatTimestampIso,
      });
    }
  );

  app.post(
    '/api/sms/evaluate',
    runtime.requirePermission('SMS_MONITOR_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const symbol = String(body.symbol ?? 'XAUUSD').trim().toUpperCase();
      const assetClassRaw = String(body.assetClass ?? 'PRECIOUS_METALS').trim().toUpperCase();
      const assetClass = ALL_TRADING_ASSET_CLASSES.includes(assetClassRaw as (typeof ALL_TRADING_ASSET_CLASSES)[number])
        ? assetClassRaw
        : 'FOREX';
      const lifecycleStatus = (
        typeof body.lifecycleStatus === 'string' ? body.lifecycleStatus.trim().toUpperCase() : 'PAPER_TRADING'
      ) as StrategyLifecycleStatus;

      const snap =
        runtime.arateSnapshotsBySymbol[symbol] ??
        computeLiveArateSnapshot(runtime, symbol, '15M');
      const observed = buildObservedSmsInputsForSymbol(symbol);

      const report = evaluateStrategyMonitoringReport({
        strategyId: typeof body.strategyId === 'string' ? body.strategyId : `STRAT-SMS-${symbol}`,
        strategyName: typeof body.strategyName === 'string' ? body.strategyName : `${symbol} Adaptive Sleeve`,
        symbol,
        assetClass,
        lifecycleStatus,
        realizedSharpe:
          typeof body.realizedSharpe === 'number' || body.realizedSharpe === null
            ? (body.realizedSharpe as number | null)
            : observed.realizedSharpe,
        expectedSharpe: typeof body.expectedSharpe === 'number' ? body.expectedSharpe : 1.45,
        maxDrawdownPct:
          typeof body.maxDrawdownPct === 'number' || body.maxDrawdownPct === null
            ? (body.maxDrawdownPct as number | null)
            : observed.maxDrawdownPct,
        drawdownLimitPct: typeof body.drawdownLimitPct === 'number' ? body.drawdownLimitPct : 12.0,
        recentSlippageBps:
          typeof body.recentSlippageBps === 'number' || body.recentSlippageBps === null
            ? (body.recentSlippageBps as number | null)
            : observed.recentSlippageBps,
        modeledSlippageBps: typeof body.modeledSlippageBps === 'number' ? body.modeledSlippageBps : 2.0,
        recentCostRatio:
          typeof body.recentCostRatio === 'number' || body.recentCostRatio === null
            ? (body.recentCostRatio as number | null)
            : observed.recentCostRatio,
        winRatePct:
          typeof body.winRatePct === 'number' || body.winRatePct === null
            ? (body.winRatePct as number | null)
            : observed.winRatePct,
        tradeSampleCount:
          typeof body.tradeSampleCount === 'number' ? body.tradeSampleCount : observed.tradeSampleCount,
        volBucket: snap?.volBucket ?? 'V2_NORMAL_VOL',
        dataStaleMs:
          typeof body.dataStaleMs === 'number' || body.dataStaleMs === null
            ? (body.dataStaleMs as number | null)
            : observed.dataStaleMs,
        feedConnected:
          typeof body.feedConnected === 'boolean' ? body.feedConnected : observed.feedConnected,
        quarantinedTicks: runtime.marketInfraState.totalTicksQuarantined,
        validationReport: observed.latestVal,
        baselineReturns: Array.isArray(body.baselineReturns) ? (body.baselineReturns as number[]) : undefined,
        liveReturns: Array.isArray(body.liveReturns)
          ? (body.liveReturns as number[])
          : observed.liveReturns,
        liveTradingUnlocked: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      });

      runtime.smsReports.unshift(report);
      if (runtime.smsReports.length > 80) runtime.smsReports.length = 80;

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'SMS_EVALUATION_RUN',
        details: report.summaryReason,
        plane: 'P3_INTELLIGENCE',
      });
      runtime.persistServerState();

      return res.json({
        success: true,
        report,
      });
    }
  );

  // ---------------------------------------------------------------------------
  // CIEE 11-Step Pipeline & Dossier Inspection
  // ---------------------------------------------------------------------------
  app.get(
    '/api/ciee/dossier',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      const symbolParam = typeof req.query.symbol === 'string' ? req.query.symbol.trim() : '';
      const timeframe = (
        typeof req.query.timeframe === 'string' ? req.query.timeframe.trim().toUpperCase() : '1H'
      ) as MarketTimeframe;

      if (runtime.cieeDossiers.length === 0 || symbolParam) {
        const targetAsset =
          runtime.marketInfraState.assets.find(
            (a) => a.symbol.toUpperCase() === symbolParam.toUpperCase()
          ) ?? runtime.marketInfraState.assets[0];
        const marketState = computeLiveArateSnapshot(runtime, targetAsset.symbol, timeframe);
        const candles = getOrBuildCandles(runtime, targetAsset.symbol, timeframe);
        const { snapshot } = runtime.syncPaperRiskToSystemState();
        const decision = runElevenStepDecisionPipeline({
          marketState,
          candles,
          accountId: 'PAPER-MAIN-001',
          portfolioSnapshotRef: `PORT-${Date.now()}`,
          equityUsd: snapshot.equityUsd,
        });
        runtime.cieeDossiers.unshift(decision.dossier);
        if (runtime.cieeDossiers.length > 60) runtime.cieeDossiers.length = 60;
        return res.json({
          success: true,
          families: CIEE_CONCEPT_FAMILIES,
          latestDecision: decision,
          dossiers: runtime.cieeDossiers.slice(0, 15),
        });
      }

      return res.json({
        success: true,
        families: CIEE_CONCEPT_FAMILIES,
        latestDecision: null,
        dossiers: runtime.cieeDossiers.slice(0, 15),
      });
    }
  );

  app.post(
    '/api/ciee/evaluate',
    runtime.requirePermission('AI_SYNTHESIS') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const symbolRaw = typeof body.symbol === 'string' ? body.symbol.trim() : 'BTC/USD';
      const timeframe = (
        typeof body.timeframe === 'string' ? body.timeframe.trim().toUpperCase() : '1H'
      ) as MarketTimeframe;

      const targetAsset =
        runtime.marketInfraState.assets.find(
          (a) =>
            a.symbol.toUpperCase() === symbolRaw.toUpperCase() ||
            a.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase() ===
              symbolRaw.replace(/[^A-Z0-9]/gi, '').toUpperCase()
        ) ?? runtime.marketInfraState.assets[0];

      const marketState = computeLiveArateSnapshot(runtime, targetAsset.symbol, timeframe);
      const candles = getOrBuildCandles(runtime, targetAsset.symbol, timeframe);
      const { snapshot } = runtime.syncPaperRiskToSystemState();
      const decision = runElevenStepDecisionPipeline({
        marketState,
        candles,
        accountId: typeof body.accountId === 'string' ? body.accountId : 'PAPER-MAIN-001',
        portfolioSnapshotRef: `PORT-${Date.now()}`,
        equityUsd: snapshot.equityUsd,
      });

      runtime.cieeDossiers.unshift(decision.dossier);
      if (runtime.cieeDossiers.length > 60) runtime.cieeDossiers.length = 60;
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'CIEE_11STEP_EVALUATED',
        details: `${targetAsset.symbol} (${timeframe}): action=${decision.finalAction}, detections=${decision.dossier.rawDetections.length}, HTF=${decision.dossier.htfBias.htfMultiplier}x`,
        plane: 'P3_INTELLIGENCE',
      });
      runtime.persistServerState();

      return res.json({
        success: true,
        decision,
        families: CIEE_CONCEPT_FAMILIES,
      });
    }
  );

  // ---------------------------------------------------------------------------
  // GMOS EAT (UTC+3) Schedule & URA Uganda Tax Ledger (JSON / CSV / PDF-1.4)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/ura/ledger',
    runtime.requirePermission('URA_LEDGER_EXPORT') as express.RequestHandler,
    (req, res) => {
      const fxRate = Number(req.query.usdUgxRate ?? 3720);
      const safeRate = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 3720;
      const { positions } = runtime.syncPaperRiskToSystemState();
      const entries = buildUraTaxLedgerFromFills({
        fills: runtime.paperTradingState.fills,
        positions,
        usdUgxRate: safeRate,
        auflcgeEntries: runtime.getAuflcgeEntries(),
      });
      const summary = summarizeUraTaxLedger({ entries, usdUgxRate: safeRate });
      const gmosWindows = [
        evaluateGmosSessionWindow({ assetClass: 'FOREX', symbol: 'EURUSD' }),
        evaluateGmosSessionWindow({ assetClass: 'PRECIOUS_METALS', symbol: 'XAUUSD' }),
        evaluateGmosSessionWindow({ assetClass: 'EQUITIES', symbol: 'SPY' }),
        evaluateGmosSessionWindow({ assetClass: 'CRYPTOCURRENCY', symbol: 'BTCUSD' }),
      ];

      return res.json({
        success: true,
        summary,
        entries,
        gmosNowEat: toEatTimeParts(),
        gmosWindows,
      });
    }
  );

  app.get(
    '/api/ura/export.csv',
    runtime.requirePermission('URA_LEDGER_EXPORT') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const fxRate = Number(req.query.usdUgxRate ?? 3720);
      const safeRate = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 3720;
      const { positions } = runtime.syncPaperRiskToSystemState();
      const entries = buildUraTaxLedgerFromFills({
        fills: runtime.paperTradingState.fills,
        positions,
        usdUgxRate: safeRate,
        auflcgeEntries: runtime.getAuflcgeEntries(),
      });
      const csv = buildUraLedgerCsvString(entries);
      runtime.appendServerAudit({
        actor: `${req.principal!.role} (${req.principal!.email})`,
        action: 'URA_LEDGER_CSV_EXPORTED',
        details: `Exported ${entries.length} URA tax ledger rows (USD/UGX ${safeRate})`,
        plane: 'P2_CONTROL_PLANE',
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="atlas-ura-tax-ledger.csv"');
      return res.send(csv);
    }
  );

  app.get(
    '/api/ura/export.pdf',
    runtime.requirePermission('URA_LEDGER_EXPORT') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const fxRate = Number(req.query.usdUgxRate ?? 3720);
      const safeRate = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 3720;
      const { positions } = runtime.syncPaperRiskToSystemState();
      const entries = buildUraTaxLedgerFromFills({
        fills: runtime.paperTradingState.fills,
        positions,
        usdUgxRate: safeRate,
        auflcgeEntries: runtime.getAuflcgeEntries(),
      });
      const summary = summarizeUraTaxLedger({ entries, usdUgxRate: safeRate });
      const pdfBuf = buildUraLedgerPdfBuffer({
        summary,
        entries,
        ownerEmail: runtime.getMasGovernanceState().masterAdmin.email,
      });
      runtime.appendServerAudit({
        actor: `${req.principal!.role} (${req.principal!.email})`,
        action: 'URA_LEDGER_PDF_EXPORTED',
        details: `Exported PDF-1.4 URA schedule (${entries.length} rows, Tax Year ${summary.taxYearEat})`,
        plane: 'P2_CONTROL_PLANE',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="atlas-ura-tax-ledger.pdf"');
      return res.send(pdfBuf);
    }
  );
}
