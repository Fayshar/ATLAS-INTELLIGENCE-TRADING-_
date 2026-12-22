import type express from 'express';
import { atlasMetrics } from '../../observability/metrics.ts';
import { OriginValidator } from '../../security/firewall/api/OriginValidator.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

const RATE_LIMIT_EXEMPT_API_PATHS = new Set([
  '/health',
  '/ready',
  '/metrics',
  '/fastapi/health',
  '/fastapi/ready',
  '/cloud/autonomy/heartbeat',
]);

const originValidator = new OriginValidator();

function isAllowedOrigin(origin: string, host?: string): boolean {
  return originValidator.isAllowedOrigin(origin, host).allowed;
}

export function applySecurityHeaders(app: express.Express) {
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: https:",
        "connect-src 'self' ws: wss: https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.googleapis.com https://apis.google.com https://*.googleapis.com",
        "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'self' https://*.google.com https://localhost.corp.google.com:26001 https://*.googleusercontent.com https://*.usercontent.goog https://*.run.app",
      ].join('; ')
    );

    if (
      req.path.startsWith('/api/auth') ||
      req.path.startsWith('/api/ws') ||
      req.path.startsWith('/api/brokers') ||
      req.path.startsWith('/api/risk') ||
      req.path.startsWith('/api/aaci') ||
      req.path.startsWith('/api/mas') ||
      req.path.startsWith('/api/ura') ||
      req.path.startsWith('/api/paper') ||
      req.path.startsWith('/api/audit') ||
      req.path.startsWith('/api/gateway') ||
      req.path.startsWith('/api/security') ||
      req.path.startsWith('/api/ledger')
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }

    const originHeader = req.headers.origin;
    if (typeof originHeader === 'string' && originHeader.trim()) {
      const origin = originHeader.trim();
      const requestHost = req.headers.host;
      let sameHost = false;
      if (requestHost) {
        try {
          sameHost = new URL(origin).host === requestHost;
        } catch {
          sameHost = false;
        }
      }
      if (!sameHost && !isAllowedOrigin(origin, requestHost)) {
        if (req.path.startsWith('/api')) {
          return res.status(403).json({
            success: false,
            error: 'UNTRUSTED_ORIGIN',
            reason: 'Cross-origin API access from untrusted origin blocked.',
          });
        }
      } else {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With, X-Atlas-MFA-Code, x-idempotency-key'
        );
      }
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }

    next();
  });
}

export function applyApiRateLimiterAndMetrics(app: express.Express, runtime: AtlasRuntime) {
  app.use('/api', (req, res, next) => {
    const startedAtNs = process.hrtime.bigint();
    const metricNormalizedPath = req.path.replace(/^\/v1(?=\/|$)/, '') || '/';
    const isExcludedFromGatewayP99 =
      metricNormalizedPath === '/auth/register' ||
      metricNormalizedPath === '/auth/login' ||
      metricNormalizedPath.startsWith('/auth/mfa/') ||
      metricNormalizedPath === '/production/phase3/load-test';
    res.on('finish', () => {
      if (!isExcludedFromGatewayP99) {
        const elapsedMs = Number(process.hrtime.bigint() - startedAtNs) / 1e6;
        runtime.apiLatencySamplesMs.push(Number(elapsedMs.toFixed(2)));
        if (runtime.apiLatencySamplesMs.length > 120) {
          runtime.apiLatencySamplesMs.shift();
        }
      }
      if (res.statusCode >= 500 && !res.locals.__atlas5xxCounted) {
        res.locals.__atlas5xxCounted = true;
        runtime.metrics.http5xxCount += 1;
        atlasMetrics.inc('http5xxTotal');
      }
    });

    const normalizedPath = req.path.replace(/^\/v1(?=\/|$)/, '') || '/';
    if (RATE_LIMIT_EXEMPT_API_PATHS.has(normalizedPath)) {
      return next();
    }

    const now = Date.now();
    const elapsedSec = Math.max(0, (now - runtime.metrics.lastTokenRefillMs) / 1000);
    if (elapsedSec > 0) {
      runtime.systemState.rateLimitTokens = Math.min(
        runtime.systemState.rateLimitCapacity,
        Math.floor(
          runtime.systemState.rateLimitTokens + elapsedSec * runtime.metrics.tokenRefillPerSec
        )
      );
      runtime.metrics.lastTokenRefillMs = now;
    }

    if (runtime.systemState.rateLimitTokens <= 0) {
      runtime.systemState.throttledRequests += 1;
      res.setHeader('X-RateLimit-Remaining', '0');
      return res.status(429).json({
        success: false,
        error: 'RATE_LIMIT_EXCEEDED',
        reason: 'Control plane token bucket exhausted. Retry shortly.',
      });
    }

    runtime.systemState.rateLimitTokens -= 1;
    res.setHeader('X-RateLimit-Remaining', String(runtime.systemState.rateLimitTokens));
    next();
  });
}
