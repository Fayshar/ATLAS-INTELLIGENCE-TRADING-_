import { buildEventRiskWindowFromMacroEvent } from '../../domain/fundamentalEvents.ts';
import {
  pollTier1FundamentalConnectors,
  type Tier1PollResult,
} from '../../lib/fundamentalConnectors.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import type { ManagedWorkerHandle } from '../../workers/workerRuntime.ts';

export interface FundamentalSyncSummary {
  fetchedAtIso: string;
  recordedCount: number;
  supersededCount: number;
  quarantinedCount: number;
  duplicateSkippedCount: number;
  eventWindowsSynced: number;
  connectorStatuses: Tier1PollResult['connectorStatuses'];
}

export async function syncFundamentalDataOnce(
  runtime: AtlasRuntime,
  opts?: {
    cadence?: 'ALL' | 'FAST_MACRO' | 'SLOW_STRUCTURAL';
    injectedResult?: Tier1PollResult;
  }
): Promise<FundamentalSyncSummary> {
  const registry = runtime.fundamentalStore.getSources();
  const pollResult =
    opts?.injectedResult ??
    (await pollTier1FundamentalConnectors({
      registry,
      cadence: opts?.cadence ?? 'ALL',
    }));

  let recordedCount = 0;
  let supersededCount = 0;
  let quarantinedCount = 0;
  let duplicateSkippedCount = 0;

  for (const input of pollResult.observations) {
    const res = runtime.fundamentalStore.recordObservation(input);
    if (res.duplicateSkipped) {
      duplicateSkippedCount += 1;
      continue;
    }
    if (res.quarantined) {
      quarantinedCount += 1;
      runtime.recordEventAndOutbox(
        'FA_OBSERVATION_QUARANTINED',
        'FUNDAMENTAL_OBSERVATION',
        res.observation.observationId,
        {
          observationId: res.observation.observationId,
          sourceId: res.observation.sourceId,
          seriesId: res.observation.seriesId,
          reasons: res.observation.quarantineReasons,
        },
        {
          sourceModule: 'FUNDAMENTAL_ANALYSIS',
          correlationId: res.observation.observationId,
          canonicalSymbol: res.observation.canonicalSymbol,
          severity: 'WARNING',
        }
      );
    } else {
      recordedCount += 1;
      runtime.recordEventAndOutbox(
        'FA_OBSERVATION_RECORDED',
        'FUNDAMENTAL_OBSERVATION',
        res.observation.observationId,
        {
          observationId: res.observation.observationId,
          sourceId: res.observation.sourceId,
          seriesId: res.observation.seriesId,
          canonicalSymbol: res.observation.canonicalSymbol,
          epistemicStatus: res.observation.epistemicStatus,
        },
        {
          sourceModule: 'FUNDAMENTAL_ANALYSIS',
          correlationId: res.observation.observationId,
          canonicalSymbol: res.observation.canonicalSymbol,
        }
      );
    }

    if (res.supersededPriorId) {
      supersededCount += 1;
      runtime.recordEventAndOutbox(
        'FA_OBSERVATION_SUPERSEDED',
        'FUNDAMENTAL_OBSERVATION',
        res.supersededPriorId,
        {
          supersededObservationId: res.supersededPriorId,
          replacingObservationId: res.observation.observationId,
        },
        {
          sourceModule: 'FUNDAMENTAL_ANALYSIS',
          correlationId: res.supersededPriorId,
          canonicalSymbol: res.observation.canonicalSymbol,
        }
      );
    }
  }

  let eventWindowsSynced = 0;
  for (const win of pollResult.eventWindows) {
    runtime.fundamentalStore.upsertEventWindow(win);
    eventWindowsSynced += 1;
  }

  // Ensure configured macro events are always mirrored into fundamental event-risk windows
  const existingIds = new Set(
    runtime.fundamentalStore.getEventWindows({ includeResolvedOrCanceled: true }).map((w) => w.eventId)
  );
  for (const macro of runtime.configuredMacroEvents) {
    if (!existingIds.has(macro.eventId)) {
      runtime.fundamentalStore.upsertEventWindow(buildEventRiskWindowFromMacroEvent(macro));
      eventWindowsSynced += 1;
    }
  }

  runtime.fundamentalStore.setLastSyncSummary(
    pollResult.fetchedAtIso,
    pollResult.connectorStatuses
  );

  if (recordedCount > 0 || quarantinedCount > 0) {
    runtime.appendServerAudit({
      actor: 'FUNDAMENTAL_SYNC_WORKER',
      action: 'TIER1_FUNDAMENTAL_SYNC',
      details: `Recorded=${recordedCount}, Superseded=${supersededCount}, Quarantined=${quarantinedCount}, Skipped=${duplicateSkippedCount}`,
      plane: 'P3_INTELLIGENCE',
    });
  }

  return {
    fetchedAtIso: pollResult.fetchedAtIso,
    recordedCount,
    supersededCount,
    quarantinedCount,
    duplicateSkippedCount,
    eventWindowsSynced,
    connectorStatuses: pollResult.connectorStatuses,
  };
}

