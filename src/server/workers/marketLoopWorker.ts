import { WebSocket } from 'ws';
import type { Order, TradeTick } from '../../types/atlas.ts';
import {
  advanceWorkingOrderSlice,
  matchPaperOrder,
} from '../../domain/paperTradingEngine.ts';
import {
  MarketTimeframe,
  TIMEFRAME_INTERVAL_MS,
} from '../../domain/marketInfrastructure.ts';
import { resolveAdapterIdForSymbol } from '../../domain/brokerIntegration.ts';
import { evaluateGmosSessionWindow } from '../../domain/gmosCalendar.ts';
import { buildDrawdownIncident } from '../../domain/stateConsistencyInvariants.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import {
  computeAggregateIngestionStats,
  getAssetOrderBook,
  hydrateLiveCandlesForRuntime,
  isFeedActiveForAsset,
  syncExternalMarketsOnce,
} from '../services/marketEngineService.ts';
import { computeLiveArateSnapshot } from '../services/quantIntelService.ts';
import {
  buildLiveDynamicRoadmapProgress,
  computeSloSnapshot,
} from '../services/productionService.ts';
import { runAutopilotCycle } from '../services/autopilotService.ts';
import { stepAutonomousProgression } from '../services/autonomousProgressionService.ts';
import { evaluateAndEnforceCloudWatchdog } from '../services/cloudAutonomyService.ts';
import { runAaciSupervisorSweep } from '../../application/useCases/intelligence/EvaluateIntelligence.ts';
import { listL1CopilotProposals } from '../services/l1CopilotService.ts';
import { autoApproveNonCashAaciQueue } from '../services/aaciService.ts';
import { runAutonomousSelfInterrogationCycle } from '../services/autonomousInterrogationService.ts';
import { startManagedWorker, type ManagedWorkerHandle } from '../../workers/workerRuntime.ts';
import { flushOutboxPending } from './outboxRelayWorker.ts';

export function applyAtrRatchetTrailingStops(
  runtime: AtlasRuntime,
  _nowMs: number = Date.now()
): number {
  if (
    runtime.systemState.killSwitchActive ||
    runtime.masterScreenConfig.trailMode !== 'ATR_RATCHET'
  ) {
    return 0;
  }

  let ratcheted = 0;
  for (const lot of runtime.paperTradingState.lots) {
    if (Math.abs(lot.quantity) <= 1e-10 || typeof lot.stopPrice !== 'number') continue;
    const asset = runtime.marketInfraState.assets.find((a) => a.symbol === lot.symbol);
    if (!asset || !Number.isFinite(asset.price) || asset.price <= 0) continue;

    const arateAtr = runtime.arateSnapshotsBySymbol[lot.symbol]?.indicators.atr14;
    const atr14 =
      typeof arateAtr === 'number' && Number.isFinite(arateAtr) && arateAtr > 0
        ? arateAtr
        : Math.max(1e-6, Math.abs(asset.price * 0.005));

    const isLong = lot.quantity > 0;
    const factor = 10 ** asset.decimals;

    if (isLong && asset.price - lot.avgEntryPrice >= 0.75 * atr14) {
      const candidate = Math.max(
        lot.stopPrice,
        lot.avgEntryPrice + 0.05 * atr14,
        asset.price - 1.2 * atr14
      );
      const bounded = Math.min(candidate, asset.price - 0.05 * atr14);
      const nextStop = Math.round(bounded * factor) / factor;
      if (nextStop > lot.stopPrice && nextStop < asset.price) {
        const prevStop = lot.stopPrice;
        lot.stopPrice = nextStop;
        ratcheted += 1;
        runtime.appendServerAudit({
          actor: 'ATR_RATCHET_GUARD',
          action: 'ATR_RATCHET_STOP_TIGHTENED',
          details: `${lot.symbol} LONG SL ratcheted ${prevStop} -> ${nextStop} (mark=${asset.price}, ATR14=${atr14.toFixed(asset.decimals)})`,
          plane: 'P4_EXECUTION',
        });
      }
    } else if (!isLong && lot.avgEntryPrice - asset.price >= 0.75 * atr14) {
      const candidate = Math.min(
        lot.stopPrice,
        lot.avgEntryPrice - 0.05 * atr14,
        asset.price + 1.2 * atr14
      );
      const bounded = Math.max(candidate, asset.price + 0.05 * atr14);
      const nextStop = Math.round(bounded * factor) / factor;
      if (nextStop < lot.stopPrice && nextStop > asset.price) {
        const prevStop = lot.stopPrice;
        lot.stopPrice = nextStop;
        ratcheted += 1;
        runtime.appendServerAudit({
          actor: 'ATR_RATCHET_GUARD',
          action: 'ATR_RATCHET_STOP_TIGHTENED',
          details: `${lot.symbol} SHORT SL ratcheted ${prevStop} -> ${nextStop} (mark=${asset.price}, ATR14=${atr14.toFixed(asset.decimals)})`,
          plane: 'P4_EXECUTION',
        });
      }
    }
  }

  return ratcheted;
}

