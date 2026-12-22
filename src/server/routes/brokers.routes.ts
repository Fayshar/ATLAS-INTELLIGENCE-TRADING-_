import express from 'express';
import { hasPermission, verifyTotpCode } from '../../domain/authSecurity.ts';
import {
  BrokerAdapterId,
  BrokerAdapterSession,
  BrokerDispatchReceipt,
  BrokerRoutingTier,
  ReconciliationItem,
  resolveAdapterIdForSymbol,
} from '../../domain/brokerIntegration.ts';
import { nodeHmacSha1 } from '../../lib/serverAuth.ts';
import {
  APPROVED_BROKER_IDS,
  type ApprovedBrokerProviderId,
  type ProviderValidationCheckResult,
  autoConnectConfiguredBrokers,
  brokerConfigManager,
  getApprovedBrokerPublicConfigs,
  normalizeApprovedProviderId,
  setApprovedProviderEnabledOverride,
  validateApprovedProviderConnection,
  validateEnabledProvidersForRouting,
} from '../../lib/brokerConfigUtility.ts';
import {
  authenticateExternalBroker,
  brokerAdapterRegistry,
  cancelExternalBrokerOrder,
  fetchBrokerAccountSnapshot,
  pollExternalBrokerOrderStatus,
  reconcileExternalBrokerOrders,
} from '../../lib/brokerExecutionAdapters.ts';
import {
  type UgandaBrokerProviderId,
  getUgandaPersonalBrokerStatuses,
  probeUgandaBrokerProvider,
} from '../../lib/ugandaBrokerConnectors.ts';
import {
  type BrokerVaultEnvironment,
  type CustomConnectorRegistrationInput,
  buildCustomConnectorSpec,
  normalizeBrokerConnectorId,
  resolveBrokerCapability,
} from '../../domain/brokerCapabilityRegistry.ts';
import {
  isLiveCredentialStorageAllowed,
  markVaultCredentialVerified,
  revokeBrokerVaultCredential,
  rotateBrokerVaultKeyVersion,
  sealBrokerCredentialsInVault,
} from '../../lib/brokerCredentialVault.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  BROKER_ONBOARDING_CATALOG,
  evaluateBrokerOnboardingReadiness,
} from '../../domain/brokerOnboardingReadiness.ts';

function validateSafeExternalConnectorUrl(rawUrl: unknown, fieldName: string): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error(`INVALID_URL: ${fieldName} is required.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`INVALID_URL: ${fieldName} is not a valid URL.`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'wss:') {
    throw new Error(`UNSAFE_URL_SCHEME: ${fieldName} must use https:// or wss://.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^fc00:|^fd00:|^fe80:/i.test(host)
  ) {
    throw new Error(`RESTRICTED_HOST: ${fieldName} cannot point to loopback, link-local, or private network hosts.`);
  }
  return parsed.toString().replace(/\/$/, '');
}

function buildApprovedConfigSummary() {
  const providers = getApprovedBrokerPublicConfigs();
  const enabledProviders = providers.filter((p) => p.enabled);
  const verifiedCount = enabledProviders.filter((p) => p.verifiedForRouting).length;
  const failedCount = enabledProviders.length - verifiedCount;
  return {
    providers,
    summary: {
      totalApproved: providers.length,
      enabledCount: enabledProviders.length,
      verifiedCount,
      failedCount,
      readyForExternalRouting: enabledProviders.length === 0 || failedCount === 0,
    },
  };
}

