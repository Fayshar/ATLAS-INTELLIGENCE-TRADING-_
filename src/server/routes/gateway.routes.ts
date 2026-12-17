import crypto from 'crypto';
import express from 'express';
import {
  type AtlasPermission,
  CANONICAL_SPEC_ROLES,
  type OperatorRole,
  PERMISSION_MATRIX,
  ROLE_DISPLAY_LABELS,
  enforceSeparationOfDuties,
  hasPermission,
  validateTenantScope,
} from '../../domain/authSecurity.ts';
import {
  type AuthenticatedPrincipal,
  verifyStepUpMfaForPrincipal,
} from '../../lib/serverAuth.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import { NetworkFirewall } from '../../security/firewall/perimeter/NetworkFirewall.ts';

const gatewayNetworkFirewall = new NetworkFirewall();

export interface GatewayRoutePolicySpec {
  routeKey: string;
  upstream: 'FASTAPI_LOCAL' | 'CONTROL_PLANE';
  upstreamPath: string;
  allowedMethods: readonly string[];
  requiredPermission: AtlasPermission;
  requiresStepUpMfa: boolean;
  description: string;
}

export const CONTROL_PLANE_GATEWAY_POLICIES: readonly GatewayRoutePolicySpec[] = [
  {
    routeKey: 'system/telemetry',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/system/telemetry',
    allowedMethods: ['GET'],
    requiredPermission: 'PORTFOLIO_READ',
    requiresStepUpMfa: false,
    description: 'Read 7-plane runtime telemetry and health summary',
  },
  {
    routeKey: 'audit/ledger',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/audit/ledger',
    allowedMethods: ['GET'],
    requiredPermission: 'AUDIT_READ',
    requiresStepUpMfa: false,
    description: 'Read tamper-evident SHA-256 audit ledger',
  },
  {
    routeKey: 'risk/kill-switch',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/risk/kill-switch',
    allowedMethods: ['POST'],
    requiredPermission: 'RISK_KILL_SWITCH_TRIGGER',
    requiresStepUpMfa: false,
    description: 'Trigger emergency trading halt kill switch',
  },
  {
    routeKey: 'risk/kill-switch/reset',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/risk/kill-switch/reset',
    allowedMethods: ['POST'],
    requiredPermission: 'RISK_KILL_SWITCH_RESET',
    requiresStepUpMfa: true,
    description: 'Clear kill switch halt with dual-gate TOTP MFA verification',
  },
  {
    routeKey: 'risk/limits',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/risk/limits',
    allowedMethods: ['GET', 'POST'],
    requiredPermission: 'RISK_LIMITS_WRITE',
    requiresStepUpMfa: false,
    description: 'Read or update pre-trade Risk Guardian limits',
  },
  {
    routeKey: 'risk/stress-test',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/risk/stress-test',
    allowedMethods: ['POST'],
    requiredPermission: 'RISK_STRESS_TEST',
    requiresStepUpMfa: false,
    description: 'Run non-destructive pre-trade portfolio stress scenario',
  },
  {
    routeKey: 'paper/orders',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/paper/orders',
    allowedMethods: ['GET', 'POST'],
    requiredPermission: 'ORDER_EXECUTE',
    requiresStepUpMfa: false,
    description: 'Inspect or submit Risk Guardian validated paper orders',
  },
  {
    routeKey: 'mas/overview',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/mas/overview',
    allowedMethods: ['GET'],
    requiredPermission: 'MAS_GOVERNANCE_READ',
    requiresStepUpMfa: false,
    description: 'Inspect MAS autonomy ladder and maker-checker governance queue',
  },
  {
    routeKey: 'mas/autonomy',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/mas/autonomy',
    allowedMethods: ['POST'],
    requiredPermission: 'MAS_AUTONOMY_PROMOTE',
    requiresStepUpMfa: true,
    description: 'Update MAS autonomy tier (Paper/Shadow cap enforced)',
  },
  {
    routeKey: 'mas/actions',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/mas/actions',
    allowedMethods: ['POST'],
    requiredPermission: 'MAS_POLICY_WRITE',
    requiresStepUpMfa: true,
    description: 'Propose maker-checker administrative action',
  },
  {
    routeKey: 'brokers/health',
    upstream: 'CONTROL_PLANE',
    upstreamPath: '/api/brokers/health',
    allowedMethods: ['GET'],
    requiredPermission: 'BROKER_RECONCILE',
    requiresStepUpMfa: false,
    description: 'Read broker adapter health and reconciliation state',
  },
  {
    routeKey: 'intel/registry',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/intel/registry',
    allowedMethods: ['GET', 'POST'],
    requiredPermission: 'MARKET_QUALITY_CONFIG',
    requiresStepUpMfa: false,
    description: 'List or register instruments in quant intelligence registry',
  },
  {
    routeKey: 'intel/cross-market',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/intel/cross-market',
    allowedMethods: ['GET'],
    requiredPermission: 'PORTFOLIO_READ',
    requiresStepUpMfa: false,
    description: 'Read regime-conditioned cross-market lead-lag analytics',
  },
  {
    routeKey: 'intel/validate',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/intel/validate',
    allowedMethods: ['POST'],
    requiredPermission: 'QUANT_CALIBRATE',
    requiresStepUpMfa: false,
    description: 'Execute DSR/Brier out-of-sample strategy validation',
  },
  {
    routeKey: 'intel/discovery/propose',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/intel/discovery/propose',
    allowedMethods: ['POST'],
    requiredPermission: 'STRATEGY_BACKTEST',
    requiresStepUpMfa: false,
    description: 'Propose shadow strategy candidate for Guardian review',
  },
  {
    routeKey: 'intel/proposals',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/intel/proposals',
    allowedMethods: ['GET'],
    requiredPermission: 'PORTFOLIO_READ',
    requiresStepUpMfa: false,
    description: 'List pending and reviewed shadow promotion proposals',
  },
  {
    routeKey: 'data-plane/health',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/data-plane/health',
    allowedMethods: ['GET'],
    requiredPermission: 'PORTFOLIO_READ',
    requiresStepUpMfa: false,
    description: 'Inspect Redis streams and TimescaleDB ingestion health',
  },
  {
    routeKey: 'data-plane/ingest/ticks',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/data-plane/ingest/ticks',
    allowedMethods: ['POST'],
    requiredPermission: 'MARKET_QUALITY_CONFIG',
    requiresStepUpMfa: false,
    description: 'Ingest normalized ticks through MarketDataNormalizerGate',
  },
  {
    routeKey: 'data-plane/ingest/bars',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/data-plane/ingest/bars',
    allowedMethods: ['POST'],
    requiredPermission: 'MARKET_QUALITY_CONFIG',
    requiresStepUpMfa: false,
    description: 'Ingest closed OHLCV bars into Redis & TimescaleDB',
  },
  {
    routeKey: 'data-plane/poll-external',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/data-plane/poll-external',
    allowedMethods: ['POST'],
    requiredPermission: 'MARKET_QUALITY_CONFIG',
    requiresStepUpMfa: false,
    description: 'Poll external crypto/FX/equity feeds into data plane',
  },
  {
    routeKey: 'control-plane/status',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/control-plane/status',
    allowedMethods: ['GET'],
    requiredPermission: 'PORTFOLIO_READ',
    requiresStepUpMfa: false,
    description: 'Read Control Plane Saga Orchestrator and Internal Event Bus status',
  },
  {
    routeKey: 'control-plane/sagas/execute',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/control-plane/sagas/execute',
    allowedMethods: ['POST'],
    requiredPermission: 'AACI_OPERATE',
    requiresStepUpMfa: false,
    description: 'Execute registered Control Plane Saga workflow with rollback support',
  },
  {
    routeKey: 'control-plane/events',
    upstream: 'FASTAPI_LOCAL',
    upstreamPath: '/api/control-plane/events',
    allowedMethods: ['GET'],
    requiredPermission: 'PORTFOLIO_READ',
    requiresStepUpMfa: false,
    description: 'Inspect hash-chained Internal Event Bus envelopes',
  },
];

