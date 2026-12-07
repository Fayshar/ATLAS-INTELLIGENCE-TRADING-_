// ATLAS Core — Event Bus & Transactional Outbox Spine (Single Authoritative Bus)
// Wraps src/domain/eventOutboxCatalog.ts and src/server/workers/outboxRelayWorker.ts without creating a duplicate bus.

export * from '../../../src/domain/eventOutboxCatalog.ts';
export * from '../../../src/server/workers/outboxRelayWorker.ts';
