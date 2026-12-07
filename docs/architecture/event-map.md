# ATLAS Event Map (`docs/architecture/event-map.md`)

- **Domain Event Catalog**: `src/domain/eventOutboxCatalog.ts` (44 canonical entities & domain events)
- **Canonical Event Envelope v1.0**: `src/domain/contracts.ts` (`AtlasEventEnvelopeV1`, `OutboxEventRecordV1`, `payloadDigest`)
- **MCC Telemetry & Audit Events**: `src/domain/mccTelemetry.ts`
- **Outbox Relay Worker**: `src/server/workers/outboxRelayWorker.ts` (3-attempt dead-lettering -> WebSocket fanout)
- **Live Streaming Channels**: `src/server/websocket/marketStreamServer.ts` (`/ws/market-stream`, ticket-authenticated private/public streams)