const POLICY_BY_ROUTE_KEY = new Map<string, GatewayRoutePolicySpec>(
  CONTROL_PLANE_GATEWAY_POLICIES.map((p) => [p.routeKey, p])
);

const SAFE_ROUTE_KEY_RE = /^[a-z0-9][a-z0-9\-/]{1,96}$/;

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function signGatewayAssertion(params: {
  principal: AuthenticatedPrincipal;
  secret: string;
  routeKey: string;
  ttlSec?: number;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(5, Math.min(params.ttlSec ?? 60, 180));
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(
    JSON.stringify({
      kind: 'gateway_assertion',
      sub: params.principal.uid,
      orgId: params.principal.orgId,
      email: params.principal.email,
      displayName: params.principal.displayName,
      role: params.principal.role,
      emailVerified: params.principal.emailVerified,
      mfaEnabled: params.principal.mfaEnabled,
      mfaVerified: params.principal.mfaVerified,
      authProvider: params.principal.authProvider,
      routeKey: params.routeKey,
      jti: `gwa-${crypto.randomBytes(8).toString('hex')}`,
      iat: nowSec,
      exp: nowSec + ttl,
    })
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', params.secret).update(signingInput).digest()
  );
  return `${signingInput}.${sig}`;
}

export function validateSafeGatewayRouteKey(rawKey: string): string | null {
  const cleaned = rawKey.trim().replace(/^\/+|\/+$/g, '');
  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    cleaned.includes('..') ||
    cleaned.includes('\\') ||
    cleaned.includes('//') ||
    cleaned.includes('@') ||
    cleaned.includes('://') ||
    lower.includes('%2e') ||
    lower.includes('%2f') ||
    lower.includes('%5c') ||
    !SAFE_ROUTE_KEY_RE.test(cleaned)
  ) {
    return null;
  }
  return cleaned;
}

