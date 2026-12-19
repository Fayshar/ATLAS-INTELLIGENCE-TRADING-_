import type express from 'express';
import crypto from 'crypto';
import { extractBearerToken } from '../../../lib/serverAuth.ts';
import type { FirewallEngine } from '../core/FirewallEngine.ts';
import type { IPReputationService } from '../perimeter/IPReputationService.ts';
import type { RequestValidator } from './RequestValidator.ts';

const PUBLIC_GET_PREFIXES = [
  '/api/health',
  '/api/ready',
  '/api/metrics',
  '/api/fastapi/health',
  '/api/fastapi/ready',
  '/api/system/telemetry',
  '/api/architecture/',
  '/api/auth/config',
  '/api/auth/session',
  '/api/cloud/autonomy/heartbeat',
  '/api/market/',
  '/api/quant/',
  '/api/intelligence/',
  '/api/intel/',
  '/api/realtime/',
  '/api/research/algorithms-crosswalk',
  '/api/mcc/state',
  '/api/mcc/snapshot',
  '/api/mcc/public-telemetry',
  '/api/fundamental/',
  '/api/adin/decoy/',
];

const PUBLIC_POST_EXACT = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
  '/api/auth/bootstrap-admin',
  '/api/auth/mfa/challenge',
  '/api/cloud/autonomy/heartbeat',
  '/api/intelligence/provenance',
  '/api/intelligence/check-abstention',
  '/api/intel/liquidity-auction',
  '/api/architecture/import-rules/verify',
  '/api/architecture/simulate-failure',
  // HMAC-SHA256 authenticated bridge routes enforce cryptographic signatures inside fxproMt5.routes.ts
  '/api/brokers/fxpro-mt5/bridge/telemetry',
  '/api/brokers/fxpro-mt5/bridge/heartbeat',
]);

function extractClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

function isPublicRoute(method: string, normalizedApiPath: string): boolean {
  if (normalizedApiPath.startsWith('/api/adin/decoy/')) {
    return true;
  }
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') {
    return PUBLIC_GET_PREFIXES.some(
      (prefix) =>
        normalizedApiPath === prefix ||
        normalizedApiPath.startsWith(prefix)
    );
  }
  if (m === 'POST') {
    return PUBLIC_POST_EXACT.has(normalizedApiPath);
  }
  return false;
}

interface RouterLayerLike {
  route?: {
    path?: string | string[];
    methods?: Record<string, boolean>;
  };
  name?: string;
  regexp?: RegExp;
  handle?: { stack?: RouterLayerLike[] };
}

function hasRegisteredApiRoute(
  app: express.Application | undefined,
  method: string,
  fullApiPath: string
): boolean {
  if (!app) return true;
  const router = (app as unknown as { _router?: { stack?: RouterLayerLike[] } })._router;
  const stack = router?.stack;
  if (!Array.isArray(stack)) return true;

  const targetMethod = method.toLowerCase();
  const checkLayers = (layers: RouterLayerLike[]): boolean => {
    for (const layer of layers) {
      if (layer.route) {
        const methods = layer.route.methods ?? {};
        if (methods[targetMethod] || methods._all) {
          if (layer.regexp && layer.regexp.test(fullApiPath)) {
            return true;
          }
        }
      } else if (layer.name === 'router' && Array.isArray(layer.handle?.stack)) {
        if (checkLayers(layer.handle!.stack!)) {
          return true;
        }
      }
    }
    return false;
  };
  return checkLayers(stack);
}

