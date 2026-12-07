#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

mkdir -p /var/log/postgresql /var/log/redis /tmp/atlas-logs
chown postgres:postgres /var/log/postgresql 2>/dev/null || true
chown redis:redis /var/log/redis 2>/dev/null || true

# 1. Start PostgreSQL if not accepting connections
if ! su - postgres -c "pg_isready -q" 2>/dev/null; then
  if command -v pg_ctlcluster >/dev/null 2>&1; then
    pg_ctlcluster 15 main start || true
  fi
fi

# 2. Start Redis if not responding to PING
if ! redis-cli -h "${REDIS_HOST:-127.0.0.1}" -p "${REDIS_PORT:-6379}" ping >/dev/null 2>&1; then
  redis-server --daemonize yes --dir /tmp/atlas-logs --logfile /tmp/atlas-logs/redis.log --port "${REDIS_PORT:-6379}"
fi

# 3. Ensure local .env exists (gitignored) with generated PostgreSQL password if absent
if [ ! -f "$ROOT_DIR/.env" ]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
fi

if ! grep -qE '^POSTGRES_PASSWORD=".+"$' "$ROOT_DIR/.env"; then
  GEN_PASS="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
  python3 - "$ROOT_DIR/.env" "$GEN_PASS" <<'PY'
import pathlib, re, sys
env_path = pathlib.Path(sys.argv[1])
pwd = sys.argv[2]
text = env_path.read_text(encoding="utf-8")
if re.search(r'^POSTGRES_PASSWORD=.*$', text, flags=re.M):
    text = re.sub(r'^POSTGRES_PASSWORD=.*$', f'POSTGRES_PASSWORD="{pwd}"', text, flags=re.M)
else:
    text += f'\nPOSTGRES_PASSWORD="{pwd}"\n'
env_path.write_text(text, encoding="utf-8")
PY
fi

# Load POSTGRES_* from .env without printing secrets
set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/.env"
set +a

PG_USER="${POSTGRES_USER:-atlas}"
PG_DB="${POSTGRES_DB:-atlas}"
PG_PASS="${POSTGRES_PASSWORD}"

# 4. Ensure PostgreSQL role + database exist cleanly
su - postgres -c "psql -v ON_ERROR_STOP=1" <<SQL >/dev/null
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${PG_USER}') THEN
    EXECUTE format('CREATE ROLE %I WITH LOGIN CREATEDB PASSWORD %L', '${PG_USER}', '${PG_PASS}');
  ELSE
    EXECUTE format('ALTER ROLE %I WITH LOGIN CREATEDB PASSWORD %L', '${PG_USER}', '${PG_PASS}');
  END IF;
END
\$\$;
SQL

if ! su - postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='${PG_DB}'\"" | grep -q 1; then
  su - postgres -c "createdb -O '${PG_USER}' '${PG_DB}'"
fi

# 5. Apply Alembic migrations cleanly to head
"$ROOT_DIR/.venv/bin/python" -m alembic -c "$ROOT_DIR/backend/alembic.ini" upgrade head
echo "ATLAS infrastructure ready: PostgreSQL (${PG_DB}), Redis, and Alembic at head."
