import fs from 'fs';
import path from 'path';
import type {
  FundamentalEventRiskWindowV1,
  FundamentalLifecycleStatus,
} from '../domain/contracts.ts';
import {
  computeEconomicSurprise,
  type ConsensusSnapshotV1,
  type EconomicSurpriseEvaluation,
} from '../domain/fundamentalEvents.ts';
import {
  buildNormalizedFundamentalObservation,
  queryObservationsAsOfUtc,
  transitionFundamentalLifecycle,
  type BuildFundamentalObservationInput,
  type StoredFundamentalObservation,
} from '../domain/fundamentalNormalization.ts';
import {
  canRedistributeSourceData,
  createInitialFundamentalSourceRegistry,
  isWithinRetentionPolicy,
  setFundamentalSourceStatus,
  type FundamentalSourceRecord,
} from '../domain/fundamentalRegistry.ts';

type VintageJournalRecord =
  | {
      kind: 'OBSERVATION';
      recordedAtIso: string;
      observation: StoredFundamentalObservation;
    }
  | {
      kind: 'STATUS_PATCH';
      observationId: string;
      status: FundamentalLifecycleStatus;
      updatedAtIso: string;
      validUntilIso?: string;
      reason?: string;
    };

export interface ConnectorPollStatus {
  sourceId: string;
  status: 'OK' | 'SKIPPED_NO_KEY' | 'DISABLED' | 'ERROR';
  recordsIngested: number;
  message: string;
  checkedAtIso: string;
  latencyMs: number;
}

export interface FundamentalStoreDiagnostics {
  vintagesPath: string;
  consensusPath: string;
  eventsPath: string;
  registryPath: string;
  observationCount: number;
  consensusCount: number;
  eventWindowCount: number;
  corruptLinesSkipped: number;
  lastSyncAtIso: string | null;
  lastConnectorStatuses: ConnectorPollStatus[];
}

function safeEnsureDir(dirPath: string) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
}

function appendNdjsonLine(filePath: string, record: unknown) {
  safeEnsureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
}

function readNdjsonLines<T>(filePath: string): { items: T[]; corruptCount: number } {
  if (!fs.existsSync(filePath)) {
    return { items: [], corruptCount: 0 };
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const items: T[] = [];
  let corruptCount = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      items.push(JSON.parse(trimmed) as T);
    } catch {
      corruptCount += 1;
    }
  }
  return { items, corruptCount };
}

export interface FundamentalVintageStore {
  recordObservation: (input: BuildFundamentalObservationInput) => {
    observation: StoredFundamentalObservation;
    supersededPriorId?: string;
    quarantined: boolean;
    duplicateSkipped: boolean;
  };
  transitionObservationStatus: (params: {
    observationId: string;
    nextStatus: FundamentalLifecycleStatus;
    nowIso: string;
    reason?: string;
  }) => { ok: boolean; observation?: StoredFundamentalObservation; reason?: string };
  getObservations: (filter?: {
    instrumentId?: string;
    canonicalSymbol?: string;
    seriesId?: string;
    status?: FundamentalLifecycleStatus;
    includeQuarantined?: boolean;
    redistributeOnly?: boolean;
  }) => StoredFundamentalObservation[];
  queryAsOfUtc: (
    asOfIso: string,
    filter?: {
      instrumentId?: string;
      canonicalSymbol?: string;
      seriesId?: string;
      redistributeOnly?: boolean;
    }
  ) => StoredFundamentalObservation[];
  recordConsensusSnapshot: (snapshot: ConsensusSnapshotV1) => {
    snapshot: ConsensusSnapshotV1;
    duplicateSkipped: boolean;
  };
  getConsensusSnapshots: (filter?: {
    seriesId?: string;
    canonicalSymbol?: string;
  }) => ConsensusSnapshotV1[];
  evaluateSurprises: (filter?: { canonicalSymbol?: string; seriesId?: string }) => EconomicSurpriseEvaluation[];
  upsertEventWindow: (win: FundamentalEventRiskWindowV1) => FundamentalEventRiskWindowV1;
  getEventWindows: (opts?: { includeResolvedOrCanceled?: boolean }) => FundamentalEventRiskWindowV1[];
  getSources: () => FundamentalSourceRecord[];
  setSourceEnabled: (params: {
    sourceId: string;
    enabled: boolean;
    reason?: string;
    nowIso: string;
  }) => { ok: boolean; updated?: FundamentalSourceRecord; error?: string };
  pruneExpiredObservations: (nowIso: string) => number;
  setLastSyncSummary: (fetchedAtIso: string, statuses: ConnectorPollStatus[]) => void;
  getDiagnostics: () => FundamentalStoreDiagnostics;
}

