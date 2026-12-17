// Spec Sec 06/07: Hardened Outbox Relay Worker with Lease Recovery & Exponential Backoff
import type { AtlasEventEnvelope, OutboxEventRecord } from '../../domain/eventOutboxCatalog.ts';
import { startManagedWorker, type ManagedWorkerHandle } from '../../workers/workerRuntime.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

export type OutboxDispatcher = (
  record: OutboxEventRecord,
  envelope: AtlasEventEnvelope | undefined
) => Promise<void> | void;

const MAX_OUTBOX_ATTEMPTS = 3;
const LEASE_TIMEOUT_MS = 30_000;
const inFlightOutboxFlushes = new WeakSet<AtlasRuntime>();

export interface OutboxFlushOptions {
  respectBackoff?: boolean;
  nowMs?: number;
}

export async function flushOutboxPending(
  runtime: AtlasRuntime,
  customDispatcher?: OutboxDispatcher,
  options: OutboxFlushOptions = {}
): Promise<{
  processedCount: number;
  publishedCount: number;
  deadLetteredCount: number;
  pendingCount: number;
}> {
  if (inFlightOutboxFlushes.has(runtime)) {
    return {
      processedCount: 0,
      publishedCount: 0,
      deadLetteredCount: 0,
      pendingCount: runtime.outboxEvents.filter((rec) => rec.status === 'PENDING').length,
    };
  }
  inFlightOutboxFlushes.add(runtime);
  try {
    const nowMs = options.nowMs ?? Date.now();
  const pending = runtime.outboxEvents.filter((rec) => {
    if (rec.status !== 'PENDING') return false;
    const recAny = rec as OutboxEventRecord & { nextRetryAtMs?: number; inFlightSinceMs?: number };
    // Recover expired worker lease
    if (recAny.inFlightSinceMs && nowMs - recAny.inFlightSinceMs < LEASE_TIMEOUT_MS) {
      return false;
    }
    if (options.respectBackoff && recAny.nextRetryAtMs && nowMs < recAny.nextRetryAtMs) {
      return false;
    }
    return true;
  });

  if (pending.length === 0) {
    return {
      processedCount: 0,
      publishedCount: 0,
      deadLetteredCount: 0,
      pendingCount: runtime.outboxEvents.filter((rec) => rec.status === 'PENDING').length,
    };
  }

  let publishedCount = 0;
  let deadLetteredCount = 0;
  let changed = false;

  // Dispatch oldest pending events first
  for (const record of [...pending].reverse()) {
    const recExt = record as OutboxEventRecord & { nextRetryAtMs?: number; inFlightSinceMs?: number };
    recExt.inFlightSinceMs = nowMs;
    record.attempts += 1;
    changed = true;
    const matchedEnvelope =
      record.envelope ??
      runtime.eventBusLog.find(
        (e) =>
          (record.eventId && e.eventId === record.eventId) ||
          (e.aggregateId === record.aggregateId &&
            e.eventType === record.eventType &&
            e.occurredAtIso === record.createdAtIso)
      );

    try {
      if (customDispatcher) {
        await customDispatcher(record, matchedEnvelope);
      } else {
        runtime.broadcastMarketMessage(
          {
            type: 'OUTBOX_EVENT_PUBLISHED',
            outboxId: record.outboxId,
            eventId: matchedEnvelope?.eventId ?? record.eventId,
            correlationId: matchedEnvelope?.correlationId ?? record.correlationId,
            eventType: record.eventType,
            aggregateType: record.aggregateType,
            aggregateId: record.aggregateId,
            occurredAtIso: record.createdAtIso,
            envelope: matchedEnvelope,
          },
          'AUTHENTICATED_PRIVATE'
        );
      }

      const publishedMs = Date.now();
      const createdMs = Date.parse(record.createdAtIso) || publishedMs;
      const lagMs = Math.max(0, publishedMs - createdMs);
      record.consumerLagMs = lagMs;
      runtime.mccMetrics.lastConsumerLagMs = lagMs;
      if (lagMs > 250) {
        runtime.mccMetrics.delayedEventsCount += 1;
        if (matchedEnvelope) matchedEnvelope.outcome = 'DELAYED';
      }
      record.status = 'PUBLISHED';
      record.publishedAtIso = new Date(publishedMs).toISOString();
      record.lastError = undefined;
      delete recExt.inFlightSinceMs;
      delete recExt.nextRetryAtMs;
      publishedCount += 1;
      runtime.metrics.outboxDispatchedCount += 1;
    } catch (err) {
      delete recExt.inFlightSinceMs;
      record.lastError = err instanceof Error ? err.message : 'Outbox dispatch failure';
      runtime.mccMetrics.errorEventsCount += 1;
      if (record.attempts >= MAX_OUTBOX_ATTEMPTS) {
        record.status = 'DEAD_LETTER';
        record.deadLetteredAtIso = new Date().toISOString();
        if (matchedEnvelope) {
          matchedEnvelope.outcome = 'DEAD_LETTERED';
          matchedEnvelope.severity = 'CRITICAL';
        }
        deadLetteredCount += 1;
        runtime.metrics.outboxDeadLetterCount += 1;
      } else {
        if (matchedEnvelope) matchedEnvelope.outcome = 'FAILED';
        const backoffMs = Math.min(30_000, 1000 * Math.pow(2, record.attempts - 1));
        recExt.nextRetryAtMs = nowMs + backoffMs;
      }
    }
  }

  if (changed) {
    runtime.persistServerState();
  }

    const remainingPending = runtime.outboxEvents.filter((rec) => rec.status === 'PENDING').length;
    return {
      processedCount: pending.length,
      publishedCount,
      deadLetteredCount,
      pendingCount: remainingPending,
    };
  } finally {
    inFlightOutboxFlushes.delete(runtime);
  }
}

export function startOutboxRelayWorker(runtime: AtlasRuntime, intervalMs: number = 1500) {
  const timer = setInterval(() => {
    void flushOutboxPending(runtime, undefined, { respectBackoff: true }).catch(() => undefined);
  }, intervalMs);
  timer.unref?.();
  return timer;
}

export function startManagedOutboxRelayWorker(
  runtime: AtlasRuntime,
  options: { intervalMs?: number } = {}
): ManagedWorkerHandle {
  return startManagedWorker({
    workerId: 'outbox-relay',
    intervalMs: options.intervalMs ?? 1500,
    runImmediately: false,
    tick: async () => {
      await flushOutboxPending(runtime, undefined, { respectBackoff: true });
    },
  });
}