export function evaluateOpenPaperBrackets(runtime: AtlasRuntime, nowMs: number = Date.now()): number {
  if (runtime.systemState.killSwitchActive) return 0;
  let exitsTriggered = 0;

  for (const lot of runtime.paperTradingState.lots) {
    if (Math.abs(lot.quantity) <= 1e-10) continue;
    const stopPx = lot.stopPrice;
    const tpPx = lot.takeProfitPrice;
    if (stopPx === undefined && tpPx === undefined) continue;

    const asset = runtime.marketInfraState.assets.find((a) => a.symbol === lot.symbol);
    if (!asset || !Number.isFinite(asset.price) || asset.price <= 0) continue;

    const isLong = lot.quantity > 0;
    // Pessimistic SL-first check
    const stopHit =
      typeof stopPx === 'number' &&
      (isLong ? asset.price <= stopPx : asset.price >= stopPx);
    const tpHit =
      !stopHit &&
      typeof tpPx === 'number' &&
      (isLong ? asset.price >= tpPx : asset.price <= tpPx);

    if (!stopHit && !tpHit) continue;

    const closeSide: 'BUY' | 'SELL' = isLong ? 'SELL' : 'BUY';
    const closeQty = Math.abs(lot.quantity);
    const adapterId = resolveAdapterIdForSymbol(asset.symbol);
    const assetBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
    const match = matchPaperOrder(
      {
        symbol: asset.symbol,
        side: closeSide,
        type: 'MARKET',
        quantity: closeQty,
        price: asset.price,
        executionMode: 'AUTO',
      },
      asset,
      { orderBook: assetBook }
    );

    const exitReason = stopHit ? ('STOP_LOSS' as const) : ('TAKE_PROFIT' as const);
    const orderId = `ORD-${stopHit ? 'SL' : 'TP'}-${nowMs.toString().slice(-6)}-${Math.floor(Math.random() * 89 + 10)}`;
    runtime.systemState.ordersCount += 1;
    const fill = runtime.recordPaperFill({
      orderId,
      asset,
      side: closeSide,
      type: 'MARKET',
      quantity: closeQty,
      executedPrice: match.executedPrice ?? asset.price,
      feeBps: match.feeBps,
      feeUsd: match.feeUsd,
      slippageBps: match.slippageBps,
      venue: adapterId,
      executionMode: 'AUTO',
      strategyId: lot.strategyId,
      regime: lot.regime,
      exitReason,
    });

    runtime.appendServerAudit({
      actor: 'OMS_BRACKET_GUARD',
      action: `PAPER_${exitReason}_TRIGGERED`,
      details: `${orderId}: ${closeSide} ${closeQty} ${asset.symbol} @ ${fill.executedPrice} (${exitReason}, PnL=${fill.realizedPnlDeltaUsd.toFixed(2)}, R=${fill.realizedR ?? 'N/A'})`,
      plane: 'P4_EXECUTION',
    });
    exitsTriggered += 1;
  }

  return exitsTriggered;
}