export function startFundamentalPollWorker(runtime: AtlasRuntime): NodeJS.Timeout | null {
  if (process.env.ATLAS_DISABLE_EXTERNAL_MARKET_POLL === 'true') {
    return null;
  }

  // Initial asynchronous boot sync after 2.5s so server listen never blocks
  const bootTimer = setTimeout(() => {
    void syncFundamentalDataOnce(runtime, { cadence: 'ALL' }).catch(() => undefined);
  }, 2_500);
  bootTimer.unref?.();

  let fastTickCount = 0;
  // Dual-cadence: 15 min fast macro/RSS, 6h (every 24 ticks) full structural (EDGAR/CFTC/EIA)
  const interval = setInterval(() => {
    fastTickCount += 1;
    const cadence = fastTickCount % 24 === 0 ? 'ALL' : 'FAST_MACRO';
    void syncFundamentalDataOnce(runtime, { cadence }).catch(() => undefined);
  }, 15 * 60_000);
  interval.unref?.();
  return interval;
}

export function startManagedFundamentalPollWorker(
  runtime: AtlasRuntime
): ManagedWorkerHandle | null {
  if (process.env.ATLAS_DISABLE_EXTERNAL_MARKET_POLL === 'true') {
    return null;
  }

  let running = false;
  let stopped = false;
  let runs = 0;
  let errors = 0;
  let lastRunAtUtc: string | null = null;
  let lastDurationMs = 0;
  let fastTickCount = 0;

  const execute = async (cadence: 'ALL' | 'FAST_MACRO') => {
    if (stopped || running) return;
    running = true;
    const started = performance.now();
    try {
      await syncFundamentalDataOnce(runtime, { cadence });
      runs += 1;
      lastRunAtUtc = new Date().toISOString();
    } catch {
      errors += 1;
    } finally {
      lastDurationMs = Number((performance.now() - started).toFixed(2));
      running = false;
    }
  };

  const bootTimer = setTimeout(() => {
    void execute('ALL');
  }, 2_500);
  bootTimer.unref?.();

  const intervalMs = 15 * 60_000;
  const interval = setInterval(() => {
    fastTickCount += 1;
    const cadence = fastTickCount % 24 === 0 ? 'ALL' : 'FAST_MACRO';
    void execute(cadence);
  }, intervalMs);
  interval.unref?.();

  return {
    workerId: 'fundamental-poll',
    intervalMs,
    stop: () => {
      stopped = true;
      clearTimeout(bootTimer);
      clearInterval(interval);
    },
    getStats: () => ({
      runs,
      errors,
      lastRunAtUtc,
      lastDurationMs,
    }),
  };
}