function resolveValidatedFastApiBaseUrl(): string | null {
  const raw = (process.env.FASTAPI_BASE_URL || 'http://127.0.0.1:8000').trim();
  const check = gatewayNetworkFirewall.validateOutboundUrl(raw, {
    allowConfiguredSidecarLoopback: true,
    requireHttps: true,
  });
  return check.allowed ? check.normalizedUrl ?? null : null;
}

async function probeFastApiSidecar(): Promise<{
  reachable: boolean;
  gatewayActive: boolean;
}> {
  const hasExplicitFastApi = Boolean(process.env.FASTAPI_BASE_URL?.trim());
  const isCloudStandalone =
    (Boolean(process.env.K_SERVICE) || process.env.ATLAS_CLOUD_STANDALONE === 'true') &&
    !hasExplicitFastApi;
  if (isCloudStandalone) {
    return { reachable: false, gatewayActive: false };
  }
  const baseUrl = resolveValidatedFastApiBaseUrl();
  if (!baseUrl) return { reachable: false, gatewayActive: false };
  try {
    const res = await fetch(`${baseUrl}/api/health`, {
      signal: AbortSignal.timeout(1000),
    });
    if (!res.ok) return { reachable: false, gatewayActive: false };
    const body = (await res.json()) as { gatewayActive?: boolean };
    return {
      reachable: true,
      gatewayActive: Boolean(body?.gatewayActive ?? true),
    };
  } catch {
    return { reachable: false, gatewayActive: false };
  }
}

function hydrateBodyTotpFromHeader(req: express.Request): void {
  const headerCode = req.header('x-atlas-mfa-code');
  if (!headerCode || !headerCode.trim()) return;
  if (!req.body || typeof req.body !== 'object') {
    req.body = {};
  }
  const body = req.body as Record<string, unknown>;
  if (typeof body.totpCode !== 'string' && typeof body.mfaCode !== 'string') {
    body.totpCode = headerCode.trim();
  }
}

