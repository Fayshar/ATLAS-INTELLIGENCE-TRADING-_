import { WebSocket } from 'ws';
import type { Candle, Order } from '../../types/atlas.ts';
import { runAnalyticalMcdePipeline } from '../../../ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';
import type { McdeDecompositionSnapshot } from '../../domain/mcdeEngine.ts';
import {
  type RiskAuthorizationPipelineInput,
  type ShortLivedAuthorizationToken,
  evaluateRiskAuthorizationPipeline,
  revokeAuthorizationToken,
  verifyAndConsumeAuthorizationToken,
} from '../../domain/riskAuthorization.ts';
import {
  type KillSwitchFsmSnapshot,
  beginKillSwitchRecoveryFsm,
  completeKillSwitchRecoveryFsm,
  triggerKillSwitchFsm,
} from '../../domain/killSwitchFsm.ts';
import type { ConfiguredMacroEvent } from '../../domain/mccTelemetry.ts';
import { buildEventRiskWindowFromMacroEvent } from '../../domain/fundamentalEvents.ts';
import type { FundamentalEventRiskWindowV1 } from '../../domain/contracts.ts';
import type {
  ExecutionGatewayVerifier,
  RiskGuardianSigner,
  SigningScope,
} from '../../lib/riskSigningAuthority.ts';
import type { AuthenticatedPrincipal, AuthStateAccessors } from '../../lib/serverAuth.ts';
import { createUnifiedSecurityFirewall } from '../../security/firewall/index.ts';

export interface RiskAndKillSwitchOpsContext {
  authAccessors: AuthStateAccessors;
  runtimeDataDir: string;
  riskSigner: RiskGuardianSigner;
  liveRiskSigner: RiskGuardianSigner;
  executionVerifier: ExecutionGatewayVerifier;
  getKillSwitchFsm: () => KillSwitchFsmSnapshot;
  setKillSwitchFsm: (next: KillSwitchFsmSnapshot) => void;
  systemState: {
    killSwitchActive: boolean;
    circuitBreakerActive: boolean;
    circuitBreakerTriggeredAt: string | null;
  };
  paperTradingState: {
    workingOrders: Order[];
  };
  marketInfraState: {
    candlesCache: Map<string, Candle[]>;
  };
  mcdeSnapshotsBySymbol: Record<string, McdeDecompositionSnapshot>;
  issuedAuthorizationsMap: Map<string, ShortLivedAuthorizationToken>;
  configuredMacroEvents: ConfiguredMacroEvent[];
  fundamentalStore: {
    getEventWindows: () => FundamentalEventRiskWindowV1[];
  };
  wsClients: Set<WebSocket>;
  wsClientAuth: WeakMap<WebSocket, AuthenticatedPrincipal>;
  persistServerState: () => void;
  appendServerAudit: (input: any) => any;
  recordEventAndOutbox: (...args: any[]) => any;
  syncPaperRiskToSystemState: () => any;
  getBrokerOverviewPayload: () => any;
}

