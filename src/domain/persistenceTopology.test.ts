import { describe, expect, it } from 'vitest';
import {
  evaluatePersistenceTopology,
  summarizeFeedHonesty,
} from './persistenceTopology.ts';

describe('evaluatePersistenceTopology', () => {
  it('reports LOCAL_JSON_FILE and non-durable across restarts in cloud standalone mode', () => {
    const report = evaluatePersistenceTopology({
      cloudStandalone: true,
      postgresConfigured: false,
      fastApiConfigured: false,
      firebaseConfigured: true,
      stateFileExists: true,
      stateFileBytes: 42150.7,
      lastSavedIso: '2026-12-20T01:00:00.000Z',
    });

    expect(report.primaryServerStore).toBe('LOCAL_JSON_FILE');
    expect(report.userScopedCloudStore).toBe('FIRESTORE_CLIENT_SYNC');
    expect(report.durableAcrossContainerRestarts).toBe(false);
    expect(report.seedIsolation).toBe('CANONICAL_CATALOG_SEPARATED');
    expect(report.stateFileBytes).toBe(42151);
  });

  it('reports LOCAL_JSON_FILE when Postgres URL is present but FastAPI is missing', () => {
    const report = evaluatePersistenceTopology({
      cloudStandalone: false,
      postgresConfigured: true,
      fastApiConfigured: false,
      firebaseConfigured: false,
      stateFileExists: false,
      stateFileBytes: -10,
      lastSavedIso: null,
    });

    expect(report.primaryServerStore).toBe('LOCAL_JSON_FILE');
    expect(report.userScopedCloudStore).toBe('UNCONFIGURED');
    expect(report.durableAcrossContainerRestarts).toBe(false);
    expect(report.stateFileBytes).toBe(0);
  });

  it('reports POSTGRES_FASTAPI and durable across restarts when both are configured outside standalone mode', () => {
    const report = evaluatePersistenceTopology({
      cloudStandalone: false,
      postgresConfigured: true,
      fastApiConfigured: true,
      firebaseConfigured: true,
      stateFileExists: true,
      stateFileBytes: 1024,
      lastSavedIso: '2026-12-20T01:00:00.000Z',
    });

    expect(report.primaryServerStore).toBe('POSTGRES_FASTAPI');
    expect(report.userScopedCloudStore).toBe('FIRESTORE_CLIENT_SYNC');
    expect(report.durableAcrossContainerRestarts).toBe(true);
    expect(report.recommendation).toContain('PostgreSQL/FastAPI');
  });
});

describe('summarizeFeedHonesty', () => {
  it('returns EMPTY when no assets are loaded', () => {
    const summary = summarizeFeedHonesty([]);
    expect(summary.state).toBe('EMPTY');
    expect(summary.totalAssets).toBe(0);
    expect(summary.allSimulated).toBe(false);
  });

  it('returns SIMULATED_ONLY when all active quotes are simulated baseline feeds', () => {
    const summary = summarizeFeedHonesty([
      { feedSource: 'SIMULATED_RANDOM_WALK' },
      { feedSource: undefined },
      { feedSource: 'SESSION_CLOSED', sessionClosed: true },
    ]);

    expect(summary.state).toBe('SIMULATED_ONLY');
    expect(summary.liveCount).toBe(0);
    expect(summary.simulatedCount).toBe(2);
    expect(summary.sessionClosedCount).toBe(1);
    expect(summary.allSimulated).toBe(true);
  });

  it('returns MIXED when live and simulated quotes coexist', () => {
    const summary = summarizeFeedHonesty([
      { feedSource: 'LIVE_PUBLIC_API' },
      { feedSource: 'SIMULATED_RANDOM_WALK' },
      { sessionClosed: true },
    ]);

    expect(summary.state).toBe('MIXED');
    expect(summary.liveCount).toBe(1);
    expect(summary.simulatedCount).toBe(1);
    expect(summary.sessionClosedCount).toBe(1);
    expect(summary.allSimulated).toBe(false);
  });

  it('returns LIVE when all active non-closed quotes come from live public APIs', () => {
    const summary = summarizeFeedHonesty([
      { feedSource: 'LIVE_PUBLIC_API' },
      { feedSource: 'LIVE_PUBLIC_API' },
      { feedSource: 'SESSION_CLOSED' },
    ]);

    expect(summary.state).toBe('LIVE');
    expect(summary.liveCount).toBe(2);
    expect(summary.simulatedCount).toBe(0);
    expect(summary.sessionClosedCount).toBe(1);
    expect(summary.allSimulated).toBe(false);
  });
});