export function createApiSecurityGatewayMiddleware(params: {
  firewallEngine: FirewallEngine;
  requestValidator: RequestValidator;
  ipReputation: IPReputationService;
  requestTimeoutMs?: number;
}): express.RequestHandler {
  const { firewallEngine, requestValidator, ipReputation } = params;
  const timeoutMs = params.requestTimeoutMs ?? 30_000;

  return async (req, res, next) => {
    try {
      // Enforce server-side socket/request timeout on API calls
      if (typeof req.setTimeout === 'function') {
        req.setTimeout(timeoutMs);
      }

      const ipAddress = extractClientIp(req);
      const normalizedPath = `/api${req.path.replace(/^\/v1(?=\/|$)/, '')}`;
      const correlationId =
        (typeof req.headers['x-correlation-id'] === 'string' && req.headers['x-correlation-id']) ||
        `usf_${crypto.randomUUID().slice(0, 12)}`;

      res.setHeader('X-ATLAS-Correlation-Id', correlationId);

      // 1. Check active IP quarantine/block immediately
      if (ipReputation.isBlocked(ipAddress)) {
        res.setHeader('X-ATLAS-USF-Decision', 'QUARANTINE');
        return res.status(403).json({
          success: false,
          error: 'IP_QUARANTINED',
          reason: 'Source IP is temporarily quarantined by ATLAS Unified Security Firewall.',
          correlationId,
        });
      }

      // 2. Request & Schema & Origin validation
      const reqCheck = requestValidator.validateHttpRequest({
        method: req.method,
        path: req.originalUrl || normalizedPath,
        origin: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
        host: req.headers.host,
        contentType: req.headers['content-type'],
        body: req.body,
      });

      if (!reqCheck.valid) {
        ipReputation.recordViolation(ipAddress, 25, reqCheck.reasonCode);
        res.setHeader('X-ATLAS-USF-Decision', 'DENY');
        return res.status(reqCheck.httpStatus).json({
          success: false,
          error: reqCheck.reasonCode,
          reason: reqCheck.details || 'Request rejected by API Security Gateway.',
          correlationId,
        });
      }

      // 3. Evaluate through full 9-stage FirewallEngine pipeline (accepts Bearer header or HttpOnly session cookie)
      const bearerOrCookieToken = extractBearerToken(req);
      const authTokenForEngine = bearerOrCookieToken ? `Bearer ${bearerOrCookieToken}` : null;
      const svcHeader =
        typeof req.headers['x-atlas-service-token'] === 'string'
          ? req.headers['x-atlas-service-token']
          : null;
      const isAutonomousCaller =
        req.headers['x-atlas-autonomous-actor'] !== undefined ||
        (typeof req.body === 'object' &&
          req.body !== null &&
          typeof (req.body as Record<string, unknown>).requestOrigin === 'string' &&
          ['AUTONOMOUS_AGENT', 'AI_ADVISOR'].includes(
            String((req.body as Record<string, unknown>).requestOrigin).toUpperCase()
          ));

      const decision = await firewallEngine.evaluate({
        requestId: correlationId,
        correlationId,
        method: req.method,
        path: normalizedPath,
        operation: `${req.method.toUpperCase()}_${normalizedPath}`,
        targetResource: normalizedPath,
        ipAddress,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        origin: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
        headers: req.headers as Record<string, string | string[] | undefined>,
        body: req.body,
        query: req.query as Record<string, unknown>,
        token: authTokenForEngine,
        serviceToken: svcHeader,
        isPublicRoute: isPublicRoute(req.method, normalizedPath),
        isAutonomousCaller,
      });

      res.setHeader('X-ATLAS-USF-Decision', decision.securityDecision);
      res.setHeader('X-ATLAS-Policy-Version', decision.policyVersion);
      res.locals.usfDecision = decision;

      if (decision.securityDecision !== 'ALLOW') {
        // Allow WAF/Schema/IP/Policy-clean unauthenticated requests targeting nonexistent endpoints to yield 404 API_ENDPOINT_NOT_FOUND
        if (
          decision.reasonCode === 'UNKNOWN_IDENTITY_DENIED' &&
          !hasRegisteredApiRoute(req.app, req.method, normalizedPath)
        ) {
          return next();
        }
        return res.status(decision.httpStatus).json({
          success: false,
          error: decision.reasonCode,
          reason: `USF ${decision.securityDecision}: ${decision.reasonCode}`,
          securityDecision: decision.securityDecision,
          policyVersion: decision.policyVersion,
          correlationId: decision.correlationId,
        });
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}
