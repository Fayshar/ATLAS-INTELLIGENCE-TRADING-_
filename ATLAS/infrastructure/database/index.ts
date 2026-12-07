// ATLAS Infrastructure — Database Connectivity & Schema Governance
// Authoritative relational schema/migrations: backend/app/models.py & backend/alembic/versions/*
// Authoritative preview durability: src/lib/durableServerStore.ts & Firebase Firestore

export * from '../../../src/lib/durableServerStore.ts';
export {
  CANONICAL_44_ENTITIES,
  type OutboxEventRecord,
} from '../../../src/domain/eventOutboxCatalog.ts';

export const DATABASE_TOPOLOGY = {
  previewPrimary: 'atomic-json-store + firestore',
  relationalSidecar: 'postgresql-15 + sqlalchemy-2 + alembic (backend/alembic/versions)',
  migrationCommand: 'npm run db:migrate',
} as const;
