// Pure Domain Layer — Canonical Persistence Topology & Feed Honesty Contracts
// Zero I/O, Zero Network, Zero Framework Dependencies.

export type PrimaryServerStoreKind = 'LOCAL_JSON_FILE' | 'POSTGRES_FASTAPI';
export type UserCloudStoreKind = 'FIRESTORE_CLIENT_SYNC' | 'UNCONFIGURED';
export type FeedHonestyState = 'LIVE' | 'MIXED' | 'SIMULATED_ONLY' | 'EMPTY';

export interface PersistenceTopologyInput {
  cloudStandalone: boolean;
  postgresConfigured: boolean;
  fastApiConfigured: boolean;
  firebaseConfigured: boolean;
  stateFileExists: boolean;
  stateFileBytes: number;
  lastSavedIso: string | null;
}

export interface PersistenceTopologyReport {
  primaryServerStore: PrimaryServerStoreKind;
  userScopedCloudStore: UserCloudStoreKind;
  cloudStandalone: boolean;
  durableAcrossContainerRestarts: boolean;
  seedIsolation: 'CANONICAL_CATALOG_SEPARATED';
  stateFileExists: boolean;
  stateFileBytes: number;
  lastSavedIso: string | null;
  recommendation: string;
}

export function evaluatePersistenceTopology(
  input: PersistenceTopologyInput
): PersistenceTopologyReport {
  const postgresReady = input.postgresConfigured && input.fastApiConfigured && !input.cloudStandalone;
  const primaryServerStore: PrimaryServerStoreKind = postgresReady
    ? 'POSTGRES_FASTAPI'
    : 'LOCAL_JSON_FILE';
  const userScopedCloudStore: UserCloudStoreKind = input.firebaseConfigured
    ? 'FIRESTORE_CLIENT_SYNC'
    : 'UNCONFIGURED';
  const durableAcrossContainerRestarts = primaryServerStore === 'POSTGRES_FASTAPI';

  const recommendation = durableAcrossContainerRestarts
    ? 'Primary server state backed by PostgreSQL/FastAPI; Firestore sync handles user-scoped client records.'
    : 'Running standalone local JSON persistence (.atlas-data/). Use encrypted state backups or enable PostgreSQL + FastAPI for multi-instance restart durability.';

  return {
    primaryServerStore,
    userScopedCloudStore,
    cloudStandalone: input.cloudStandalone,
    durableAcrossContainerRestarts,
    seedIsolation: 'CANONICAL_CATALOG_SEPARATED',
    stateFileExists: input.stateFileExists,
    stateFileBytes: Math.max(0, Math.round(input.stateFileBytes)),
    lastSavedIso: input.lastSavedIso,
    recommendation,
  };
}

export interface FeedHonestySummary {
  state: FeedHonestyState;
  totalAssets: number;
  liveCount: number;
  simulatedCount: number;
  sessionClosedCount: number;
  allSimulated: boolean;
  note: string;
}

export function summarizeFeedHonesty(
  assets: Array<{ feedSource?: string; sessionClosed?: boolean }>
): FeedHonestySummary {
  const totalAssets = assets.length;
  if (totalAssets === 0) {
    return {
      state: 'EMPTY',
      totalAssets: 0,
      liveCount: 0,
      simulatedCount: 0,
      sessionClosedCount: 0,
      allSimulated: false,
      note: 'No instruments loaded in market state.',
    };
  }

  let liveCount = 0;
  let sessionClosedCount = 0;
  let simulatedCount = 0;

  for (const a of assets) {
    if (a.sessionClosed || a.feedSource === 'SESSION_CLOSED') {
      sessionClosedCount += 1;
    } else if (a.feedSource === 'LIVE_PUBLIC_API') {
      liveCount += 1;
    } else {
      simulatedCount += 1;
    }
  }

  let state: FeedHonestyState = 'SIMULATED_ONLY';
  let note = 'All active quotes are baseline/simulated pending live external venue sync.';

  if (liveCount > 0 && simulatedCount === 0) {
    state = 'LIVE';
    note = `${liveCount} active quote(s) fed directly by live public market APIs.`;
  } else if (liveCount > 0 && simulatedCount > 0) {
    state = 'MIXED';
    note = `${liveCount} live quote(s) active alongside ${simulatedCount} simulated baseline quote(s).`;
  }

  return {
    state,
    totalAssets,
    liveCount,
    simulatedCount,
    sessionClosedCount,
    allSimulated: liveCount === 0 && totalAssets > 0,
    note,
  };
}