export function createRiskAndKillSwitchOps(ctx: RiskAndKillSwitchOpsContext) {
  const {
    authAccessors,
    runtimeDataDir,
    riskSigner,
    liveRiskSigner,
    executionVerifier,
    systemState,
    paperTradingState,
    marketInfraState,
    mcdeSnapshotsBySymbol,
    issuedAuthorizationsMap,
    configuredMacroEvents,
    fundamentalStore,
    wsClients,
    wsClientAuth,
    persistServerState,
    appendServerAudit,
    recordEventAndOutbox,
    syncPaperRiskToSystemState,
    getBrokerOverviewPayload,
  } = ctx;

  const usf = createUnifiedSecurityFirewall({
    authAccessors,
    auditSink: (entry) => appendServerAudit(entry),
    storageBaseDir: runtimeDataDir,
    onRevokeActorSessions: (actorEmail) => {
      for (const sock of Array.from(wsClients)) {
        const p = wsClientAuth.get(sock);
        if (p && p.email.toLowerCase() === actorEmail.toLowerCase()) {
          try {
            sock.close(4001, 'SESSION_QUARANTINED');
          } catch {
            // Ignore socket close error
          }
          wsClients.delete(sock);
          wsClientAuth.delete(sock);
        }
      }
    },
  });

  function authorizeRiskPipeline(
    input: Omit<RiskAuthorizationPipelineInput, 'signer' | 'nonce' | 'killSwitchActive'> & {
      killSwitchActive?: boolean;
    }
  ) {
    let resolvedMcdeEnvelope = input.mcdeEnvelope;
    if (resolvedMcdeEnvelope === undefined) {
      const tf = input.timeframe ?? '15M';
      const cachedCandles =
        marketInfraState.candlesCache.get(`${input.symbol}::${tf}`) ??
        marketInfraState.candlesCache.get(`${input.symbol}::15M`) ??
        marketInfraState.candlesCache.get(`${input.symbol}::1H`);
      if (cachedCandles && cachedCandles.length >= 3) {
        const mcdeReport = runAnalyticalMcdePipeline(cachedCandles, {
          symbol: input.symbol,
          timeframe: tf,
        });
        mcdeSnapshotsBySymbol[input.symbol] = mcdeReport.baseSnapshot;
        resolvedMcdeEnvelope = mcdeReport.riskGuardianEnvelope;
      } else if (mcdeSnapshotsBySymbol[input.symbol]) {
        resolvedMcdeEnvelope = mcdeSnapshotsBySymbol[input.symbol].riskGuardianEnvelope;
      }
    }

    const combinedEventWindows: FundamentalEventRiskWindowV1[] =
      input.activeEventWindows !== undefined
        ? [...input.activeEventWindows]
        : [
            ...fundamentalStore.getEventWindows(),
            ...configuredMacroEvents.map((ev) => buildEventRiskWindowFromMacroEvent(ev)),
          ];

    const livePaperState = syncPaperRiskToSystemState();

    return evaluateRiskAuthorizationPipeline({
      ...input,
      openPositions: input.openPositions ?? livePaperState.positions,
      maxFactorClusterPct: input.maxFactorClusterPct ?? 55,
      maxDrawdownPct: input.maxDrawdownPct ?? 4.5,
      mcdeEnvelope: resolvedMcdeEnvelope,
      activeEventWindows: combinedEventWindows,
      liveTradingEnabled:
        input.liveTradingEnabled ?? process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      killSwitchActive:
        input.killSwitchActive ??
        (ctx.getKillSwitchFsm().state !== 'ARMED' || systemState.killSwitchActive),
      nonce:
        input.targetEnvironment === 'LIVE_PRODUCTION'
          ? liveRiskSigner.issueNonce()
          : riskSigner.issueNonce(),
      signer: (fields) =>
        input.targetEnvironment === 'LIVE_PRODUCTION'
          ? liveRiskSigner.sign(fields)
          : riskSigner.sign(fields),
    });
  }

  function verifyAndConsumeRiskToken(params: {
    token: ShortLivedAuthorizationToken;
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    actorId?: string;
    price?: number;
    maxPriceDriftPct?: number;
    killSwitchActive?: boolean;
    nowMs?: number;
    requireAsymmetricSig?: boolean;
    expectedScope?: SigningScope;
  }) {
    return verifyAndConsumeAuthorizationToken({
      ...params,
      killSwitchActive:
        params.killSwitchActive ??
        (ctx.getKillSwitchFsm().state !== 'ARMED' || systemState.killSwitchActive),
      requireAsymmetricSig: params.requireAsymmetricSig ?? true,
      verifier: (fields, sig) =>
        executionVerifier.verifySignature(fields, sig, {
          keyId: params.token.keyId,
          expectedScope: params.expectedScope ?? 'PAPER_RESEARCH',
        }),
      isNonceUsed: (nonce) => executionVerifier.isNonceUsed(nonce),
      onConsumeNonce: (nonce) => {
        executionVerifier.consumeNonce(nonce);
      },
    });
  }

  function rotateRiskKey(scope: SigningScope) {
    const signer = scope === 'LIVE_PRODUCTION' ? liveRiskSigner : riskSigner;
    const rotated = signer.rotateKey();
    executionVerifier.registerPublicKey({
      keyId: rotated.keyId,
      publicKeyPem: rotated.publicKeyPem,
      scope,
      retirePriorActiveInScope: true,
    });
    return rotated;
  }

  function triggerKillSwitchSafely(params: {
    actor: string;
    reason: string;
    nowIso?: string;
  }) {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const preservedWorkingOrderIds = paperTradingState.workingOrders.map((o) => o.id);
    const revokedAuthorizationIds: string[] = [];

    for (const token of issuedAuthorizationsMap.values()) {
      if (token.grantState === 'GRANTED' && revokeAuthorizationToken(token, params.reason, nowIso)) {
        revokedAuthorizationIds.push(token.authorizationId);
      }
    }

    const nextFsm = triggerKillSwitchFsm(ctx.getKillSwitchFsm(), {
      actor: params.actor,
      reason: params.reason,
      nowIso,
      existingWorkingOrderIds: preservedWorkingOrderIds,
      activeUnconsumedAuthIds: revokedAuthorizationIds,
    });
    ctx.setKillSwitchFsm(nextFsm);

    systemState.killSwitchActive = true;
    systemState.circuitBreakerActive = true;
    systemState.circuitBreakerTriggeredAt = nextFsm.triggeredAtIso ?? nowIso;

    recordEventAndOutbox('KILL_SWITCH_TRIGGERED', 'RISK_CONTROL', 'GLOBAL', {
      actor: params.actor,
      reason: params.reason,
      preservedWorkingOrderCount: preservedWorkingOrderIds.length,
      revokedAuthorizationsCount: revokedAuthorizationIds.length,
      killSwitchState: nextFsm.state,
    });

    persistServerState();
    return {
      killSwitchFsm: nextFsm,
      preservedWorkingOrderIds,
      revokedAuthorizationIds,
    };
  }

  function beginKillSwitchRecoverySafely(params: {
    actor: string;
    reason: string;
    nowIso?: string;
  }) {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const brokers = getBrokerOverviewPayload();
    const reconciliationVerified =
      brokers.summary.openDriftCount === 0 && brokers.summary.uncertainSymbolsCount === 0;
    const transition = beginKillSwitchRecoveryFsm(ctx.getKillSwitchFsm(), {
      actor: params.actor,
      reason: params.reason,
      reconciliationVerified,
      nowIso,
    });
    if (transition.ok) {
      ctx.setKillSwitchFsm(transition.snapshot);
      persistServerState();
    }
    return {
      ...transition,
      reconciliationSummary: {
        openDriftCount: brokers.summary.openDriftCount,
        uncertainSymbolsCount: brokers.summary.uncertainSymbolsCount,
        reconciliationVerified,
      },
    };
  }

  function completeKillSwitchRecoverySafely(params: {
    actor: string;
    reason: string;
    mfaVerified: boolean;
    nowIso?: string;
  }) {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const brokers = getBrokerOverviewPayload();
    const reconciliationVerified =
      brokers.summary.openDriftCount === 0 && brokers.summary.uncertainSymbolsCount === 0;
    const transition = completeKillSwitchRecoveryFsm(ctx.getKillSwitchFsm(), {
      actor: params.actor,
      reason: params.reason,
      mfaVerified: params.mfaVerified,
      reconciliationVerified,
      openDriftCount: brokers.summary.openDriftCount,
      uncertainSymbolsCount: brokers.summary.uncertainSymbolsCount,
      nowIso,
    });
    if (transition.ok) {
      ctx.setKillSwitchFsm(transition.snapshot);
      systemState.killSwitchActive = false;
      systemState.circuitBreakerActive = false;
      systemState.circuitBreakerTriggeredAt = null;
      recordEventAndOutbox('KILL_SWITCH_RESET', 'RISK_CONTROL', 'GLOBAL', {
        actor: params.actor,
        reason: params.reason,
        killSwitchState: transition.snapshot.state,
      });
      persistServerState();
    }
    return transition;
  }

  return {
    usf,
    authorizeRiskPipeline,
    verifyAndConsumeRiskToken,
    rotateRiskKey,
    triggerKillSwitchSafely,
    beginKillSwitchRecoverySafely,
    completeKillSwitchRecoverySafely,
  };
}
