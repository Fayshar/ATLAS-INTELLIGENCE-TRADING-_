import express from 'express';
import {
  DataQualityEvent,
  MarketTimeframe,
  NormalizedTickRecord,
  TIMESCALE_PARTITIONS,
  evaluateTickIngestion,
} from '../../domain/marketInfrastructure.ts';
import { normalizeMarketTick, resolveCanonicalAssetSymbol } from '../../domain/riskInvariants.ts';
import { validateSnapshotVintages } from '../../domain/stateConsistencyInvariants.ts';
import { summarizeFeedHonesty } from '../../domain/persistenceTopology.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  computeAggregateIngestionStats,
  getAssetOrderBook,
  getCandleProvenance,
  getEffectiveSpreadBps,
  getOrBuildCandles,
  syncExternalMarketsOnce,
} from '../services/marketEngineService.ts';
import { computeLiveArateSnapshot } from '../services/quantIntelService.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';

export function registerMarketRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.post(
    '/api/normalization/simulate',
    runtime.requireAuth as express.RequestHandler,
    (req, res) => {
      const body = req.body ?? {};
      const stages = normalizeMarketTick({
        venue: typeof body.venue === 'string' ? body.venue : 'BINANCE_INST',
        venue_symbol: typeof body.venue_symbol === 'string' ? body.venue_symbol : 'BTCUSDT',
        raw_price: body.raw_price ?? 88640.25,
        raw_quantity: body.raw_quantity ?? 1.428,
        timestamp_exchange_us:
          typeof body.timestamp_exchange_us === 'number' ? body.timestamp_exchange_us : undefined,
        currency_quote: typeof body.currency_quote === 'string' ? body.currency_quote : undefined,
        reference_price:
          typeof body.reference_price === 'number' ? body.reference_price : undefined,
        collar_bps:
          typeof body.collar_bps === 'number'
            ? body.collar_bps
            : runtime.marketInfraState.collarBps,
        sequence: typeof body.sequence === 'number' ? body.sequence : undefined,
        last_sequence: typeof body.last_sequence === 'number' ? body.last_sequence : undefined,
        latency_ms: typeof body.latency_ms === 'number' ? body.latency_ms : undefined,
        max_stale_ms:
          typeof body.max_stale_ms === 'number'
            ? body.max_stale_ms
            : runtime.marketInfraState.maxStaleMs,
      });

      if (stages.s4.quality_score === 0) {
        return res.status(400).json({
          success: false,
          reason: `NORMALIZATION_REJECTED: ${stages.s4.price_collar_check}`,
          stages,
          timestamp: new Date().toISOString(),
        });
      }

      return res.json({
        success: true,
        stages,
        timestamp: new Date().toISOString(),
      });
    }
  );

  app.get('/api/market/snapshot', (_req, res) => {
    const stats = computeAggregateIngestionStats(runtime);
    const arateMetricsBySymbol: Record<
      string,
      { atrPct: number; regime: string; trapSignal: string }
    > = {};
    for (const a of runtime.marketInfraState.assets) {
      const snap =
        runtime.arateSnapshotsBySymbol[a.symbol] ??
        computeLiveArateSnapshot(runtime, a.symbol, '15M');
      arateMetricsBySymbol[a.symbol] = {
        atrPct: snap.indicators.atrPct,
        regime: snap.regime.current,
        trapSignal: snap.liquidityOrderFlow.trapSignal,
      };
    }
    const serverTimeIso = new Date().toISOString();
    const datedQuotes = runtime.marketInfraState.assets
      .filter((a) => Boolean(a.lastExternalSyncIso))
      .map((a) => ({ symbol: a.symbol, asOf: a.lastExternalSyncIso ?? serverTimeIso }));
    let vintageCheck: {
      valid: boolean;
      skewSec: number;
      allowedSec: number;
      checkedAssets: number;
      error: string | null;
    };
    try {
      const resVintage = validateSnapshotVintages(datedQuotes, { mode: 'LIVE', maxSkewSec: 120 });
      vintageCheck = {
        ...resVintage,
        checkedAssets: datedQuotes.length,
      };
    } catch (err) {
      vintageCheck = {
        valid: false,
        skewSec: -1,
        allowedSec: 120,
        checkedAssets: datedQuotes.length,
        error: err instanceof Error ? err.message : 'Mixed price vintage rejected',
      };
    }
    const feedHonesty = summarizeFeedHonesty(runtime.marketInfraState.assets);
    return res.json({
      success: true,
      assets: runtime.marketInfraState.assets,
      feeds: runtime.marketInfraState.feeds,
      qualityEvents: runtime.marketInfraState.qualityEvents,
      recentTicks: runtime.marketInfraState.tickRingBuffer.slice(-30).reverse(),
      recentTrades: runtime.marketInfraState.recentTrades,
      collarBps: runtime.marketInfraState.collarBps,
      maxStaleMs: runtime.marketInfraState.maxStaleMs,
      totalTicksNormalized: runtime.marketInfraState.totalTicksNormalized,
      totalTicksQuarantined: runtime.marketInfraState.totalTicksQuarantined,
      stats,
      arateMetricsBySymbol,
      vintageCheck,
      feedHonesty,
      partitions: TIMESCALE_PARTITIONS,
      serverTime: serverTimeIso,
    });
  });

  app.post(
    '/api/market/external-sync',
    runtime.requirePermission('MARKET_QUALITY_CONFIG') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const summary = await syncExternalMarketsOnce(runtime);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'EXTERNAL_MARKET_SYNC',
        details: `Polled public venues: ${summary.liveCount} live quotes updated (${summary.failuresCount} fallback/unreachable)`,
        plane: 'P5_DATA_PLANE',
      });
      return res.json({
        success: true,
        summary,
        assets: runtime.marketInfraState.assets,
        feeds: runtime.marketInfraState.feeds,
        stats: computeAggregateIngestionStats(runtime),
        auditRecord,
      });
    })
  );

  app.get('/api/market/history', (req, res) => {
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15M';
    const timeframe: MarketTimeframe =
      rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
        ? rawTf
        : '15M';

    const asset =
      runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
      runtime.marketInfraState.assets[0];
    const candles = getOrBuildCandles(runtime, asset.symbol, timeframe);
    const provenance = getCandleProvenance(runtime, asset.symbol, timeframe);
    const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
    const spreadMeta = getEffectiveSpreadBps(runtime, asset);
    const extBook = runtime.marketInfraState.externalOrderBooks.get(asset.symbol);
    const orderBookSource: 'LIVE_ORDER_BOOK' | 'SYNTHETIC_BOOK' =
      extBook &&
      extBook.bids.length > 0 &&
      extBook.asks.length > 0 &&
      Date.now() - Date.parse(extBook.fetchedAtIso) < 60_000
        ? 'LIVE_ORDER_BOOK'
        : 'SYNTHETIC_BOOK';
    const canonical = asset.symbol.replace('/', '-');
    const symbolTicks = runtime.marketInfraState.tickRingBuffer
      .filter((t) => t.canonicalSymbol === canonical)
      .slice(-25)
      .reverse();

    return res.json({
      success: true,
      symbol: asset.symbol,
      timeframe,
      candles,
      candleSource: provenance.source,
      candleProvenance: provenance.provenance,
      isSyntheticOhlcv: provenance.isSyntheticOhlcv,
      orderBook,
      orderBookSource,
      effectiveSpreadBps: spreadMeta.spreadBps,
      spreadSource: spreadMeta.spreadSource,
      recentTicks:
        symbolTicks.length > 0
          ? symbolTicks
          : runtime.marketInfraState.tickRingBuffer.slice(-15).reverse(),
      partitions: TIMESCALE_PARTITIONS,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/market/feeds', (_req, res) => {
    return res.json({
      success: true,
      feeds: runtime.marketInfraState.feeds,
      collarBps: runtime.marketInfraState.collarBps,
      maxStaleMs: runtime.marketInfraState.maxStaleMs,
      qualityEvents: runtime.marketInfraState.qualityEvents,
      stats: computeAggregateIngestionStats(runtime),
    });
  });

  app.get(
    '/api/market/data-plane-status',
    asyncRoute(async (_req, res) => {
      const baseUrl = (process.env.FASTAPI_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
      const hasExplicitFastApi = Boolean(process.env.FASTAPI_BASE_URL && process.env.FASTAPI_BASE_URL.trim());
      const isCloudStandalone =
        (Boolean(process.env.K_SERVICE) || process.env.ATLAS_CLOUD_STANDALONE === 'true') &&
        !hasExplicitFastApi;

      let sidecar: Record<string, unknown> | null = null;
      let sidecarReachable = false;
      let sidecarError: string | null = isCloudStandalone
        ? 'Running in Node standalone cloud mode (FASTAPI_BASE_URL not configured)'
        : null;

      if (!isCloudStandalone) {
        try {
          const dpRes = await fetch(`${baseUrl}/api/data-plane/health`, {
            signal: AbortSignal.timeout(1200),
          });
          const body = (await dpRes.json()) as Record<string, unknown>;
          sidecarReachable = dpRes.ok;
          sidecar = body;
        } catch (err: unknown) {
          sidecarError = err instanceof Error ? err.message : 'Data plane sidecar unreachable';
        }
      }

      const stats = computeAggregateIngestionStats(runtime);
      return res.json({
        success: true,
        sidecarReachable,
        sidecarStatus: sidecar?.status ?? (sidecarReachable ? 'ok' : 'standalone_node'),
        sidecarError,
        redisStreams: sidecar?.streams ?? null,
        watermarksCount: typeof sidecar?.watermarksCount === 'number' ? sidecar.watermarksCount : 0,
        nodeIngestion: {
          totalTicksNormalized: runtime.marketInfraState.totalTicksNormalized,
          totalTicksQuarantined: runtime.marketInfraState.totalTicksQuarantined,
          ringBufferSize: runtime.marketInfraState.tickRingBuffer.length,
          lastExternalPollIso: runtime.marketInfraState.externalSyncStats.lastPollIso,
          stats,
        },
        checkedAtIso: new Date().toISOString(),
      });
    })
  );

  app.post(
    '/api/market/data-plane-poll',
    runtime.requirePermission('MARKET_QUALITY_CONFIG') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const baseUrl = (process.env.FASTAPI_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
      const hasExplicitFastApi = Boolean(process.env.FASTAPI_BASE_URL && process.env.FASTAPI_BASE_URL.trim());
      const isCloudStandalone =
        (Boolean(process.env.K_SERVICE) || process.env.ATLAS_CLOUD_STANDALONE === 'true') &&
        !hasExplicitFastApi;

      let sidecarPoll: Record<string, unknown> | null = null;
      if (!isCloudStandalone) {
        try {
          const r = await fetch(`${baseUrl}/api/data-plane/poll-external`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ timeout_sec: 4.0, publish_redis: true, persist_db: true }),
            signal: AbortSignal.timeout(5500),
          });
          if (r.ok) {
            sidecarPoll = (await r.json()) as Record<string, unknown>;
          }
        } catch {
          // Graceful fallback to Node live market poller below
        }
      }

      const nodeSync = await syncExternalMarketsOnce(runtime);
      const principal = req.principal!;
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'DATA_PLANE_POLL_SYNC',
        details: `Node live sync=${nodeSync.liveCount} · FastAPI sidecar=${sidecarPoll ? 'SYNCED' : 'STANDALONE_SKIPPED'}`,
        plane: 'P5_DATA_PLANE',
      });
      return res.json({
        success: true,
        nodeSync,
        sidecarPoll,
        stats: computeAggregateIngestionStats(runtime),
        auditRecord,
      });
    })
  );

  app.post(
    '/api/market/feeds/:feedId/action',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const { feedId } = req.params;
      const { action } = req.body ?? {};
      const feed = runtime.marketInfraState.feeds.find((f) => f.feedId === feedId);
      if (!feed) {
        return res.status(404).json({ success: false, error: `Unknown feedId: ${feedId}` });
      }

      if (action === 'DISABLE') {
        feed.enabled = false;
        feed.status = 'DISCONNECTED';
        feed.msgPerSec = 0;
      } else if (action === 'ENABLE' || action === 'RECONNECT') {
        feed.enabled = true;
        feed.status = 'CONNECTED';
        feed.latencyMs = feedId === 'NASDAQ_INET' ? 2.4 : feedId === 'LMAX_DIGITAL' ? 7.2 : 12.1;
        feed.msgPerSec =
          feedId === 'BINANCE_INST'
            ? 12450
            : feedId === 'COINBASE_PRIME'
            ? 4820
            : feedId === 'LMAX_DIGITAL'
            ? 5190
            : feedId === 'NASDAQ_INET'
            ? 4610
            : feedId === 'CME_GLOBEX'
            ? 1240
            : 140;
        feed.lastHeartbeatIso = new Date().toISOString();
      } else if (action === 'INJECT_STALE') {
        feed.enabled = true;
        feed.status = 'DEGRADED';
        feed.latencyMs = 940;
        feed.droppedPackets += 3;
        feed.qualityScorePct = Number(Math.max(92.0, feed.qualityScorePct - 0.8).toFixed(2));
        const staleEvent: DataQualityEvent = {
          id: `DQ-${Date.now().toString().slice(-6)}`,
          timestamp: new Date().toISOString(),
          feedId: feed.feedId,
          venueSymbol: feed.assetClasses[0] || 'MULTI',
          canonicalSymbol: feed.feedId,
          ruleViolated: 'STALE_FEED',
          rawPrice: 0,
          referencePrice: 0,
          severity: 'CRITICAL',
          actionTaken: 'FLAGGED',
          details: `Heartbeat latency ${feed.latencyMs}ms exceeded ${runtime.marketInfraState.maxStaleMs}ms watchdog threshold`,
        };
        runtime.marketInfraState.qualityEvents = [
          staleEvent,
          ...runtime.marketInfraState.qualityEvents.slice(0, 29),
        ];
        runtime.marketInfraState.totalTicksQuarantined += 1;
        runtime.broadcastMarketMessage(
          {
            type: 'QUALITY_EVENT',
            event: staleEvent,
            feeds: runtime.marketInfraState.feeds,
            stats: computeAggregateIngestionStats(runtime),
          },
          'PUBLIC'
        );
      } else {
        return res.status(400).json({ success: false, error: 'Invalid feed action.' });
      }

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: `MARKET_FEED_${String(action)}`,
        details: `Feed ${feedId} -> ${feed.status}`,
        plane: 'P5_DATA_PLANE',
      });

      runtime.broadcastMarketMessage(
        {
          type: 'FEED_STATUS',
          feeds: runtime.marketInfraState.feeds,
          stats: computeAggregateIngestionStats(runtime),
        },
        'PUBLIC'
      );

      return res.json({
        success: true,
        feed,
        feeds: runtime.marketInfraState.feeds,
        stats: computeAggregateIngestionStats(runtime),
      });
    }
  );

  app.post(
    '/api/market/quality-config',
    runtime.requirePermission('MARKET_QUALITY_CONFIG') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const collarBps = Number(req.body?.collarBps);
      const maxStaleMs = Number(req.body?.maxStaleMs);
      if (Number.isFinite(collarBps) && collarBps >= 10 && collarBps <= 2000) {
        runtime.marketInfraState.collarBps = Math.round(collarBps);
      }
      if (Number.isFinite(maxStaleMs) && maxStaleMs >= 100 && maxStaleMs <= 10000) {
        runtime.marketInfraState.maxStaleMs = Math.round(maxStaleMs);
      }
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'MARKET_QUALITY_CONFIG_UPDATED',
        details: `collarBps=${runtime.marketInfraState.collarBps}, maxStaleMs=${runtime.marketInfraState.maxStaleMs}`,
        plane: 'P5_DATA_PLANE',
      });
      return res.json({
        success: true,
        collarBps: runtime.marketInfraState.collarBps,
        maxStaleMs: runtime.marketInfraState.maxStaleMs,
      });
    }
  );

  app.post(
    '/api/market/ingest',
    runtime.requireAuth as express.RequestHandler,
    (req, res) => {
      const body = req.body ?? {};
      const feedId = typeof body.feedId === 'string' ? body.feedId : 'BINANCE_INST';
      const venueSymbol = typeof body.venueSymbol === 'string' ? body.venueSymbol : 'BTCUSDT';
      const feed =
        runtime.marketInfraState.feeds.find((f) => f.feedId === feedId) ??
        runtime.marketInfraState.feeds[0];

      const canonicalAssetSymbol = resolveCanonicalAssetSymbol(venueSymbol);
      const matchingAsset =
        runtime.marketInfraState.assets.find((a) => a.symbol === canonicalAssetSymbol) ??
        runtime.marketInfraState.assets[0];

      const referencePrice =
        typeof body.referencePrice === 'number' &&
        Number.isFinite(body.referencePrice) &&
        body.referencePrice > 0
          ? body.referencePrice
          : matchingAsset.price;
      const rawPrice = Number(body.rawPrice);
      const rawQuantity = body.rawQuantity === undefined ? 1.25 : Number(body.rawQuantity);
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_RAW_PRICE',
          reason: 'rawPrice must be a finite positive number.',
        });
      }
      if (!Number.isFinite(rawQuantity) || rawQuantity <= 0) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_RAW_QUANTITY',
          reason: 'rawQuantity must be a finite positive number.',
        });
      }
      const sequence =
        typeof body.sequence === 'number' && Number.isFinite(body.sequence)
          ? body.sequence
          : feed.lastSeq + 1;
      const latencyMs =
        typeof body.latencyMs === 'number' && Number.isFinite(body.latencyMs) && body.latencyMs >= 0
          ? body.latencyMs
          : feed.latencyMs;

      const evaluation = evaluateTickIngestion({
        feedId: feed.feedId,
        venueSymbol,
        rawPrice,
        rawQuantity,
        referencePrice,
        collarBps: runtime.marketInfraState.collarBps,
        sequence,
        lastSequence: feed.lastSeq,
        latencyMs,
        maxStaleMs: runtime.marketInfraState.maxStaleMs,
        currencyQuote: typeof body.currencyQuote === 'string' ? body.currencyQuote : 'USDT',
      });

      if (!evaluation.accepted && evaluation.qualityEvent) {
        feed.droppedPackets += 1;
        feed.qualityScorePct = Number(Math.max(90, feed.qualityScorePct - 0.15).toFixed(2));
        runtime.marketInfraState.totalTicksQuarantined += 1;
        runtime.marketInfraState.qualityEvents = [
          evaluation.qualityEvent,
          ...runtime.marketInfraState.qualityEvents.slice(0, 29),
        ];

        runtime.recordEventAndOutbox(
          'MARKET_DATA_QUARANTINED',
          'DATA_QUALITY',
          evaluation.qualityEvent.id,
          {
            feedId: feed.feedId,
            venueSymbol,
            canonicalSymbol: matchingAsset.symbol,
            ruleViolated: evaluation.qualityEvent.ruleViolated,
            rawPrice,
            referencePrice,
          }
        );
        runtime.persistServerState();

        runtime.broadcastMarketMessage({
          type: 'QUALITY_EVENT',
          event: evaluation.qualityEvent,
          feeds: runtime.marketInfraState.feeds,
          stats: computeAggregateIngestionStats(runtime),
        });

        return res.status(422).json({
          success: false,
          quarantined: true,
          event: evaluation.qualityEvent,
          stages: evaluation.normalized,
          stats: computeAggregateIngestionStats(runtime),
        });
      }

      feed.lastSeq = sequence;
      feed.lastHeartbeatIso = new Date().toISOString();
      runtime.marketInfraState.totalTicksNormalized += 1;

      const tickRecord: NormalizedTickRecord = {
        seq: sequence,
        tsUtc: evaluation.normalized.s3.aligned_utc,
        canonicalSymbol: evaluation.normalized.s1.canonical_symbol,
        venueId: feed.feedId,
        priceUsd: evaluation.normalized.s5.final_normalized_price_usd,
        quantity: evaluation.normalized.s2.scaled_quantity,
        notionalUsd: evaluation.normalized.s5.final_notional_usd,
        spreadBps: matchingAsset.spreadBps,
        qualityScore: 1.0,
      };
      runtime.marketInfraState.tickRingBuffer = [
        ...runtime.marketInfraState.tickRingBuffer.slice(-199),
        tickRecord,
      ];

      runtime.broadcastMarketMessage({
        type: 'INGEST_CONFIRMED',
        tick: tickRecord,
        totalTicksNormalized: runtime.marketInfraState.totalTicksNormalized,
        stats: computeAggregateIngestionStats(runtime),
      });

      return res.json({
        success: true,
        quarantined: false,
        tick: tickRecord,
        stages: evaluation.normalized,
        stats: computeAggregateIngestionStats(runtime),
      });
    }
  );
}