export function registerBrokerRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get(
    '/api/brokers/status',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    asyncRoute(async (req, res) => {
      const verifyParam = String(req.query.verify ?? '').toLowerCase() === 'true';
      const verifyAllParam = String(req.query.verifyAll ?? '').toLowerCase() === 'true';
      const autoConnectParam = String(req.query.autoConnect ?? '').toLowerCase() === 'true';
      const forceFresh =
        String(req.query.forceFresh ?? '').toLowerCase() === 'true' || verifyParam || verifyAllParam;

      let validationResults: ProviderValidationCheckResult[] = [];
      let enabledValidation;

      if (verifyAllParam) {
        validationResults = await Promise.all(
          APPROVED_BROKER_IDS.map((id) =>
            brokerConfigManager.validateProviderConnection(id, {
              forceFresh,
              allowPublicPingWhenUnconfigured: true,
            })
          )
        );
        enabledValidation = await brokerConfigManager.validateEnabledProvidersForRouting({
          forceFresh: false,
        });
      } else if (autoConnectParam) {
        const autoSummary = await autoConnectConfiguredBrokers({
          probePublic: true,
          forceFresh,
        });
        enabledValidation = await brokerConfigManager.validateEnabledProvidersForRouting({
          forceFresh: false,
        });
        validationResults =
          autoSummary.results.length > 0 ? autoSummary.results : enabledValidation.results;
      } else {
        enabledValidation = await brokerConfigManager.validateEnabledProvidersForRouting({
          forceFresh,
        });
        validationResults = enabledValidation.results;
      }

      const allProviders = brokerConfigManager.getPublicConfigs();
      const enabledProviders = allProviders.filter((p) => p.enabled);
      const configuredCount = allProviders.filter((p) => p.configured).length;
      const verifiedCount = enabledProviders.filter((p) => p.verifiedForRouting).length;
      const degradedCount = enabledProviders.length - verifiedCount;
      const overallHealth: 'NOMINAL' | 'DEGRADED' | 'PAPER_ONLY' =
        enabledProviders.length === 0
          ? 'PAPER_ONLY'
          : degradedCount === 0 && enabledValidation.allowed
          ? 'NOMINAL'
          : 'DEGRADED';

      const checkedAtIso = new Date().toISOString();

      const archOverview = runtime.getBrokerArchitectureOverview();

      return res.json(
        brokerConfigManager.redactSensitivePayload({
          success: true,
          checkedAtIso,
          lastAutoConnectAtIso: brokerConfigManager.getLastAutoConnectAtIso(),
          overallHealth,
          exnessReadiness: archOverview.exnessReadiness,
          summary: {
            totalApproved: allProviders.length,
            enabledCount: enabledProviders.length,
            configuredCount,
            verifiedCount,
            degradedCount,
            failedProviders: enabledValidation.failedProviders,
            readyForExternalRouting: enabledValidation.allowed,
            liveOrderSubmissionEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
            code: enabledValidation.code,
            blockingReason: enabledValidation.blockingReason,
          },
          enabledProviders,
          allProviders,
          validationResults,
          serverTime: checkedAtIso,
        })
      );
    })
  );

  app.post(
    '/api/brokers/auto-connect',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as { probePublic?: boolean; forceFresh?: boolean };
      const probePublic = body.probePublic !== false;
      const forceFresh = body.forceFresh === true;

      const autoConnect = await autoConnectConfiguredBrokers({
        probePublic,
        forceFresh,
      });
      const enabledValidation = await validateEnabledProvidersForRouting({ forceFresh: false });

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'BROKERS_AUTO_CONNECTED',
        details: `Auto-connected ${autoConnect.verifiedCount}/${autoConnect.configuredCount} configured providers · ${autoConnect.publicReachableCount} public venues reachable · ${autoConnect.errorCount} error(s)`,
        plane: 'P4_EXECUTION',
      });

      const checkedAtIso = new Date().toISOString();
      const allProviders = brokerConfigManager.getPublicConfigs();
      const enabledProviders = allProviders.filter((p) => p.enabled);
      const verifiedCount = enabledProviders.filter((p) => p.verifiedForRouting).length;
      const degradedCount = enabledProviders.length - verifiedCount;
      const overallHealth: 'NOMINAL' | 'DEGRADED' | 'PAPER_ONLY' =
        enabledProviders.length === 0
          ? 'PAPER_ONLY'
          : degradedCount === 0 && enabledValidation.allowed
          ? 'NOMINAL'
          : 'DEGRADED';

      return res.json(
        brokerConfigManager.redactSensitivePayload({
          success: true,
          checkedAtIso,
          lastAutoConnectAtIso: autoConnect.ranAtIso,
          autoConnect,
          overallHealth,
          summary: {
            totalApproved: allProviders.length,
            enabledCount: enabledProviders.length,
            configuredCount: autoConnect.configuredCount,
            verifiedCount,
            degradedCount,
            failedProviders: enabledValidation.failedProviders,
            readyForExternalRouting: enabledValidation.allowed,
            code: enabledValidation.code,
            blockingReason: enabledValidation.blockingReason,
          },
          enabledProviders,
          allProviders,
          validationResults: autoConnect.results,
          auditRecord,
          serverTime: checkedAtIso,
        })
      );
    })
  );

  app.get(
    '/api/brokers/approved-config',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json(
        brokerConfigManager.redactSensitivePayload({
          success: true,
          liveOrderSubmissionEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
          ...buildApprovedConfigSummary(),
          serverTime: new Date().toISOString(),
        })
      );
    }
  );

  app.post(
    '/api/brokers/approved-config/:providerId/toggle',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const normalized = normalizeApprovedProviderId(req.params.providerId);
      if (!normalized) {
        return res.status(404).json({
          success: false,
          error: 'UNKNOWN_APPROVED_PROVIDER',
          reason: `Unknown approved broker adapter: ${String(req.params.providerId)}`,
        });
      }
      const nextEnabled =
        typeof req.body?.enabled === 'boolean' ? (req.body.enabled as boolean) : null;
      setApprovedProviderEnabledOverride(normalized, nextEnabled);

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'APPROVED_BROKER_TOGGLED',
        details: `${normalized}: routingCheck=${nextEnabled === null ? 'ENV_DEFAULT' : nextEnabled ? 'ENABLED' : 'DISABLED'}`,
        plane: 'P4_EXECUTION',
      });

      return res.json({
        success: true,
        ...buildApprovedConfigSummary(),
        auditRecord,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.get(
    '/api/brokers/approved-config/:providerId/account',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    asyncRoute(async (req, res) => {
      const normalized = normalizeApprovedProviderId(req.params.providerId);
      if (!normalized) {
        return res.status(404).json({
          success: false,
          error: 'UNKNOWN_APPROVED_PROVIDER',
          reason: `Unknown approved broker adapter: ${String(req.params.providerId)}`,
        });
      }
      try {
        const account = await fetchBrokerAccountSnapshot(normalized);
        return res.json(
          brokerConfigManager.redactSensitivePayload({
            success: true,
            account,
            serverTime: new Date().toISOString(),
          })
        );
      } catch (err) {
        return res.status(422).json({
          success: false,
          error: 'BROKER_ACCOUNT_SYNC_FAILED',
          reason: brokerConfigManager.redactSecretsFromText(err),
        });
      }
    })
  );

  app.post(
    '/api/brokers/approved-config/:providerId/orders/:externalOrderId/cancel',
    runtime.requirePermission('ORDER_CANCEL') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const normalized = normalizeApprovedProviderId(req.params.providerId);
      if (!normalized) {
        return res.status(404).json({
          success: false,
          error: 'UNKNOWN_APPROVED_PROVIDER',
          reason: `Unknown approved broker adapter: ${String(req.params.providerId)}`,
        });
      }
      const externalOrderId = String(req.params.externalOrderId || '').trim();
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim() : undefined;
      const result = await cancelExternalBrokerOrder({
        providerId: normalized,
        externalOrderId,
        symbol,
      });
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: result.canceled
          ? 'EXTERNAL_BROKER_ORDER_CANCELED'
          : 'EXTERNAL_BROKER_CANCEL_FAILED',
        details: `${normalized} ${externalOrderId}: ${result.reason}`,
        plane: 'P4_EXECUTION',
      });
      if (!result.canceled) {
        return res.status(422).json({
          success: false,
          error: 'EXTERNAL_CANCEL_REJECTED',
          reason: result.reason,
          result,
          auditRecord,
        });
      }
      return res.json({
        success: true,
        result,
        auditRecord,
        serverTime: new Date().toISOString(),
      });
    })
  );

  app.post(
    '/api/brokers/approved-config/:providerId/authenticate',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const normalized = normalizeApprovedProviderId(req.params.providerId);
      if (!normalized) {
        return res.status(404).json({
          success: false,
          error: 'UNKNOWN_APPROVED_PROVIDER',
          reason: `Unknown approved broker adapter: ${String(req.params.providerId)}`,
        });
      }
      const forceFresh = req.body?.forceFresh !== false;
      const allowPublicPingWhenUnconfigured =
        req.body?.allowPublicPingWhenUnconfigured !== false;
      const authResult = await authenticateExternalBroker(normalized, {
        forceFresh,
        allowPublicPingWhenUnconfigured,
      });
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'EXTERNAL_BROKER_AUTHENTICATED',
        details: `${normalized}: authenticated=${authResult.authenticated}, strategy=${authResult.authStrategy}, status=${authResult.connectionStatus}`,
        plane: 'P4_EXECUTION',
      });
      return res.status(authResult.authenticated ? 200 : 422).json(
        brokerConfigManager.redactSensitivePayload({
          success: authResult.authenticated,
          auth: authResult,
          auditRecord,
          serverTime: new Date().toISOString(),
        })
      );
    })
  );

  app.get(
    '/api/brokers/approved-config/:providerId/orders/:externalOrderId/status',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    asyncRoute(async (req, res) => {
      const normalized = normalizeApprovedProviderId(req.params.providerId);
      if (!normalized) {
        return res.status(404).json({
          success: false,
          error: 'UNKNOWN_APPROVED_PROVIDER',
          reason: `Unknown approved broker adapter: ${String(req.params.providerId)}`,
        });
      }
      const externalOrderId = String(req.params.externalOrderId || '').trim();
      if (!externalOrderId) {
        return res.status(400).json({
          success: false,
          error: 'MISSING_EXTERNAL_ORDER_ID',
          reason: 'externalOrderId route parameter is required.',
        });
      }
      const atlasSymbol =
        typeof req.query.symbol === 'string' && req.query.symbol.trim()
          ? req.query.symbol.trim()
          : undefined;
      const clientOrderId =
        typeof req.query.clientOrderId === 'string' && req.query.clientOrderId.trim()
          ? req.query.clientOrderId.trim()
          : undefined;

      const poll = await pollExternalBrokerOrderStatus(normalized, {
        externalOrderId,
        clientOrderId,
        atlasSymbol,
      });
      return res.json(
        brokerConfigManager.redactSensitivePayload({
          success: poll.found,
          poll,
          serverTime: new Date().toISOString(),
        })
      );
    })
  );

  app.post(
    '/api/brokers/approved-config/:providerId/reconcile-orders',
    runtime.requirePermission('BROKER_RECONCILE') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const normalized = normalizeApprovedProviderId(req.params.providerId);
      if (!normalized) {
        return res.status(404).json({
          success: false,
          error: 'UNKNOWN_APPROVED_PROVIDER',
          reason: `Unknown approved broker adapter: ${String(req.params.providerId)}`,
        });
      }
      const rawOrders = Array.isArray(req.body?.orders) ? req.body.orders : [];
      const orders = rawOrders
        .filter((o: unknown): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        .map((o: Record<string, unknown>) => ({
          externalOrderId: String(o.externalOrderId ?? '').trim(),
          clientOrderId: typeof o.clientOrderId === 'string' ? o.clientOrderId.trim() : undefined,
          atlasSymbol: typeof o.atlasSymbol === 'string' ? o.atlasSymbol.trim() : typeof o.symbol === 'string' ? o.symbol.trim() : undefined,
        }))
        .filter((o: { externalOrderId: string }) => o.externalOrderId.length > 0);

      const batch = await reconcileExternalBrokerOrders(normalized, orders);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'EXTERNAL_BROKER_ORDERS_RECONCILED',
        details: `${normalized}: polled=${batch.polledCount}, terminal=${batch.terminalCount}, uncertain=${batch.uncertainCount}`,
        plane: 'P4_EXECUTION',
      });
      return res.json(
        brokerConfigManager.redactSensitivePayload({
          success: true,
          reconciliation: batch,
          descriptorsCount: brokerAdapterRegistry.listDescriptors().length,
          auditRecord,
          serverTime: new Date().toISOString(),
        })
      );
    })
  );

  app.post(
    '/api/brokers/validate-connections',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as {
        providerId?: string;
        providerIds?: string[];
        forceFresh?: boolean;
        validateAll?: boolean;
      };
      const forceFresh = body.forceFresh !== false;

      const requestedIds: ApprovedBrokerProviderId[] = [];
      if (body.providerId) {
        const normalized = normalizeApprovedProviderId(body.providerId);
        if (!normalized) {
          return res.status(404).json({
            success: false,
            error: 'UNKNOWN_APPROVED_PROVIDER',
            reason: `Unknown approved broker adapter: ${body.providerId}`,
          });
        }
        requestedIds.push(normalized);
      } else if (Array.isArray(body.providerIds) && body.providerIds.length > 0) {
        for (const rawId of body.providerIds) {
          const normalized = normalizeApprovedProviderId(rawId);
          if (!normalized) {
            return res.status(400).json({
              success: false,
              error: 'UNKNOWN_APPROVED_PROVIDER',
              reason: `Unknown approved broker adapter in providerIds: ${String(rawId)}`,
            });
          }
          if (!requestedIds.includes(normalized)) requestedIds.push(normalized);
        }
      }

      if (requestedIds.length > 0) {
        const results = await Promise.all(
          requestedIds.map((id) =>
            validateApprovedProviderConnection(id, {
              forceFresh,
              allowPublicPingWhenUnconfigured: true,
            })
          )
        );
        const allVerified = results.every((r) => r.verifiedForRouting);
        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'APPROVED_BROKERS_VALIDATED',
          details: results
            .map((r) => `${r.providerId}:${r.connectionStatus}(${r.latencyMs ?? 0}ms)`)
            .join(' · '),
          plane: 'P4_EXECUTION',
        });
        return res.json({
          success: true,
          allowed: allVerified,
          results,
          ...buildApprovedConfigSummary(),
          auditRecord,
          serverTime: new Date().toISOString(),
        });
      }

      if (body.validateAll) {
        const results = await Promise.all(
          APPROVED_BROKER_IDS.map((id) =>
            validateApprovedProviderConnection(id, {
              forceFresh,
              allowPublicPingWhenUnconfigured: true,
            })
          )
        );
        const enabledCheck = await validateEnabledProvidersForRouting({ forceFresh: false });
        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'APPROVED_BROKERS_VALIDATED',
          details: results
            .map((r) => `${r.providerId}:${r.connectionStatus}`)
            .join(' · '),
          plane: 'P4_EXECUTION',
        });
        return res.json({
          success: true,
          allowed: enabledCheck.allowed,
          code: enabledCheck.code,
          blockingReason: enabledCheck.blockingReason,
          results,
          ...buildApprovedConfigSummary(),
          auditRecord,
          serverTime: new Date().toISOString(),
        });
      }

      const validation = await validateEnabledProvidersForRouting({ forceFresh });
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'APPROVED_BROKERS_VALIDATED',
        details:
          validation.checkedCount === 0
            ? 'No external providers enabled (PAPER_SIM mode).'
            : validation.results
                .map((r) => `${r.providerId}:${r.connectionStatus}(${r.latencyMs ?? 0}ms)`)
                .join(' · '),
        plane: 'P4_EXECUTION',
      });

      return res.json({
        success: true,
        allowed: validation.allowed,
        code: validation.code,
        blockingReason: validation.blockingReason,
        results: validation.results,
        ...buildApprovedConfigSummary(),
        auditRecord,
        serverTime: new Date().toISOString(),
      });
    })
  );

  app.get(
    '/api/brokers/personal-uganda',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        jurisdiction: 'UG',
        accountProfile: 'PERSONAL_LIMITED_CAPITAL',
        providers: getUgandaPersonalBrokerStatuses(),
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/brokers/personal-uganda/:providerId/probe',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const providerId = String(req.params.providerId || '').toUpperCase() as UgandaBrokerProviderId;
      const validIds: UgandaBrokerProviderId[] = [
        'ALPACA',
        'DERIV',
        'BINANCE_GLOBAL',
        'OANDA_GLOBAL',
        'BYBIT',
        'OKX',
        'METAAPI_MT5',
        'IBKR',
        'EXNESS',
      ];
      if (!validIds.includes(providerId)) {
        return res.status(404).json({
          success: false,
          error: 'UNKNOWN_PROVIDER',
          reason: `Unknown personal broker provider: ${providerId}`,
        });
      }

      const provider = await probeUgandaBrokerProvider(providerId);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PERSONAL_BROKER_PROBED',
        details: `${providerId}: state=${provider.connectionState} (${provider.lastLatencyMs ?? 0}ms)`,
        plane: 'P4_EXECUTION',
      });

      return res.json({
        success: true,
        provider,
        providers: getUgandaPersonalBrokerStatuses(),
        auditRecord,
      });
    })
  );

  app.get(
    '/api/brokers/overview',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        ...runtime.getBrokerOverviewPayload(),
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/brokers/:adapterId/configure',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const adapterId = req.params.adapterId as BrokerAdapterId;
      const idx = runtime.brokerIntegrationState.adapters.findIndex(
        (a) => a.adapterId === adapterId
      );
      if (idx === -1) {
        return res
          .status(404)
          .json({ success: false, error: `Unknown broker adapter: ${adapterId}` });
      }

      const current = runtime.brokerIntegrationState.adapters[idx];
      const body = req.body ?? {};
      const validTiers: BrokerRoutingTier[] = [
        'PAPER_SIM',
        'SHADOW_MIRROR',
        'SANDBOX_API',
        'GUARDED_LIVE_GATED',
      ];
      const nextTier: BrokerRoutingTier = validTiers.includes(body.routingTier as BrokerRoutingTier)
        ? (body.routingTier as BrokerRoutingTier)
        : current.routingTier;
      const nextEnabled = typeof body.enabled === 'boolean' ? body.enabled : current.enabled;
      const nextCap =
        Number.isFinite(Number(body.maxOrderNotionalUsd)) &&
        Number(body.maxOrderNotionalUsd) >= 50000
          ? Math.min(25_000_000, Math.round(Number(body.maxOrderNotionalUsd)))
          : current.maxOrderNotionalUsd;
      const nextMfaArmed =
        nextTier === 'GUARDED_LIVE_GATED'
          ? typeof body.mfaArmed === 'boolean'
            ? body.mfaArmed
            : current.mfaArmed
          : false;

      const isLivePromotion = nextTier === 'GUARDED_LIVE_GATED' || nextMfaArmed;
      const requiredPerm = isLivePromotion ? 'BROKER_LIVE_PROMOTE' : 'BROKER_SANDBOX_CONTROL';
      if (!hasPermission(principal.role, requiredPerm)) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          reason: `Role ${principal.roleLabel} cannot configure ${
            isLivePromotion ? 'GUARDED_LIVE_GATED routing' : 'broker adapter routing'
          }.`,
        });
      }

      if (isLivePromotion && process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true') {
        runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'LIVE_PROMOTION_BLOCKED_SAFETY_LOCK',
          details: `Blocked GUARDED_LIVE_GATED promotion on ${adapterId} (ATLAS_LIVE_TRADING_ENABLED !== "true").`,
          plane: 'P4_EXECUTION',
        });
        return res.status(403).json({
          success: false,
          code: 'LIVE_TRADING_DISABLED',
          reason:
            'Live order-submission path is disabled (ATLAS_LIVE_TRADING_ENABLED !== "true"). GUARDED_LIVE_GATED promotion is locked.',
        });
      }

      if (isLivePromotion) {
        if (principal.authProvider === 'atlas_local') {
          const storedUser = runtime.durableStore.authUsers[principal.email];
          const totpCode = typeof body.totpCode === 'string' ? body.totpCode.trim() : '';
          const validInlineTotp = Boolean(
            storedUser?.mfaEnabled &&
              storedUser?.mfaSecret &&
              totpCode &&
              verifyTotpCode(storedUser.mfaSecret, totpCode, nodeHmacSha1)
          );
          if (!storedUser?.mfaEnabled) {
            return res.status(403).json({
              success: false,
              code: 'MFA_ENROLLMENT_REQUIRED',
              reason:
                'Enroll in TOTP Multi-Factor Authentication in Security Settings before arming GUARDED_LIVE_GATED routing.',
            });
          }
          if (!principal.mfaVerified && !validInlineTotp) {
            return res.status(403).json({
              success: false,
              code: 'MFA_CHALLENGE_REQUIRED',
              reason: 'Provide a valid 6-digit TOTP code to arm GUARDED_LIVE_GATED routing.',
            });
          }
        }
      }

      if (nextTier === 'GUARDED_LIVE_GATED') {
        const hasOpenDrift = runtime.brokerIntegrationState.reconciliations.some(
          (r) => r.status === 'OPEN'
        );
        if (runtime.systemState.killSwitchActive) {
          return res.status(409).json({
            success: false,
            code: 'LIVE_PROMOTION_BLOCKED',
            reason: 'Cannot configure GUARDED_LIVE_GATED routing while the Risk Kill Switch is ACTIVE.',
          });
        }
        if (hasOpenDrift || current.uncertainSymbols.length > 0) {
          return res.status(409).json({
            success: false,
            code: 'LIVE_PROMOTION_BLOCKED',
            reason: `Cannot configure GUARDED_LIVE_GATED routing while reconciliation drift or uncertain symbols exist on ${current.venueName}.`,
          });
        }
      }

      let nextStatus = current.sessionStatus;
      if (!nextEnabled) {
        nextStatus = 'DISCONNECTED';
      } else if (current.uncertainSymbols.length > 0) {
        nextStatus = 'RECONCILING';
      } else if (current.sessionStatus === 'DISCONNECTED') {
        nextStatus = current.rateLimitTokens > 0 ? 'CONNECTED' : 'THROTTLED';
      }

      const updated: BrokerAdapterSession = {
        ...current,
        routingTier: nextTier,
        enabled: nextEnabled,
        maxOrderNotionalUsd: nextCap,
        mfaArmed: nextMfaArmed,
        sessionStatus: nextStatus,
        lastHeartbeatIso: new Date().toISOString(),
      };

      runtime.brokerIntegrationState.adapters[idx] = updated;
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'BROKER_ADAPTER_CONFIGURED',
        details: `${adapterId}: tier=${nextTier}, enabled=${nextEnabled}, cap=$${nextCap.toLocaleString()}, mfaArmed=${nextMfaArmed}`,
        plane: 'P4_EXECUTION',
      });
      const brokers = runtime.getBrokerOverviewPayload();
      runtime.broadcastMarketMessage(
        {
          type: 'BROKER_STATE_UPDATE',
          ...brokers,
        },
        'AUTHENTICATED_PRIVATE'
      );

      return res.json({
        success: true,
        adapter: updated,
        brokers,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/brokers/:adapterId/session-action',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const adapterId = req.params.adapterId as BrokerAdapterId;
      const idx = runtime.brokerIntegrationState.adapters.findIndex(
        (a) => a.adapterId === adapterId
      );
      if (idx === -1) {
        return res
          .status(404)
          .json({ success: false, error: `Unknown broker adapter: ${adapterId}` });
      }

      const current = runtime.brokerIntegrationState.adapters[idx];
      const action = typeof req.body?.action === 'string' ? req.body.action : 'HEARTBEAT_PING';
      const nowIso = new Date().toISOString();
      let updated: BrokerAdapterSession = { ...current };

      if (action === 'HEARTBEAT_PING') {
        updated.lastHeartbeatIso = nowIso;
        updated.latencyMs = Number(
          Math.max(1.2, current.latencyMs + (Math.random() - 0.5) * 0.8).toFixed(1)
        );
      } else if (action === 'DRAIN_TOKENS') {
        updated.rateLimitTokens = 0;
        updated.sessionStatus = 'THROTTLED';
      } else if (action === 'REFILL_TOKENS') {
        updated.rateLimitTokens = current.rateLimitCapacity;
        updated.sessionStatus = !current.enabled
          ? 'DISCONNECTED'
          : current.uncertainSymbols.length > 0
          ? 'RECONCILING'
          : 'CONNECTED';
        updated.lastHeartbeatIso = nowIso;
      } else if (action === 'RECONNECT') {
        updated.enabled = true;
        updated.rateLimitTokens = Math.max(
          current.rateLimitTokens,
          Math.round(current.rateLimitCapacity * 0.5)
        );
        updated.sessionStatus = current.uncertainSymbols.length > 0 ? 'RECONCILING' : 'CONNECTED';
        updated.lastHeartbeatIso = nowIso;
      } else if (action === 'DISCONNECT') {
        updated.enabled = false;
        updated.sessionStatus = 'DISCONNECTED';
      } else if (action === 'SIMULATE_TIMEOUT_GUARD') {
        const requestedSymbol =
          typeof req.body?.symbol === 'string' && req.body.symbol.trim()
            ? req.body.symbol.trim()
            : undefined;
        const defaultSymbol =
          runtime.marketInfraState.assets.find(
            (a) => resolveAdapterIdForSymbol(a.symbol) === adapterId
          )?.symbol ?? 'BTC/USD';
        const targetSymbol = requestedSymbol || defaultSymbol;
        const existingLot = runtime.paperTradingState.lots.find((l) => l.symbol === targetSymbol);

        updated.timeoutsCount = current.timeoutsCount + 1;
        updated.sessionStatus = 'RECONCILING';
        updated.mfaArmed = false;
        if (!updated.uncertainSymbols.includes(targetSymbol)) {
          updated.uncertainSymbols = [...updated.uncertainSymbols, targetSymbol];
        }

        const driftItem: ReconciliationItem = {
          id: `REC-TMO-${Date.now().toString().slice(-6)}`,
          adapterId,
          symbol: targetSymbol,
          issueType: 'ORDER_STATE_UNCERTAIN',
          omsQty: existingLot?.quantity ?? 0,
          brokerQty: 0,
          deltaQty: existingLot?.quantity ?? 1,
          status: 'OPEN',
          details: `Timeout waiting for ExecutionReport ACK on ${targetSymbol}; new symbol orders halted until reconciliation.`,
          updatedAt: nowIso,
        };
        runtime.brokerIntegrationState.reconciliations = [
          driftItem,
          ...runtime.brokerIntegrationState.reconciliations,
        ];

        const timeoutReceipt: BrokerDispatchReceipt = {
          receiptId: `RCP-TMO-${Date.now().toString().slice(-6)}`,
          orderId: `ORD-TMO-${Date.now().toString().slice(-5)}`,
          brokerOrderId: `PENDING-DROP-${adapterId.slice(0, 3)}`,
          adapterId,
          venueName: current.venueName,
          routingTier: current.routingTier,
          symbol: targetSymbol,
          side: 'BUY',
          notionalUsd: 0,
          ackLatencyMs: 3000,
          shadowSlippageDeltaBps: null,
          status: 'TIMEOUT_UNCERTAIN',
          timestamp: new Date(nowIso).toLocaleTimeString(),
        };
        runtime.brokerIntegrationState.dispatches = [
          timeoutReceipt,
          ...runtime.brokerIntegrationState.dispatches.slice(0, 39),
        ];
      } else {
        return res
          .status(400)
          .json({ success: false, error: `Unsupported session action: ${action}` });
      }

      runtime.brokerIntegrationState.adapters[idx] = updated;
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: `BROKER_SESSION_${action}`,
        details: `${adapterId}: session action ${action} -> status ${updated.sessionStatus}`,
        plane: 'P4_EXECUTION',
      });
      const brokers = runtime.getBrokerOverviewPayload();
      runtime.broadcastMarketMessage(
        {
          type: 'BROKER_STATE_UPDATE',
          ...brokers,
        },
        'AUTHENTICATED_PRIVATE'
      );

      return res.json({
        success: true,
        action,
        adapter: updated,
        brokers,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/brokers/reconcile',
    runtime.requirePermission('BROKER_RECONCILE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const externalStatement =
        body.externalStatement && typeof body.externalStatement === 'object'
          ? (body.externalStatement as Parameters<typeof runtime.runFullFinancialReconciliation>[0]['externalStatement'])
          : undefined;
      const outcome = runtime.runFullFinancialReconciliation({
        externalStatement,
        actorId: principal.email,
        actorRole: principal.role,
      });

      return res.json({
        success: true,
        ...outcome.brokers,
        reconciliationReport: outcome.report,
        auditRecord: outcome.auditRecord,
        timestamp: new Date().toISOString(),
      });
    }
  );

  // -------------------------------------------------------------------------
  // ATLAS Extensible Broker Architecture: Vault, Capability Registry,
  // Environment Separation & Risk Guardian Pre-Flight Authorization
  // -------------------------------------------------------------------------

  app.get(
    '/api/brokers/architecture',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const overview = runtime.getBrokerArchitectureOverview();
      return res.json(
        brokerConfigManager.redactSensitivePayload({
          success: true,
          ...overview,
          serverTime: new Date().toISOString(),
        })
      );
    }
  );

  app.post(
    '/api/brokers/registry/connectors',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Partial<CustomConnectorRegistrationInput>;
      try {
        const sandboxBaseUrl = validateSafeExternalConnectorUrl(
          body.sandboxBaseUrl,
          'sandboxBaseUrl'
        );
        const liveBaseUrl = validateSafeExternalConnectorUrl(body.liveBaseUrl, 'liveBaseUrl');
        const usfSandboxCheck = runtime.usf.brokerConnectionGuard.validateConnectionRequest({
          providerId: 'CUSTOM',
          endpointUrl: sandboxBaseUrl,
          environment: 'PAPER',
        });
        if (!usfSandboxCheck.allowed) {
          throw new Error(usfSandboxCheck.reasonCode);
        }
        const usfLiveCheck = runtime.usf.brokerConnectionGuard.validateConnectionRequest({
          providerId: 'CUSTOM',
          endpointUrl: liveBaseUrl,
          environment: 'PAPER',
        });
        if (!usfLiveCheck.allowed) {
          throw new Error(usfLiveCheck.reasonCode);
        }
        if (typeof body.displayName !== 'string' || body.displayName.trim().length < 2) {
          return res.status(400).json({
            success: false,
            code: 'INVALID_DISPLAY_NAME',
            error: 'Connector displayName must be at least 2 characters.',
          });
        }
        const spec = buildCustomConnectorSpec(
          {
            connectorId: String(body.connectorId ?? ''),
            displayName: body.displayName,
            protocol: typeof body.protocol === 'string' ? body.protocol : 'REST / WebSocket',
            description: typeof body.description === 'string' ? body.description : undefined,
            supportedAssetClasses: Array.isArray(body.supportedAssetClasses)
              ? body.supportedAssetClasses
              : ['Forex'],
            supportedOrderTypes: Array.isArray(body.supportedOrderTypes)
              ? body.supportedOrderTypes
              : ['MARKET', 'LIMIT'],
            supportsMargin: body.supportsMargin,
            supportsFractionalQty: body.supportsFractionalQty,
            supportsPostOnlyMakerOnly: body.supportsPostOnlyMakerOnly,
            supportsStreamingFeed: body.supportsStreamingFeed,
            supportsAccountSync: body.supportsAccountSync,
            supportsOrderCancel: body.supportsOrderCancel,
            minOrderNotionalUsd: body.minOrderNotionalUsd,
            maxOrderNotionalUsd: body.maxOrderNotionalUsd,
            rateLimitPerMin: body.rateLimitPerMin,
            sandboxBaseUrl,
            liveBaseUrl,
            verificationPath:
              typeof body.verificationPath === 'string' ? body.verificationPath : '/health',
          },
          runtime.customBrokerConnectors
        );
        runtime.customBrokerConnectors.push(spec);
        runtime.persistServerState();
        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'BROKER_CONNECTOR_REGISTERED',
          details: `Registered extensible connector #${spec.integrationOrder} ${spec.connectorId} (${spec.displayName}) · assets=[${spec.supportedAssetClasses.join(', ')}]`,
          plane: 'P2_CONTROL_PLANE',
        });

        return res.status(201).json({
          success: true,
          connector: spec,
          overview: runtime.getBrokerArchitectureOverview(),
          auditRecord,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid connector specification';
        const code = msg.split(':')[0] || 'CONNECTOR_REGISTRATION_FAILED';
        const status = code === 'DUPLICATE_CONNECTOR_ID' ? 409 : 400;
        return res.status(status).json({
          success: false,
          code,
          error: msg,
        });
      }
    }
  );

  app.post(
    '/api/brokers/vault/:connectorId/credentials',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const connectorId = normalizeBrokerConnectorId(req.params.connectorId);
      const spec = connectorId
        ? resolveBrokerCapability(connectorId, runtime.customBrokerConnectors)
        : null;
      if (!connectorId || !spec) {
        return res.status(404).json({
          success: false,
          code: 'UNKNOWN_CONNECTOR',
          error: `Connector '${String(req.params.connectorId)}' is not registered in the Capability Registry.`,
        });
      }

      const body = (req.body ?? {}) as {
        environment?: BrokerVaultEnvironment;
        credentials?: Record<string, unknown>;
      };
      const environment: BrokerVaultEnvironment =
        body.environment === 'LIVE_PRODUCTION' ? 'LIVE_PRODUCTION' : 'SANDBOX_PAPER';

      if (environment === 'LIVE_PRODUCTION') {
        if (!hasPermission(principal.role, 'BROKER_LIVE_PROMOTE')) {
          return res.status(403).json({
            success: false,
            code: 'LIVE_VAULT_FORBIDDEN_ROLE',
            error: `Role ${principal.roleLabel} cannot manage LIVE_PRODUCTION credentials.`,
          });
        }
        if (!isLiveCredentialStorageAllowed()) {
          const auditRecord = runtime.appendServerAudit({
            actor: `${principal.role} (${principal.email})`,
            action: 'LIVE_CREDENTIAL_VAULT_BLOCKED',
            details: `Blocked attempt to seal LIVE_PRODUCTION credentials for ${spec.connectorId}: live credentials intentionally deferred while ATLAS_LIVE_TRADING_ENABLED !== "true".`,
            plane: 'P2_CONTROL_PLANE',
          });
          return res.status(403).json({
            success: false,
            code: 'LIVE_CREDENTIAL_VAULT_LOCKED',
            error: `LIVE_PRODUCTION credentials for ${spec.connectorId} are locked and must NOT be generated or stored while ATLAS_LIVE_TRADING_ENABLED !== "true". Complete Sandbox Vault, Capability Registry, Environment Separation, and Risk Guardian authorization first.`,
            auditRecord,
          });
        }
      }

      try {
        const sealed = sealBrokerCredentialsInVault({
          records: runtime.getBrokerCredentialVault(),
          connectorId: spec.connectorId,
          environment,
          credentials: body.credentials ?? {},
          actor: `${principal.role}:${principal.email}`,
          orgId: principal.orgId,
          customConnectors: runtime.customBrokerConnectors,
        });
        runtime.setBrokerCredentialVault(sealed.records);
        brokerConfigManager.clearCache();
        runtime.persistServerState();

        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'BROKER_VAULT_CREDENTIALS_SEALED',
          details: `Sealed ${environment} credentials for ${spec.connectorId} (${sealed.metadata.keyringScope}, ${sealed.metadata.keyVersion}, hint=${sealed.metadata.maskedHint})`,
          plane: 'P2_CONTROL_PLANE',
        });

        return res.status(201).json(
          brokerConfigManager.redactSensitivePayload({
            success: true,
            metadata: sealed.metadata,
            overview: runtime.getBrokerArchitectureOverview(),
            auditRecord,
          })
        );
      } catch (err) {
        const msg = brokerConfigManager.redactSecretsFromText(
          err instanceof Error ? err.message : 'Vault seal error'
        );
        return res.status(400).json({
          success: false,
          code: msg.split(':')[0] || 'VAULT_SEAL_ERROR',
          error: msg,
        });
      }
    }
  );

  app.post(
    '/api/brokers/vault/:connectorId/rotate',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const connectorId = normalizeBrokerConnectorId(req.params.connectorId);
      if (!connectorId) {
        return res.status(404).json({
          success: false,
          code: 'UNKNOWN_CONNECTOR',
          error: 'Unknown connector ID.',
        });
      }
      const environment: BrokerVaultEnvironment =
        req.body?.environment === 'LIVE_PRODUCTION' ? 'LIVE_PRODUCTION' : 'SANDBOX_PAPER';

      try {
        const rotated = rotateBrokerVaultKeyVersion({
          records: runtime.getBrokerCredentialVault(),
          connectorId,
          environment,
          actor: `${principal.role}:${principal.email}`,
        });
        runtime.setBrokerCredentialVault(rotated.records);
        runtime.persistServerState();
        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'BROKER_VAULT_KEY_ROTATED',
          details: `Rotated DEK/KEK key version for ${connectorId} (${environment}) to ${rotated.metadata.keyVersion}`,
          plane: 'P2_CONTROL_PLANE',
        });
        return res.json(
          brokerConfigManager.redactSensitivePayload({
            success: true,
            metadata: rotated.metadata,
            overview: runtime.getBrokerArchitectureOverview(),
            auditRecord,
          })
        );
      } catch (err) {
        const msg = brokerConfigManager.redactSecretsFromText(
          err instanceof Error ? err.message : 'Key rotation failed'
        );
        const code = msg.split(':')[0] || 'VAULT_ROTATION_FAILED';
        const status = code === 'LIVE_CREDENTIAL_VAULT_LOCKED' ? 403 : 400;
        return res.status(status).json({ success: false, code, error: msg });
      }
    }
  );

  app.delete(
    '/api/brokers/vault/:connectorId/credentials',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const connectorId = normalizeBrokerConnectorId(req.params.connectorId);
      if (!connectorId) {
        return res.status(404).json({
          success: false,
          code: 'UNKNOWN_CONNECTOR',
          error: 'Unknown connector ID.',
        });
      }
      const envQuery = String(req.query.environment ?? req.body?.environment ?? 'SANDBOX_PAPER');
      const environment: BrokerVaultEnvironment =
        envQuery === 'LIVE_PRODUCTION' ? 'LIVE_PRODUCTION' : 'SANDBOX_PAPER';

      const revoked = revokeBrokerVaultCredential({
        records: runtime.getBrokerCredentialVault(),
        connectorId,
        environment,
        actor: `${principal.role}:${principal.email}`,
      });
      runtime.setBrokerCredentialVault(revoked.records);
      brokerConfigManager.clearCache();
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'BROKER_VAULT_CREDENTIALS_REVOKED',
        details: `Revoked and wiped ${revoked.revokedCount} ${environment} vault entry for ${connectorId}`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        revokedCount: revoked.revokedCount,
        overview: runtime.getBrokerArchitectureOverview(),
        auditRecord,
      });
    }
  );

  app.post(
    '/api/brokers/vault/:connectorId/verify-guardian',
    runtime.requirePermission('BROKER_SANDBOX_CONTROL') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const spec = resolveBrokerCapability(
        req.params.connectorId,
        runtime.customBrokerConnectors
      );
      if (!spec) {
        return res.status(404).json({
          success: false,
          code: 'UNKNOWN_CONNECTOR',
          error: `Connector '${String(req.params.connectorId)}' is not registered.`,
        });
      }

      const body = (req.body ?? {}) as {
        environment?: BrokerVaultEnvironment;
        assetClass?: string;
        orderType?: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
        symbol?: string;
        notionalUsd?: number;
        postOnly?: boolean;
      };
      const targetEnvironment: BrokerVaultEnvironment =
        body.environment === 'LIVE_PRODUCTION' ? 'LIVE_PRODUCTION' : 'SANDBOX_PAPER';
      const assetClass = (body.assetClass ||
        spec.supportedAssetClasses[0] ||
        'Forex') as (typeof spec.supportedAssetClasses)[number];
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim()
          ? body.symbol.trim()
          : assetClass === 'Crypto'
          ? 'BTC/USD'
          : assetClass === 'Equities'
          ? 'SPY'
          : assetClass === 'Commodities'
          ? 'XAU/USD'
          : 'EUR/USD';
      const asset = runtime.marketInfraState.assets.find((a) => a.symbol === symbol);
      const refPrice = asset?.price ?? (symbol === 'BTC/USD' ? 88000 : 1.085);
      const notionalUsd =
        typeof body.notionalUsd === 'number' && Number.isFinite(body.notionalUsd) && body.notionalUsd > 0
          ? body.notionalUsd
          : 500;
      const quantity = Number((notionalUsd / refPrice).toFixed(6));
      const { snapshot } = runtime.syncPaperRiskToSystemState();

      const decision = runtime.authorizeRiskPipeline({
        orgId: principal.orgId,
        actorId: principal.uid,
        actorRole: principal.role,
        actorHasExecutePermission: hasPermission(principal.role, 'ORDER_EXECUTE'),
        symbol,
        side: 'BUY',
        orderType: body.orderType ?? spec.supportedOrderTypes[0] ?? 'LIMIT',
        quantity,
        price: refPrice,
        executionMode: targetEnvironment === 'LIVE_PRODUCTION' ? 'LIVE' : 'PAPER',
        portfolioSnapshot: snapshot,
        limits: runtime.paperTradingState.limits,
        existingPositionQty: 0,
        connectorCapability: spec,
        targetEnvironment,
        liveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
        assetClass,
        postOnly: body.postOnly ?? spec.riskGuardianPolicy.makerOnlyRecommendedOrRequired,
      });

      if (decision.authorized) {
        runtime.setBrokerCredentialVault(
          markVaultCredentialVerified(
            runtime.getBrokerCredentialVault(),
            spec.connectorId,
            targetEnvironment
          )
        );
        runtime.persistServerState();
      }

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: decision.authorized
          ? 'BROKER_RISK_GUARDIAN_PREFLIGHT_GRANTED'
          : 'BROKER_RISK_GUARDIAN_PREFLIGHT_REJECTED',
        details: `${spec.connectorId} (${targetEnvironment}, ${assetClass}) Risk Guardian pre-flight -> ${decision.grantState}: ${decision.reason}`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json(
        brokerConfigManager.redactSensitivePayload({
          success: true,
          connectorId: spec.connectorId,
          targetEnvironment,
          authorized: decision.authorized,
          grantState: decision.grantState,
          failedStep: decision.failedStep ?? null,
          reason: decision.reason,
          steps: decision.steps,
          authorizationPreview: decision.authorization
            ? {
                authorizationId: decision.authorization.authorizationId,
                keyId: decision.authorization.keyId,
                signatureAlg: decision.authorization.signatureAlg,
                expiresAtMs: decision.authorization.expiresAtMs,
              }
            : null,
          overview: runtime.getBrokerArchitectureOverview(),
          auditRecord,
        })
      );
    }
  );

  app.get(
    '/api/brokers/readiness',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const presentKeys: Record<string, boolean> = {};
      const disabledKeys: Record<string, boolean> = {};
      const modeValues: Record<string, string | undefined> = {};

      for (const spec of BROKER_ONBOARDING_CATALOG) {
        for (const key of spec.requiredEnvKeys) {
          presentKeys[key] = Boolean(process.env[key] && process.env[key]!.trim().length > 0);
        }
        if (spec.enabledEnvKey) {
          disabledKeys[spec.enabledEnvKey] =
            String(process.env[spec.enabledEnvKey] ?? '').trim().toLowerCase() === 'false';
        }
        if (spec.modeEnvKey) {
          modeValues[spec.modeEnvKey] = process.env[spec.modeEnvKey];
        }
      }

      const readiness = evaluateBrokerOnboardingReadiness({
        presentKeys,
        disabledKeys,
        modeValues,
        liveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      });

      return res.json({
        success: true,
        ...readiness,
        serverTime: new Date().toISOString(),
      });
    }
  );
}
