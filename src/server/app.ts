import express from 'express';
import { registerDefaultReadinessProbes } from '../bootstrap/readinessChecks.ts';
import { correlationIdMiddleware } from '../observability/correlation.ts';
import { atlasMetrics } from '../observability/metrics.ts';
import { redactSecretsFromText } from '../lib/brokerConfigUtility.ts';
import { registerAuthRoutes } from '../lib/serverAuth.ts';
import { applyApiRateLimiterAndMetrics, applySecurityHeaders } from './middleware/apiRateLimiter.ts';
import { applyV1EnvelopeMiddleware } from './middleware/v1Envelope.ts';
import { registerBrokerRoutes } from './routes/brokers.routes.ts';
import { registerGeminiRoutes } from './routes/gemini.routes.ts';
import { registerIntelligenceRoutes } from './routes/intelligence.routes.ts';
import { registerMarketRoutes } from './routes/market.routes.ts';
import { registerMasRoutes } from './routes/mas.routes.ts';
import { registerMccRoutes } from './routes/mcc.routes.ts';
import { registerProductionRoutes } from './routes/production.routes.ts';
import { registerQuantRoutes } from './routes/quant.routes.ts';
import { registerRiskAndPaperRoutes } from './routes/riskAndPaper.routes.ts';
import { registerStrategyRoutes } from './routes/strategy.routes.ts';
import { registerSystemRoutes } from './routes/system.routes.ts';
import { registerGatewayRoutes } from './routes/gateway.routes.ts';
import { registerVerificationRoutes } from './routes/verification.routes.ts';
import { registerAaciRoutes } from './routes/aaci.routes.ts';
import { registerQrlRoutes } from './routes/qrl.routes.ts';
import { registerCloudAutonomyRoutes } from './routes/cloudAutonomy.routes.ts';
import { registerFxProMt5Routes } from './routes/fxproMt5.routes.ts';
import { registerFinancialLedgerRoutes } from './routes/financialLedger.routes.ts';
import { registerFundamentalRoutes } from './routes/fundamental.routes.ts';
import { registerArchitectureAuditRoutes } from './routes/architectureAudit.routes.ts';
import { registerSharedCollabRoutes } from './routes/sharedCollab.routes.ts';
import { registerSecurityRoutes } from './routes/security.routes.ts';
import { registerCnmRoutes } from './routes/cnm.routes.ts';
import {
  AtlasRuntime,
  AtlasRuntimeOptions,
  createAtlasRuntime,
} from './state/atlasRuntime.ts';

export function createAtlasApp(options: AtlasRuntimeOptions): {
  app: express.Express;
  runtime: AtlasRuntime;
} {
  const runtime = createAtlasRuntime(options);
  registerDefaultReadinessProbes(runtime);
  const app = express();
  app.set('trust proxy', 1);

  applySecurityHeaders(app);
  app.use(correlationIdMiddleware);
  app.use((_req, _res, next) => {
    atlasMetrics.inc('httpRequestsTotal');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  applyApiRateLimiterAndMetrics(app, runtime);

  // Spec Sec 07: Support canonical /api/v1/* with uniform { data, meta, error } envelope
  // alongside backwards-compatible /api/* routes.
  app.use((req, res, next) => {
    if (req.url === '/api/v1' || req.url.startsWith('/api/v1/') || req.url.startsWith('/api/v1?')) {
      return applyV1EnvelopeMiddleware(req, res, () => {
        req.url = `/api${req.url.slice('/api/v1'.length)}`;
        next();
      });
    }
    next();
  });

  app.use('/api', runtime.usf.apiGatewayMiddleware);

  registerAuthRoutes({
    app,
    authAccessors: runtime.authAccessors,
    onAudit: runtime.appendServerAudit,
  });

  registerSystemRoutes(app, runtime);
  registerGatewayRoutes(app, runtime);
  registerGeminiRoutes(app, runtime);
  registerRiskAndPaperRoutes(app, runtime);
  registerBrokerRoutes(app, runtime);
  registerStrategyRoutes(app, runtime);
  registerMarketRoutes(app, runtime);
  registerQuantRoutes(app, runtime);
  registerIntelligenceRoutes(app, runtime);
  registerMasRoutes(app, runtime);
  registerProductionRoutes(app, runtime);
  registerMccRoutes(app, runtime);
  registerVerificationRoutes(app, runtime);
  registerAaciRoutes(app, runtime);
  registerQrlRoutes(app, runtime);
  registerCloudAutonomyRoutes(app, runtime);
  registerFxProMt5Routes(app, runtime);
  registerFinancialLedgerRoutes(app, runtime);
  registerFundamentalRoutes(app, runtime);
  registerArchitectureAuditRoutes(app, runtime);
  registerSharedCollabRoutes(app, runtime);
  registerSecurityRoutes(app, runtime);
  registerCnmRoutes(app, runtime);

  app.use('/api', (req, res) => {
    return res.status(404).json({
      success: false,
      error: 'API_ENDPOINT_NOT_FOUND',
      reason: `No API route registered for ${req.method} ${req.originalUrl}`,
      path: req.originalUrl,
    });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        return next(err);
      }
      const errObj = err as {
        type?: string;
        status?: number;
        statusCode?: number;
        message?: string;
      };
      if (
        errObj?.type === 'entity.parse.failed' ||
        (err instanceof SyntaxError && (errObj?.status === 400 || errObj?.statusCode === 400))
      ) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_JSON_BODY',
          reason: 'Malformed JSON request body.',
          path: req.path,
        });
      }
      const status =
        typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600
          ? errObj.status
          : typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode < 600
          ? errObj.statusCode
          : 500;
      if (status >= 500) {
        if (!res.locals.__atlas5xxCounted) {
          res.locals.__atlas5xxCounted = true;
          runtime.metrics.http5xxCount += 1;
          atlasMetrics.inc('http5xxTotal');
        }
        console.error(
          `[ATLAS API ERROR] ${req.method} ${req.path}:`,
          redactSecretsFromText(err)
        );
      }
      return res.status(status).json({
        success: false,
        error: status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR',
        reason:
          status >= 500
            ? 'Unexpected server error while processing request.'
            : redactSecretsFromText(errObj?.message || 'Request failed.'),
      });
    }
  );

  return { app, runtime };
}
