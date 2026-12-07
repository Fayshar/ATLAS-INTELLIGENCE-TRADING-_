import express from 'express';
import {
  type FxProBridgeHeartbeatPayload,
  type FxProBridgeTelemetryPayload,
  ingestFxProBridgeHeartbeat,
  ingestFxProBridgeTelemetry,
  loadFxProMt5ServerConfig,
  rejectFxProPhaseD2ExecutionAttempt,
  verifyFxProBridgeHmacRequest,
} from '../../lib/fxproMt5BridgeService.ts';
import { redactFxProSensitiveFields } from '../../domain/fxproMt5Connector.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';

export function registerFxProMt5Routes(app: express.Express, runtime: AtlasRuntime) {
  // 1. Bridge-to-Cloud Authenticated Telemetry Ingestion (Windows Python MT5 Bridge -> ATLAS Cloud)
  app.post('/api/brokers/fxpro-mt5/bridge/telemetry', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = verifyFxProBridgeHmacRequest({
      bridgeIdHeader: req.header('X-ATLAS-Bridge-Id'),
      timestampHeader: req.header('X-ATLAS-Bridge-Timestamp'),
      nonceHeader: req.header('X-ATLAS-Bridge-Nonce'),
      signatureHeader: req.header('X-ATLAS-Bridge-Signature'),
      body: req.body,
      usedNonces: runtime.fxproMt5State.usedBridgeNonces,
    });

    if (!auth.ok) {
      runtime.appendServerAudit({
        actor: `FXPRO_BRIDGE:${String(req.header('X-ATLAS-Bridge-Id') || 'UNKNOWN')}`,
        action: 'FXPRO_BRIDGE_AUTH_FAILED',
        details: `${auth.code}: ${auth.reason}`,
        plane: 'P4_EXECUTION',
      });
      return res.status(auth.status).json(
        redactFxProSensitiveFields({
          success: false,
          code: auth.code,
          error: auth.reason,
        })
      );
    }

    const atlasShadowPositionsBySymbol: Record<string, number> = {};
    for (const lot of runtime.paperTradingState.lots) {
      atlasShadowPositionsBySymbol[lot.symbol] =
        (atlasShadowPositionsBySymbol[lot.symbol] ?? 0) + lot.quantity;
    }

    const payload = (req.body ?? {}) as FxProBridgeTelemetryPayload;
    const result = ingestFxProBridgeTelemetry({
      state: runtime.fxproMt5State,
      payload,
      atlasShadowPositionsBySymbol,
    });

    runtime.appendServerAudit({
      actor: `FXPRO_BRIDGE:${auth.bridgeId}`,
      action: result.ok ? 'FXPRO_TELEMETRY_INGESTED' : 'FXPRO_IDENTITY_OR_DATA_REJECTED',
      details: `${result.code}: ${result.reason} (server=${result.snapshot.verifiedServer ?? 'UNVERIFIED'}, mode=${result.snapshot.accountMode})`,
      plane: result.ok ? 'P5_DATA_PLANE' : 'P4_EXECUTION',
    });

    if (result.ok) {
      runtime.recordEventAndOutbox(
        'MarketSnapshotCreated',
        'FXPRO_MT5_BRIDGE',
        auth.bridgeId || 'fxpro-mt5',
        {
          snapshotId: `FXPRO-${Date.now().toString(36).toUpperCase()}`,
          symbol: Object.keys(result.snapshot.quotes)[0] ?? 'EURUSD',
          symbolsCount: result.snapshot.symbolsCount,
          accountMode: result.snapshot.accountMode,
          readOnly: true,
        },
        { sourceModule: 'MARKET_DATA_PIPELINE', producerComponent: 'FxProMt5BridgeService' }
      );
    }

    return res.status(result.httpStatus).json(
      redactFxProSensitiveFields({
        success: result.ok,
        code: result.code,
        reason: result.reason,
        readOnly: true,
        executionEnabled: false,
        liveTradingEnabled: false,
        snapshot: result.snapshot,
      })
    );
  });

  // 2. Bridge Heartbeat & Health/Error Notification (missing terminal, auth failure, backoff)
  app.post('/api/brokers/fxpro-mt5/bridge/heartbeat', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = verifyFxProBridgeHmacRequest({
      bridgeIdHeader: req.header('X-ATLAS-Bridge-Id'),
      timestampHeader: req.header('X-ATLAS-Bridge-Timestamp'),
      nonceHeader: req.header('X-ATLAS-Bridge-Nonce'),
      signatureHeader: req.header('X-ATLAS-Bridge-Signature'),
      body: req.body,
      usedNonces: runtime.fxproMt5State.usedBridgeNonces,
    });

    if (!auth.ok) {
      return res.status(auth.status).json(
        redactFxProSensitiveFields({
          success: false,
          code: auth.code,
          error: auth.reason,
        })
      );
    }

    const body = (req.body ?? {}) as FxProBridgeHeartbeatPayload;
    const snapshot = ingestFxProBridgeHeartbeat({
      state: runtime.fxproMt5State,
      payload: body,
    });

    runtime.appendServerAudit({
      actor: `FXPRO_BRIDGE:${auth.bridgeId}`,
      action: `FXPRO_BRIDGE_${body.status || 'HEARTBEAT'}`,
      details: `state=${snapshot.connectionState}, attempt=${snapshot.reconnectAttempts}, nextDelayMs=${snapshot.nextReconnectDelayMs}`,
      plane: 'P6_OBSERVABILITY',
    });

    return res.json(
      redactFxProSensitiveFields({
        success: true,
        readOnly: true,
        executionEnabled: false,
        snapshot,
      })
    );
  });

  // 3. Read-Only Status Endpoint for ATLAS UI & Operators
  app.get(
    '/api/brokers/fxpro-mt5/status',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const cfg = loadFxProMt5ServerConfig();
      const snapshot = redactFxProSensitiveFields(runtime.fxproMt5State.snapshot);
      return res.json({
        success: true,
        phase: 'D2_READ_ONLY_DEMO',
        readOnly: true,
        executionEnabled: false,
        liveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
        config: {
          enabled: cfg.enabled,
          bridgeId: cfg.bridgeId,
          serverLabel: cfg.serverLabel,
          allowedDemoServers: cfg.allowedDemoServers,
          expectedLoginConfigured: Boolean(cfg.expectedLogin),
          sharedSecretConfigured: cfg.sharedSecretConfigured,
          maxQuoteAgeMs: cfg.maxQuoteAgeMs,
          passwordStoredInAtlas: false,
        },
        snapshot,
        serverTimeUtc: new Date().toISOString(),
      });
    }
  );

  // 4. Read-Only Market Data (Quotes, Candles, Ticks)
  app.get(
    '/api/brokers/fxpro-mt5/market-data',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const snap = redactFxProSensitiveFields(runtime.fxproMt5State.snapshot);
      return res.json({
        success: true,
        readOnly: true,
        connectionState: snap.connectionState,
        accountMode: snap.accountMode,
        symbolsCount: snap.symbolsCount,
        quotes: snap.quotes,
        candlesBySymbol: snap.candlesBySymbol,
        recentTicks: snap.recentTicks,
        quality: {
          staleQuotesCount: snap.staleQuotesCount,
          duplicateTicksDroppedCount: snap.duplicateTicksDroppedCount,
          invalidPayloadsRejectedCount: snap.invalidPayloadsRejectedCount,
        },
        serverTimeUtc: new Date().toISOString(),
      });
    }
  );

  // 5. Read-Only Account Positions, Orders, Deals & Reconciliation Report
  app.get(
    '/api/brokers/fxpro-mt5/reconciliation',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const snap = redactFxProSensitiveFields(runtime.fxproMt5State.snapshot);
      return res.json({
        success: true,
        readOnly: true,
        account: snap.account,
        openPositions: snap.openPositions,
        pendingOrders: snap.pendingOrders,
        recentHistoricalOrders: snap.recentHistoricalOrders,
        recentDeals: snap.recentDeals,
        reconciliation: snap.reconciliation,
        serverTimeUtc: new Date().toISOString(),
      });
    }
  );

  // 6. Explicit Fail-Closed Read-Only Enforcement on ANY Execution / Modification / Account-Switch Route
  const blockedExecutionHandler: express.RequestHandler = (req: AuthedRequest, res) => {
    const principal = req.principal;
    const action = req.path.includes('/cancel')
      ? 'ORDER_CANCEL'
      : req.path.includes('/close')
      ? 'POSITION_CLOSE'
      : req.path.includes('/switch')
      ? 'ACCOUNT_SWITCH'
      : 'ORDER_SUBMIT';
    const rejection = rejectFxProPhaseD2ExecutionAttempt(action);

    runtime.appendServerAudit({
      actor: principal ? `${principal.role} (${principal.email})` : 'UNAUTHENTICATED_OR_EXTERNAL',
      action: 'FXPRO_READ_ONLY_EXECUTION_BLOCKED',
      details: `${req.method} ${req.path} rejected (${rejection.code})`,
      plane: 'P3_INTELLIGENCE',
    });

    return res.status(403).json({
      success: false,
      code: rejection.code,
      error: rejection.reason,
      readOnly: true,
      executionEnabled: false,
    });
  };

  app.post(
    '/api/brokers/fxpro-mt5/execute',
    runtime.requireAuth as express.RequestHandler,
    blockedExecutionHandler
  );
  app.post(
    '/api/brokers/fxpro-mt5/orders',
    runtime.requireAuth as express.RequestHandler,
    blockedExecutionHandler
  );
  app.post(
    '/api/brokers/fxpro-mt5/orders/:orderId/cancel',
    runtime.requireAuth as express.RequestHandler,
    blockedExecutionHandler
  );
  app.post(
    '/api/brokers/fxpro-mt5/positions/:symbol/close',
    runtime.requireAuth as express.RequestHandler,
    blockedExecutionHandler
  );
  app.post(
    '/api/brokers/fxpro-mt5/account/switch',
    runtime.requireAuth as express.RequestHandler,
    blockedExecutionHandler
  );
}
