# ATLAS Database Migrations Index

Authoritative Alembic schema migrations are stored under `backend/alembic/versions/` and managed via:

```bash
npm run db:migrate
```

Current revisions:
- `0001_initial_atlas_schema.py` — Core transactional & security schema (`users`, `risk_authorizations`, `orders`, `fills`, `position_lots`, `audit_ledger`, `outbox_events`, `concept_definitions`).
- `0002_trading_intelligence_pillars.py` — Trading Intelligence & Strategy Validation schema extensions.
