import type express from 'express';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

function isAllowedOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1') {
      return true;
    }
    const configuredAppUrl = process.env.APP_URL?.trim();
    if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
      try {
        if (new URL(configuredAppUrl).origin === url.origin) return true;
      } catch {
        // Ignore malformed APP_URL
      }
    }
    const extraOrigins = (process.env.ALLOWED_ORIGIN ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraOrigins.includes(url.origin)) return true;
    if (
      url.hostname === 'aistudio.google.com' ||
      url.hostname.endsWith('.aistudio.google.com') ||
      url.hostname.endsWith('.run.app')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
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
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com",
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
      req.path.startsWith('/api/gateway')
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
      if (!sameHost && !isAllowedOrigin(origin)) {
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
    res.on('finish', () => {
      const elapsedMs = Number(process.hrtime.bigint() - startedAtNs) / 1e6;
      runtime.apiLatencySamplesMs.push(Number(elapsedMs.toFixed(2)));
      if (runtime.apiLatencySamplesMs.length > 120) {
        runtime.apiLatencySamplesMs.shift();
      }
      if (res.statusCode >= 500) {
        runtime.metrics.http5xxCount += 1;
      }
    });

    if (req.path === '/health') {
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