export function createFundamentalVintageStore(stateFilePath: string): FundamentalVintageStore {
  const baseDir = path.dirname(path.resolve(stateFilePath));
  const vintagesPath = path.join(baseDir, 'fundamental-vintages.ndjson');
  const consensusPath = path.join(baseDir, 'fundamental-consensus.ndjson');
  const eventsPath = path.join(baseDir, 'fundamental-event-windows.ndjson');
  const registryPath = path.join(baseDir, 'fundamental-registry.json');

  const observationsMap = new Map<string, StoredFundamentalObservation>();
  const statusHistoryByObsId = new Map<
    string,
    Array<{ status: FundamentalLifecycleStatus; atIso: string; validUntilIso?: string }>
  >();
  const consensusMap = new Map<string, ConsensusSnapshotV1>();
  const eventsMap = new Map<string, FundamentalEventRiskWindowV1>();
  let sources: FundamentalSourceRecord[] = createInitialFundamentalSourceRegistry();
  let corruptLinesSkipped = 0;
  let lastSyncAtIso: string | null = null;
  let lastConnectorStatuses: ConnectorPollStatus[] = [];

  // Load registry overrides if persisted
  if (fs.existsSync(registryPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as FundamentalSourceRecord[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const merged = createInitialFundamentalSourceRegistry();
        for (const saved of parsed) {
          const idx = merged.findIndex((m) => m.sourceId === saved.sourceId);
          if (idx >= 0) {
            merged[idx] = {
              ...merged[idx],
              enabled: typeof saved.enabled === 'boolean' ? saved.enabled : merged[idx].enabled,
              suspendedReason: saved.suspendedReason,
              updatedAtIso: saved.updatedAtIso || merged[idx].updatedAtIso,
            };
          }
        }
        sources = merged;
      }
    } catch {
      corruptLinesSkipped += 1;
    }
  }

  // Replay Vintages NDJSON
  {
    const { items, corruptCount } = readNdjsonLines<VintageJournalRecord>(vintagesPath);
    corruptLinesSkipped += corruptCount;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      if (item.kind === 'OBSERVATION' && item.observation?.observationId) {
        const obs = item.observation;
        observationsMap.set(obs.observationId, obs);
        const hist = statusHistoryByObsId.get(obs.observationId) ?? [];
        hist.push({
          status: obs.status,
          atIso: obs.recordedAtIso,
          validUntilIso: obs.validUntilIso,
        });
        statusHistoryByObsId.set(obs.observationId, hist);
      } else if (item.kind === 'STATUS_PATCH' && item.observationId) {
        const existing = observationsMap.get(item.observationId);
        if (existing) {
          existing.status = item.status;
          if (item.validUntilIso) existing.validUntilIso = item.validUntilIso;
          const hist = statusHistoryByObsId.get(item.observationId) ?? [];
          hist.push({
            status: item.status,
            atIso: item.updatedAtIso,
            validUntilIso: item.validUntilIso,
          });
          statusHistoryByObsId.set(item.observationId, hist);
        }
      }
    }
  }

  // Replay Consensus NDJSON
  {
    const { items, corruptCount } = readNdjsonLines<ConsensusSnapshotV1>(consensusPath);
    corruptLinesSkipped += corruptCount;
    for (const snap of items) {
      if (snap?.consensusId) {
        consensusMap.set(snap.consensusId, snap);
      }
    }
  }

  // Replay Event Windows NDJSON
  {
    const { items, corruptCount } = readNdjsonLines<FundamentalEventRiskWindowV1>(eventsPath);
    corruptLinesSkipped += corruptCount;
    for (const win of items) {
      if (win?.eventId) {
        eventsMap.set(win.eventId, win);
      }
    }
  }

  function persistRegistry() {
    safeEnsureDir(baseDir);
    fs.writeFileSync(registryPath, JSON.stringify(sources, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  function filterRedistributable<T extends { sourceId: string }>(
    list: readonly T[],
    redistributeOnly?: boolean
  ): T[] {
    if (!redistributeOnly) return [...list];
    return list.filter((item) => canRedistributeSourceData(item.sourceId, sources).allowed);
  }

  return {
    recordObservation(input) {
      const built = buildNormalizedFundamentalObservation(input);
      const existing = observationsMap.get(built.observationId);
      if (existing && existing.rawDigest === built.rawDigest) {
        return {
          observation: { ...existing },
          quarantined: existing.status === 'QUARANTINED',
          duplicateSkipped: true,
        };
      }

      // Append new observation line
      appendNdjsonLine(vintagesPath, {
        kind: 'OBSERVATION',
        recordedAtIso: built.recordedAtIso,
        observation: built,
      } satisfies VintageJournalRecord);
      observationsMap.set(built.observationId, built);
      statusHistoryByObsId.set(built.observationId, [
        { status: built.status, atIso: built.recordedAtIso, validUntilIso: built.validUntilIso },
      ]);

      let supersededPriorId: string | undefined;
      if (built.supersedesId && observationsMap.has(built.supersedesId)) {
        const prior = observationsMap.get(built.supersedesId)!;
        const tr = transitionFundamentalLifecycle(prior.status, 'SUPERSEDED');
        if (tr.ok) {
          prior.status = 'SUPERSEDED';
          appendNdjsonLine(vintagesPath, {
            kind: 'STATUS_PATCH',
            observationId: prior.observationId,
            status: 'SUPERSEDED',
            updatedAtIso: built.recordedAtIso,
            reason: `Superseded by ${built.observationId} (rev ${built.revisionNumber})`,
          } satisfies VintageJournalRecord);
          const hist = statusHistoryByObsId.get(prior.observationId) ?? [];
          hist.push({ status: 'SUPERSEDED', atIso: built.recordedAtIso });
          statusHistoryByObsId.set(prior.observationId, hist);
          supersededPriorId = prior.observationId;
        }
      }

      return {
        observation: { ...built },
        supersededPriorId,
        quarantined: built.status === 'QUARANTINED',
        duplicateSkipped: false,
      };
    },

    transitionObservationStatus(params) {
      const existing = observationsMap.get(params.observationId);
      if (!existing) {
        return { ok: false, reason: `Unknown observationId '${params.observationId}'.` };
      }
      const tr = transitionFundamentalLifecycle(existing.status, params.nextStatus);
      if (!tr.ok) {
        return { ok: false, observation: { ...existing }, reason: tr.reason };
      }
      existing.status = tr.status;
      appendNdjsonLine(vintagesPath, {
        kind: 'STATUS_PATCH',
        observationId: existing.observationId,
        status: tr.status,
        updatedAtIso: params.nowIso,
        reason: params.reason,
      } satisfies VintageJournalRecord);
      const hist = statusHistoryByObsId.get(existing.observationId) ?? [];
      hist.push({ status: tr.status, atIso: params.nowIso });
      statusHistoryByObsId.set(existing.observationId, hist);
      return { ok: true, observation: { ...existing } };
    },

    getObservations(filter) {
      const all = Array.from(observationsMap.values()).filter((obs) => {
        if (!filter?.includeQuarantined && obs.status === 'QUARANTINED') return false;
        if (filter?.status && obs.status !== filter.status) return false;
        if (filter?.instrumentId && obs.instrumentId !== filter.instrumentId) return false;
        if (filter?.canonicalSymbol && obs.canonicalSymbol !== filter.canonicalSymbol) return false;
        if (filter?.seriesId && obs.seriesId !== filter.seriesId) return false;
        return true;
      });
      const licensed = filterRedistributable(all, filter?.redistributeOnly);
      return licensed
        .map((o) => ({ ...o }))
        .sort((a, b) => Date.parse(b.publishedAtIso) - Date.parse(a.publishedAtIso));
    },

    queryAsOfUtc(asOfIso, filter) {
      const asOfMs = Date.parse(asOfIso);
      if (!Number.isFinite(asOfMs)) return [];
      // Reconstruct each observation's status strictly as known at `asOfIso`
      const pointInTimeCandidates: StoredFundamentalObservation[] = [];
      for (const obs of observationsMap.values()) {
        const hist = statusHistoryByObsId.get(obs.observationId) ?? [];
        const applicablePatches = hist.filter((h) => {
          const ms = Date.parse(h.atIso);
          return Number.isFinite(ms) && ms <= asOfMs;
        });
        if (applicablePatches.length === 0) continue;
        const latestAtAsOf = applicablePatches[applicablePatches.length - 1];
        pointInTimeCandidates.push({
          ...obs,
          status: latestAtAsOf.status,
          validUntilIso: latestAtAsOf.validUntilIso ?? obs.validUntilIso,
        });
      }
      const result = queryObservationsAsOfUtc(pointInTimeCandidates, asOfIso, {
        instrumentId: filter?.instrumentId,
        canonicalSymbol: filter?.canonicalSymbol,
        seriesId: filter?.seriesId,
      });
      return filterRedistributable(result, filter?.redistributeOnly);
    },

    recordConsensusSnapshot(snapshot) {
      const existing = consensusMap.get(snapshot.consensusId);
      if (existing) {
        return { snapshot: { ...existing }, duplicateSkipped: true };
      }
      appendNdjsonLine(consensusPath, snapshot);
      consensusMap.set(snapshot.consensusId, snapshot);
      return { snapshot: { ...snapshot }, duplicateSkipped: false };
    },

    getConsensusSnapshots(filter) {
      return Array.from(consensusMap.values())
        .filter((c) => {
          if (filter?.seriesId && c.seriesId !== filter.seriesId) return false;
          if (filter?.canonicalSymbol && c.canonicalSymbol !== filter.canonicalSymbol) return false;
          return true;
        })
        .map((c) => ({ ...c }))
        .sort(
          (a, b) => Date.parse(b.consensusCapturedAtIso) - Date.parse(a.consensusCapturedAtIso)
        );
    },

    evaluateSurprises(filter) {
      const observations = this.getObservations({
        seriesId: filter?.seriesId,
        canonicalSymbol: filter?.canonicalSymbol,
        includeQuarantined: false,
      }).filter((o) => o.status === 'ACTIVE');
      const consensusList = this.getConsensusSnapshots({
        seriesId: filter?.seriesId,
        canonicalSymbol: filter?.canonicalSymbol,
      });

      const results: EconomicSurpriseEvaluation[] = [];
      for (const obs of observations) {
        const matching = consensusList.filter(
          (c) => c.seriesId === obs.seriesId && c.canonicalSymbol === obs.canonicalSymbol
        );
        if (matching.length === 0) continue;
        // Prefer latest snapshot captured strictly prior to publication; fall back to latest to expose quarantined leak!
        const obsPubMs = Date.parse(obs.publishedAtIso);
        const preRelease = matching.find((c) => Date.parse(c.consensusCapturedAtIso) < obsPubMs);
        const chosen = preRelease ?? matching[0];
        results.push(computeEconomicSurprise({ actualObs: obs, consensusSnapshot: chosen }));
      }
      return results;
    },

    upsertEventWindow(win) {
      const next: FundamentalEventRiskWindowV1 = {
        ...win,
        affectedInstrumentIds: [...win.affectedInstrumentIds],
        sourceObservationIds: [...win.sourceObservationIds],
      };
      appendNdjsonLine(eventsPath, next);
      eventsMap.set(next.eventId, next);
      return next;
    },

    getEventWindows(opts) {
      return Array.from(eventsMap.values())
        .filter((w) =>
          opts?.includeResolvedOrCanceled ? true : w.status !== 'CANCELED' && w.status !== 'RESOLVED'
        )
        .map((w) => ({
          ...w,
          affectedInstrumentIds: [...w.affectedInstrumentIds],
          sourceObservationIds: [...w.sourceObservationIds],
        }))
        .sort((a, b) => Date.parse(a.activeStartIso) - Date.parse(b.activeStartIso));
    },

    getSources() {
      return sources.map((s) => ({
        ...s,
        allowedHosts: [...s.allowedHosts],
        assetClasses: [...s.assetClasses],
      }));
    },

    setSourceEnabled(params) {
      const res = setFundamentalSourceStatus(sources, params);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      sources = res.registry;
      persistRegistry();
      return { ok: true, updated: res.updated };
    },

    pruneExpiredObservations(nowIso) {
      let expiredCount = 0;
      for (const obs of observationsMap.values()) {
        if (obs.status !== 'ACTIVE') continue;
        const src = sources.find((s) => s.sourceId === obs.sourceId);
        if (!src) continue;
        if (!isWithinRetentionPolicy(obs.recordedAtIso, nowIso, src)) {
          const tr = transitionFundamentalLifecycle(obs.status, 'EXPIRED');
          if (tr.ok) {
            obs.status = 'EXPIRED';
            appendNdjsonLine(vintagesPath, {
              kind: 'STATUS_PATCH',
              observationId: obs.observationId,
              status: 'EXPIRED',
              updatedAtIso: nowIso,
              reason: `Retention policy (${src.retentionDays}d) expired`,
            } satisfies VintageJournalRecord);
            expiredCount += 1;
          }
        }
      }
      return expiredCount;
    },

    setLastSyncSummary(fetchedAtIso, statuses) {
      lastSyncAtIso = fetchedAtIso;
      lastConnectorStatuses = statuses.map((s) => ({ ...s }));
    },

    getDiagnostics() {
      return {
        vintagesPath,
        consensusPath,
        eventsPath,
        registryPath,
        observationCount: observationsMap.size,
        consensusCount: consensusMap.size,
        eventWindowCount: eventsMap.size,
        corruptLinesSkipped,
        lastSyncAtIso,
        lastConnectorStatuses: lastConnectorStatuses.map((s) => ({ ...s })),
      };
    },
  };
}