export function registerGatewayRoutes(app: express.Express, runtime: AtlasRuntime) {
  const gatewayMetrics = {
    authorizedDispatches: 0,
    deniedRbacCount: 0,
    deniedMfaCount: 0,
    blockedUnsafeRouteCount: 0,
  };

  const getGatewaySecret = () =>
    process.env.ATLAS_GATEWAY_SHARED_SECRET?.trim() || runtime.authAccessors.getSigningSecret();

  // GET /api/gateway/status
  app.get(
    '/api/gateway/status',
    runtime.requireAuth as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const probe = await probeFastApiSidecar();
      const roleMatrixSummary = ([...CANONICAL_SPEC_ROLES, 'RISK_OFFICER', 'QUANT_ANALYST'] as OperatorRole[]).map(
        (role) => ({
          role,
          label: ROLE_DISPLAY_LABELS[role],
          permissionCount: PERMISSION_MATRIX[role].length,
          canExecuteOrders: hasPermission(role, 'ORDER_EXECUTE'),
          canResetKillSwitch: hasPermission(role, 'RISK_KILL_SWITCH_RESET'),
          canApproveProposals: hasPermission(role, 'AACI_APPROVE'),
          canManageUsers: hasPermission(role, 'ADMIN_USER_MANAGEMENT'),
        })
      );

      return res.json({
        success: true,
        gatewayMode: probe.reachable ? 'FASTAPI_GATEWAY_SIDECAR' : 'CLOUD_STANDALONE_CONTROL_PLANE',
        fastApiSidecarReachable: probe.reachable,
        fastApiGatewayActive: probe.gatewayActive,
        liveOrderSubmissionEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
        caller: {
          uid: principal.uid,
          orgId: principal.orgId,
          email: principal.email,
          displayName: principal.displayName,
          role: principal.role,
          roleLabel: principal.roleLabel,
          mfaEnabled: principal.mfaEnabled,
          mfaVerified: principal.mfaVerified,
          authProvider: principal.authProvider,
          permissionsCount: principal.permissions.length,
        },
        securityControls: {
          authAlgorithm: 'HS256 + scrypt (N=16384) / Firebase RS256',
          mfaStandard: 'RFC 6238 TOTP (30s / ±1 step + 8 single-use recovery codes)',
          gatewayAssertion: 'HMAC-SHA256 signed X-Atlas-Gateway-Assertion (60s TTL)',
          ssrfProtection: 'Strict allowlisted route policy registry + traversal blocker',
          csrfProtection: 'Same-origin verification + X-Requested-With: ATLAS-SPA',
          separationOfDuties: 'Creator != Approver dual-control gate on promotions & governance',
        },
        metrics: { ...gatewayMetrics },
        usfSecurityState: runtime.usf.recoveryController.getState(),
        usfPolicyVersion: runtime.usf.policyVersionManager.getSnapshot().version,
        roleMatrixSummary,
        routes: CONTROL_PLANE_GATEWAY_POLICIES,
        timestamp: new Date().toISOString(),
      });
    })
  );

  // POST /api/gateway/authorize
  app.post(
    '/api/gateway/authorize',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      hydrateBodyTotpFromHeader(req);
      const body = (req.body ?? {}) as {
        routeKey?: string;
        permission?: AtlasPermission;
        creatorId?: string;
        resourceOrgId?: string;
      };

      let requiredPermission: AtlasPermission | undefined = body.permission;
      let requiresStepUpMfa = false;
      let matchedPolicy: GatewayRoutePolicySpec | null = null;

      if (typeof body.routeKey === 'string' && body.routeKey.trim()) {
        const safeKey = validateSafeGatewayRouteKey(body.routeKey);
        if (!safeKey) {
          gatewayMetrics.blockedUnsafeRouteCount += 1;
          return res.status(403).json({
            success: false,
            error: 'UNSAFE_GATEWAY_ROUTE',
            reason: 'Path traversal, schemes, or invalid characters blocked.',
          });
        }
        const policy = POLICY_BY_ROUTE_KEY.get(safeKey);
        if (!policy) {
          return res.status(404).json({
            success: false,
            error: 'GATEWAY_ROUTE_NOT_ALLOWLISTED',
            reason: `Route '${safeKey}' is not registered in the gateway policy catalog.`,
          });
        }
        matchedPolicy = policy;
        requiredPermission = policy.requiredPermission;
        requiresStepUpMfa = policy.requiresStepUpMfa;
      }

      if (!requiredPermission) {
        return res.status(400).json({
          success: false,
          error: 'MISSING_POLICY_TARGET',
          reason: 'Provide routeKey or permission to evaluate.',
        });
      }

      const permOk = hasPermission(principal.role, requiredPermission);
      const tenantCheck = validateTenantScope({
        actorOrgId: principal.orgId,
        resourceOrgId: body.resourceOrgId,
        actorRole: principal.role,
      });
      const sodCheck = body.creatorId
        ? enforceSeparationOfDuties({
            creatorId: body.creatorId,
            approverId: principal.uid,
            action: body.routeKey || requiredPermission,
            allowSoloOwnerOverride: principal.role === 'OWNER',
            approverRole: principal.role,
          })
        : { allowed: true };

      const mfaCheck = requiresStepUpMfa
        ? verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors)
        : { verified: true, method: 'not_required' };

      const allowed = permOk && tenantCheck.allowed && sodCheck.allowed && mfaCheck.verified;

      return res.json({
        success: true,
        allowed,
        route: matchedPolicy,
        checks: {
          permission: { passed: permOk, required: requiredPermission },
          tenantScope: { passed: tenantCheck.allowed, reason: tenantCheck.reason ?? null },
          separationOfDuties: { passed: sodCheck.allowed, reason: sodCheck.reason ?? null },
          stepUpMfa: {
            passed: mfaCheck.verified,
            required: requiresStepUpMfa,
            method: mfaCheck.method,
            reason: mfaCheck.reason ?? null,
          },
        },
      });
    }
  );

  // ALL /api/gateway/proxy/:routeKey — SSRF-safe allowlisted FastAPI sidecar bridge
  app.use(
    '/api/gateway/proxy',
    runtime.requireAuth as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const rawRouteKey = req.path.replace(/^\/+/, '');
      const safeKey = validateSafeGatewayRouteKey(rawRouteKey);
      if (!safeKey) {
        gatewayMetrics.blockedUnsafeRouteCount += 1;
        return res.status(403).json({
          success: false,
          error: 'UNSAFE_GATEWAY_ROUTE',
          reason: 'Path traversal, schemes, or invalid characters blocked.',
        });
      }

      const policy = POLICY_BY_ROUTE_KEY.get(safeKey);
      if (!policy) {
        gatewayMetrics.blockedUnsafeRouteCount += 1;
        return res.status(403).json({
          success: false,
          error: 'GATEWAY_ROUTE_NOT_ALLOWLISTED',
          reason: `Route '${safeKey}' is not in the gateway policy allowlist.`,
        });
      }

      const method = req.method.toUpperCase();
      if (!policy.allowedMethods.includes(method)) {
        return res.status(405).json({
          success: false,
          error: 'METHOD_NOT_ALLOWED',
          reason: `${method} is not permitted for route '${safeKey}'.`,
        });
      }

      if (!hasPermission(principal.role, policy.requiredPermission)) {
        gatewayMetrics.deniedRbacCount += 1;
        runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'GATEWAY_RBAC_DENIED',
          details: `Blocked ${method} /api/gateway/proxy/${safeKey} (missing ${policy.requiredPermission})`,
          plane: 'P2_CONTROL_PLANE',
        });
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          requiredPermission: policy.requiredPermission,
          operatorRole: principal.role,
          reason: `Role ${principal.roleLabel} (${principal.role}) lacks permission '${policy.requiredPermission}'.`,
        });
      }

      hydrateBodyTotpFromHeader(req);
      let stepUpMethod = 'not_required';
      if (policy.requiresStepUpMfa) {
        const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
        stepUpMethod = mfaCheck.method;
        if (!mfaCheck.verified) {
          gatewayMetrics.deniedMfaCount += 1;
          runtime.appendServerAudit({
            actor: `${principal.role} (${principal.email})`,
            action: 'GATEWAY_MFA_STEP_UP_DENIED',
            details: `Step-up MFA rejected for ${method} ${safeKey} (${mfaCheck.method})`,
            plane: 'P2_CONTROL_PLANE',
          });
          return res.status(403).json({
            success: false,
            error: 'STEP_UP_MFA_REQUIRED',
            mfaMethod: mfaCheck.method,
            reason: mfaCheck.reason,
          });
        }
      }

      const assertionToken = signGatewayAssertion({
        principal,
        secret: getGatewaySecret(),
        routeKey: policy.routeKey,
        ttlSec: 60,
      });

      if (policy.upstream === 'CONTROL_PLANE') {
        gatewayMetrics.authorizedDispatches += 1;
        return res.json({
          success: true,
          authorized: true,
          mode: 'CONTROL_PLANE_AUTHORIZED',
          routeKey: policy.routeKey,
          targetPath: policy.upstreamPath,
          stepUpMethod,
          gatewayAssertionIssued: true,
        });
      }

      const fastApiBase = resolveValidatedFastApiBaseUrl();
      if (!fastApiBase) {
        return res.status(502).json({
          success: false,
          error: 'INVALID_UPSTREAM_CONFIGURATION',
          reason: 'FASTAPI_BASE_URL failed outbound safety validation.',
        });
      }

      try {
        const querySuffix = req.originalUrl.includes('?')
          ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
          : '';
        const targetUrl = `${fastApiBase}${policy.upstreamPath}${querySuffix}`;
        const hasBody = method !== 'GET' && method !== 'HEAD';
        const upstreamRes = await fetch(targetUrl, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'X-Atlas-Gateway-Assertion': assertionToken,
            ...(typeof req.header('x-atlas-mfa-code') === 'string'
              ? { 'X-Atlas-MFA-Code': req.header('x-atlas-mfa-code')! }
              : {}),
          },
          body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
        });
        gatewayMetrics.authorizedDispatches += 1;
        const text = await upstreamRes.text();
        try {
          return res.status(upstreamRes.status).json(JSON.parse(text));
        } catch {
          return res.status(upstreamRes.status).send(text);
        }
      } catch (err: unknown) {
        return res.status(503).json({
          success: false,
          error: 'FASTAPI_SIDECAR_UNAVAILABLE',
          reason: err instanceof Error ? err.message : 'FastAPI gateway sidecar unreachable.',
          routeKey: policy.routeKey,
        });
      }
    })
  );
}