function createMarketLoopTickRunner(runtime: AtlasRuntime): () => void {
  runtime.cloudAutonomyState.lastBootResumedAtUtc = new Date().toISOString();
  runtime.cloudAutonomyState.lastHeartbeatUtc = runtime.cloudAutonomyState.lastBootResumedAtUtc;
  void syncExternalMarketsOnce(runtime).catch(() => undefined);
  void hydrateLiveCandlesForRuntime(runtime).catch(() => undefined);
  let pollTickCounter = 0;
  const candleLastBucketMs = new Map<string, number>();

  return () => {
    pollTickCounter += 1;
    if (pollTickCounter % 10 === 0) {
      void syncExternalMarketsOnce(runtime).catch(() => undefined);
      if (Object.keys(runtime.strategyResearchState.datasets).length < 4) {
        void hydrateLiveCandlesForRuntime(runtime).catch(() => undefined);
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    runtime.cloudAutonomyState.lastHeartbeatUtc = nowIso;
    runtime.marketInfraState.feeds = runtime.marketInfraState.feeds.map((feed) => {
      if (!feed.enabled || feed.status === 'DISCONNECTED') return feed;
      const jitterLatency = Number(
        Math.max(
          1.2,
          feed.latencyMs + (Math.random() - 0.5) * (feed.status === 'DEGRADED' ? 30 : 1.4)
        ).toFixed(1)
      );
      return {
        ...feed,
        lastSeq: feed.lastSeq + Math.floor(Math.random() * 6 + 1),
        latencyMs: jitterLatency,
        lastHeartbeatIso: nowIso,
      };
    });

    runtime.marketInfraState.assets = runtime.marketInfraState.assets.map((asset) => {
      if (!isFeedActiveForAsset(runtime, asset)) return asset;
      const gmos = evaluateGmosSessionWindow({
        utcMs: nowMs,
        assetClass: asset.category,
        symbol: asset.symbol,
      });
      if (gmos.equityOrCmeMarketClosed || asset.sessionClosed || asset.feedSource === 'SESSION_CLOSED') {
        return {
          ...asset,
          feedSource: 'SESSION_CLOSED' as const,
          sessionClosed: true,
        };
      }
      const lastExtMs = asset.lastExternalSyncIso ? Date.parse(asset.lastExternalSyncIso) : 0;
      const isLiveFresh = asset.feedSource === 'LIVE_PUBLIC_API' && nowMs - lastExtMs < 30_000;
      if (isLiveFresh) {
        return asset;
      }
      const volatility = asset.price * (asset.category === 'Crypto' ? 0.00055 : 0.00018);
      const delta = (Math.random() - 0.49) * volatility;
      const newPrice = Number((asset.price + delta).toFixed(asset.decimals));
      return {
        ...asset,
        price: newPrice,
        high24h: Math.max(asset.high24h, newPrice),
        low24h: Math.min(asset.low24h, newPrice),
        feedSource: 'SIMULATED_RANDOM_WALK',
        sessionClosed: false,
      };
    });

    const leadAsset = runtime.marketInfraState.assets[0];
    if (isFeedActiveForAsset(runtime, leadAsset)) {
      const leadTrade: TradeTick = {
        id: `TRD-${Date.now().toString().slice(-5)}`,
        time: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        price: leadAsset.price,
        size: Number((Math.random() * 1.6 + 0.12).toFixed(3)),
        side: Math.random() >= 0.48 ? 'BUY' : 'SELL',
      };
      runtime.marketInfraState.recentTrades = [
        leadTrade,
        ...runtime.marketInfraState.recentTrades.slice(0, 11),
      ];

      const leadFeed = runtime.marketInfraState.feeds[0];
      runtime.marketInfraState.totalTicksNormalized += 1;
      runtime.marketInfraState.tickRingBuffer = [
        ...runtime.marketInfraState.tickRingBuffer.slice(-199),
        {
          seq: leadFeed.lastSeq,
          tsUtc: nowIso,
          observedAtIso: nowIso,
          receivedAtIso: nowIso,
          ingestionSkewMs: 0,
          canonicalSymbol: leadAsset.symbol.replace('/', '-'),
          venueId: leadFeed.feedId,
          priceUsd: leadAsset.price,
          quantity: leadTrade.size,
          notionalUsd: Number((leadAsset.price * leadTrade.size).toFixed(2)),
          spreadBps: leadAsset.spreadBps,
          qualityScore: 1.0,
        },
      ];
    }

    // Record rolling close history for Stage 3 correlation & quant analytics (active open sessions only)
    for (const asset of runtime.marketInfraState.assets) {
      if (!isFeedActiveForAsset(runtime, asset)) continue;
      if (asset.sessionClosed || asset.feedSource === 'SESSION_CLOSED') continue;
      const arr = runtime.quantIntelState.priceHistoryMap[asset.symbol] ?? [];
      arr.push(asset.price);
      if (arr.length > 90) arr.shift();
      runtime.quantIntelState.priceHistoryMap[asset.symbol] = arr;
    }

    // Update latest candle close or roll into next closed timeframe bucket (active open sessions only)
    for (const [key, series] of runtime.marketInfraState.candlesCache.entries()) {
      const [sym, tfRaw] = key.split('::');
      const tf = (tfRaw as MarketTimeframe) || '15M';
      const intervalMs = TIMEFRAME_INTERVAL_MS[tf] ?? 15 * 60 * 1000;
      const currentBucketStart = Math.floor(nowMs / intervalMs) * intervalMs;
      const asset = runtime.marketInfraState.assets.find((a) => a.symbol === sym);
      if (
        asset &&
        series.length > 0 &&
        isFeedActiveForAsset(runtime, asset) &&
        !asset.sessionClosed &&
        asset.feedSource !== 'SESSION_CLOSED'
      ) {
        const prevBucketStart = candleLastBucketMs.get(key) ?? currentBucketStart;
        candleLastBucketMs.set(key, currentBucketStart);
        if (currentBucketStart > prevBucketStart) {
          const ts = new Date(currentBucketStart);
          const time =
            tf === '1D'
              ? ts.toLocaleDateString([], { month: 'short', day: 'numeric' })
              : ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          series.push({
            time,
            open: asset.price,
            high: asset.price,
            low: asset.price,
            close: asset.price,
            volume: 1,
          });
          if (series.length > 180) series.shift();
        } else {
          const last = series[series.length - 1];
          last.close = asset.price;
          last.high = Math.max(last.high, asset.price);
          last.low = Math.min(last.low, asset.price);
          last.volume += 1;
        }
      }
    }

    // Tighten profit-locking trailing stops via ATR Ratchet before OCO SL/TP bracket checks
    applyAtrRatchetTrailingStops(runtime, nowMs);

    // Evaluate paper OCO SL/TP brackets against latest prices (pessimistic SL-first)
    evaluateOpenPaperBrackets(runtime, nowMs);

    // Keep lead asset ARATE real-time snapshot warm
    if (leadAsset && isFeedActiveForAsset(runtime, leadAsset)) {
      computeLiveArateSnapshot(runtime, leadAsset.symbol, '15M');
    }

    // Stage 5: Match resting LIMIT, TWAP, and ICEBERG working orders progressively against L2 depth
    const autoFilledOrders: Array<{
      orderId: string;
      symbol: string;
      executedPrice: number;
      side: 'BUY' | 'SELL';
      quantity: number;
      venue: string;
    }> = [];
    if (!runtime.systemState.killSwitchActive && runtime.paperTradingState.workingOrders.length > 0) {
      const remaining: Order[] = [];
      for (const wo of runtime.paperTradingState.workingOrders) {
        const asset = runtime.marketInfraState.assets.find((a) => a.symbol === wo.symbol);
        if (!asset) {
          remaining.push(wo);
          continue;
        }
        const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
        const adv = advanceWorkingOrderSlice({
          workingOrder: wo,
          asset,
          orderBook,
          nowMs,
        });
        if (adv) {
          runtime.recordPaperFill({
            orderId: wo.id,
            asset,
            side: wo.side,
            type: wo.type,
            quantity: adv.filledThisTickQty,
            executedPrice: adv.executedPrice,
            feeBps: wo.feeBps,
            feeUsd: adv.feeUsd,
            slippageBps: adv.slippageBps,
            venue: wo.venue,
            executionMode: wo.executionMode,
          });
          autoFilledOrders.push({
            orderId: wo.id,
            symbol: wo.symbol,
            executedPrice: adv.executedPrice,
            side: wo.side,
            quantity: adv.filledThisTickQty,
            venue: wo.venue,
          });
          if (adv.updatedOrder) {
            remaining.push(adv.updatedOrder);
          }
        } else {
          remaining.push(wo);
        }
      }
      runtime.paperTradingState.workingOrders = remaining;
    }

    if (autoFilledOrders.length > 0) {
      runtime.appendServerAudit({
        actor: 'OMS_MATCHER',
        action: 'WORKING_ORDERS_AUTO_FILLED',
        details: autoFilledOrders
          .map((o) => `${o.orderId} ${o.side} ${o.quantity} ${o.symbol} @ ${o.executedPrice}`)
          .join('; '),
        plane: 'P4_EXECUTION',
      });
    }

    // Recompute live portfolio risk metrics & check post-trade daily drawdown stop
    let paperPortfolio = runtime.getPaperPortfolioPayload();
    if (paperPortfolio.snapshot.dailyLossBreached && !runtime.systemState.killSwitchActive) {
      const trip = runtime.triggerKillSwitchSafely({
        actor: 'RISK_GUARDIAN',
        reason: `Daily loss limit ($${runtime.paperTradingState.limits.dailyLossLimitUsd.toLocaleString()}) breached.`,
        nowIso,
      });
      paperPortfolio = runtime.getPaperPortfolioPayload();
      const transitionId = trip.killSwitchFsm?.lastTransitionId ?? null;
      const configuredLimit = runtime.paperTradingState.limits.dailyLossLimitUsd;
      const drawdownIncident = buildDrawdownIncident({
        realizedPnlUsd: paperPortfolio.snapshot.dailyPnlUsd,
        windowId: nowIso.slice(0, 10),
        dailyLossLimitUsd: configuredLimit,
        transitionId,
      });
      const breachReason =
        drawdownIncident?.message ??
        `Daily loss limit ($${configuredLimit.toLocaleString()}) breached.`;
      runtime.appendServerAudit({
        actor: 'RISK_GUARDIAN',
        action: 'AUTO_KILL_SWITCH_DAILY_LOSS',
        details: `${breachReason}; Kill Switch TRIGGERED [transition=${transitionId ?? 'UNLINKED'}] (${trip.preservedWorkingOrderIds.length} working orders preserved, ${trip.revokedAuthorizationIds.length} grants revoked).`,
        plane: 'P3_INTELLIGENCE',
      });
      runtime.broadcastMarketMessage(
        {
          type: 'RISK_BREACH',
          rule: 'DAILY_LOSS_STOP',
          transitionId,
          drawdownIncident,
          reason: `Automatic circuit breaker trip: ${breachReason}`,
          paperPortfolio,
          killSwitchFsm: trip.killSwitchFsm,
          serverTime: nowIso,
        },
        'AUTHENTICATED_PRIVATE'
      );
    }

    // Autonomous Closed-Loop Execution, Risk Checks & Drift Reconciliation (immediately on tick 1, then every 5 ticks ≈ 6s)
    // Runs continuously in server background regardless of whether browser clients are online or offline.
    if (pollTickCounter === 1 || pollTickCounter % 5 === 0) {
      try {
        runAutopilotCycle(runtime, { nowMs });
        evaluateAndEnforceCloudWatchdog(runtime, { nowMs });
        autoApproveNonCashAaciQueue(runtime, nowMs);
        runtime.evaluateAndPersistDualLanes();
        runAutonomousSelfInterrogationCycle(runtime, { nowMs });
        void runAaciSupervisorSweep(runtime, {
          nowMs,
          includeAiBriefing: false,
          broadcast: runtime.wsClients.size > 0,
        }).catch((err) => {
          console.warn('AACI supervisor sweep error:', err);
        });
        void stepAutonomousProgression(runtime, { nowMs }).catch((err) => {
          console.warn('Autonomous progression error:', err);
        });
        paperPortfolio = runtime.getPaperPortfolioPayload();
        if (pollTickCounter % 25 === 0) {
          runtime.persistServerState();
        }
      } catch (err) {
        console.warn('Autopilot cycle error:', err);
      }
    }

    // Stage 6: Tick connected broker adapter heartbeats & steady token-bucket refill
    runtime.brokerIntegrationState.adapters = runtime.brokerIntegrationState.adapters.map(
      (adapter) => {
        if (!adapter.enabled || adapter.sessionStatus !== 'CONNECTED') return adapter;
        const refillStep = Math.max(1, Math.round(adapter.refillPerMin / 50));
        return {
          ...adapter,
          rateLimitTokens: Math.min(
            adapter.rateLimitCapacity,
            adapter.rateLimitTokens + refillStep
          ),
          lastHeartbeatIso: nowIso,
        };
      }
    );

    if (runtime.wsClients.size > 0) {
      const wsStartNs = process.hrtime.bigint();
      const basePublicTick = {
        type: 'MARKET_TICK',
        assets: runtime.marketInfraState.assets,
        feeds: runtime.marketInfraState.feeds,
        recentTrades: runtime.marketInfraState.recentTrades,
        latestTick:
          runtime.marketInfraState.tickRingBuffer[
            runtime.marketInfraState.tickRingBuffer.length - 1
          ],
        totalTicksNormalized: runtime.marketInfraState.totalTicksNormalized,
        stats: computeAggregateIngestionStats(runtime),
        sloTelemetry: computeSloSnapshot(runtime),
        serverTime: nowIso,
      };
      const publicSerialized = JSON.stringify(basePublicTick);
      let privateSerialized: string | null = null;

      for (const client of runtime.wsClients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        if (runtime.wsClientAuth.has(client)) {
          if (!privateSerialized) {
            const masNow = runtime.getMasGovernanceState();
            privateSerialized = JSON.stringify({
              ...basePublicTick,
              autonomyLevel: masNow.autonomyLevel,
              liveTradingEnabled:
                masNow.liveTradingEnabled && process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
              activeTradingMode: runtime.systemState.activeTradingMode,
              l1CopilotSummary: listL1CopilotProposals(runtime, nowMs),
              dynamicRoadmapProgress: buildLiveDynamicRoadmapProgress(runtime),
              lastAutoProgressionNote: runtime.cloudAutonomyState.lastAutoProgressionNote,
              paperPortfolio,
              brokerOverview: runtime.getBrokerOverviewPayload(),
              autoFilledOrders,
            });
          }
          client.send(privateSerialized);
        } else {
          client.send(publicSerialized);
        }
      }
      const wsElapsedMs = Number((Number(process.hrtime.bigint() - wsStartNs) / 1e6).toFixed(3));
      runtime.mccMetrics.wsBroadcastSamplesMs.push(wsElapsedMs);
      if (runtime.mccMetrics.wsBroadcastSamplesMs.length > 200) {
        runtime.mccMetrics.wsBroadcastSamplesMs.shift();
      }
    }

    // Flush any pending outbox events asynchronously while honoring exponential backoff
    void flushOutboxPending(runtime, undefined, { respectBackoff: true }).catch(() => undefined);
  };
}

export function startMarketLoopWorker(runtime: AtlasRuntime) {
  const runTick = createMarketLoopTickRunner(runtime);
  const timer = setInterval(runTick, 1200);
  timer.unref?.();
  return timer;
}

export function startManagedMarketLoopWorker(
  runtime: AtlasRuntime,
  options: { intervalMs?: number } = {}
): ManagedWorkerHandle {
  const runTick = createMarketLoopTickRunner(runtime);
  return startManagedWorker({
    workerId: 'market-loop',
    intervalMs: options.intervalMs ?? 1200,
    runImmediately: false,
    tick: runTick,
  });
}
