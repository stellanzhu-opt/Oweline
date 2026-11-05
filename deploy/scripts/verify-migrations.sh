#!/usr/bin/env bash
# Run every Drizzle migration against a REAL PostgreSQL 16 instance in a
# throwaway database, then assert the resulting schema.
#
# Why this exists: drizzle runs all pending migrations inside a single
# transaction, and a few statements (ALTER TYPE ... ADD VALUE, enum ordering)
# can behave differently on a real server than on the embedded PGlite store.
# Nothing here touches the production database.
#
# Usage: verify-migrations.sh [--release-dir DIR] [--keep]
set -euo pipefail

RELEASE_DIR="${RELEASE_DIR:-/opt/oweline/current}"
PG_BIN="${PG_BIN:-/usr/pgsql-16/bin}"
KEEP=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --release-dir) RELEASE_DIR="$2"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

SCRATCH_DB="${SCRATCH_DB:-oweline_migrate_check}"
SCRATCH_ROLE="migrate_check"
PRODUCTION_DB="${PRODUCTION_DB:-oweline}"
[[ "${SCRATCH_DB}" != "${PRODUCTION_DB}" ]] || { echo "scratch database must differ from the production database" >&2; exit 1; }
[[ -d "${RELEASE_DIR}/drizzle" ]] || { echo "no drizzle folder in ${RELEASE_DIR}" >&2; exit 1; }
command -v drizzle-kit >/dev/null 2>&1 || { echo "drizzle-kit is not installed" >&2; exit 1; }

umask 077
PASSFILE="$(mktemp)"
printf '%s' "$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)" > "${PASSFILE}"
chmod 600 "${PASSFILE}"

cleanup() {
  runuser -u postgres -- "${PG_BIN}/dropdb" --if-exists "${SCRATCH_DB}" >/dev/null 2>&1 || true
  runuser -u postgres -- "${PG_BIN}/psql" -v ON_ERROR_STOP=0 -tAc \
    "drop role if exists \"${SCRATCH_ROLE}\"" >/dev/null 2>&1 || true
  rm -f "${PASSFILE}"
  [[ "${KEEP}" == "1" ]] || true
}
trap cleanup EXIT

echo "==> creating the scratch role and database on the local PostgreSQL 16 instance"
SCRATCH_PASSWORD="$(cat "${PASSFILE}")"
# The password is passed through stdin so it never reaches a process argument list.
runuser -u postgres -- "${PG_BIN}/psql" -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${SCRATCH_ROLE}') THEN
    EXECUTE format('CREATE ROLE %I LOGIN CREATEDB PASSWORD %L', '${SCRATCH_ROLE}', '${SCRATCH_PASSWORD}');
  END IF;
END
\$\$;
SQL
runuser -u postgres -- "${PG_BIN}/createdb" --owner="${SCRATCH_ROLE}" "${SCRATCH_DB}"

export MIGRATION_DATABASE_URL="postgres://${SCRATCH_ROLE}:${SCRATCH_PASSWORD}@127.0.0.1:5432/${SCRATCH_DB}"
export DATABASE_URL="${MIGRATION_DATABASE_URL}"

echo "==> running drizzle-kit migrate against ${SCRATCH_DB}"
cd "${RELEASE_DIR}"
drizzle-kit migrate --config=drizzle.config.production.mjs

echo "==> validating the migrated schema"
APPLIED="$(runuser -u postgres -- "${PG_BIN}/psql" -tA -d "${SCRATCH_DB}" -c "select count(*) from drizzle.__drizzle_migrations")"
EXPECTED="$(ls -1 "${RELEASE_DIR}/drizzle"/*.sql | wc -l | tr -d ' ')"
[[ "${APPLIED}" == "${EXPECTED}" ]] || { echo "migration count mismatch: applied=${APPLIED} files=${EXPECTED}" >&2; exit 1; }

for table in users orgs plans_billing provider_events billing_transactions checkout_sessions webhook_deliveries security_events trial_ledger legal_sets email_provider_accounts rate_limit_buckets; do
  EXISTS="$(runuser -u postgres -- "${PG_BIN}/psql" -tA -d "${SCRATCH_DB}" -c "select to_regclass('public.${table}') is not null")"
  [[ "${EXISTS}" == "t" ]] || { echo "missing table after migration: ${table}" >&2; exit 1; }
done

ENUM_VALUES="$(runuser -u postgres -- "${PG_BIN}/psql" -tA -d "${SCRATCH_DB}" -c "select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='dunning_status'")"
echo "dunning_status enum: ${ENUM_VALUES}"
for value in pending approved sending sent partially_sent paused failed cancelled skipped; do
  [[ ",${ENUM_VALUES}," == *",${value},"* ]] || { echo "dunning_status is missing '${value}'" >&2; exit 1; }
done

TABLES="$(runuser -u postgres -- "${PG_BIN}/psql" -tA -d "${SCRATCH_DB}" -c "select count(*) from information_schema.tables where table_schema='public'")"
echo "migrations applied: ${APPLIED}/${EXPECTED}; public tables: ${TABLES}"
echo "migration verification passed on PostgreSQL $(runuser -u postgres -- "${PG_BIN}/psql" -tA -d "${SCRATCH_DB}" -c 'show server_version')"