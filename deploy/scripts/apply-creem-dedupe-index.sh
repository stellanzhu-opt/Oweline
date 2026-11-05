#!/usr/bin/env bash
# Add the durable Creem event de-duplication constraint.
#
# Why this is required BEFORE the first live payment:
#   provider_events only had a unique index on (provider_account_id,
#   provider_event_id). Creem rows carry no provider_account_id, and NULLs are
#   distinct in a unique index, so the same Creem event id could be stored
#   twice. The application-level per-event lock only protects a single
#   process; the database constraint is what makes the guarantee durable.
#
# The script never deletes data. If duplicates already exist it aborts and
# prints them for review instead of silently removing rows.
set -euo pipefail

BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-/etc/oweline/backup.env}"
PG_BIN="${PG_BIN:-/usr/pgsql-16/bin}"
INDEX_NAME="${INDEX_NAME:-provider_events_creem_event_uq}"

set -a
# shellcheck disable=SC1090
source "${BACKUP_ENV_FILE}"
set +a
export PGHOST="${BACKUP_PGHOST:-127.0.0.1}"
export PGPORT="${BACKUP_PGPORT:-5432}"
export PGUSER="${BACKUP_PGUSER:-oweline}"
export PGPASSWORD="${BACKUP_PGPASSWORD:-}"
export PGDATABASE="${BACKUP_PGDATABASE:-oweline}"

echo "==> checking for existing duplicate Creem events"
DUPLICATES="$(psql -tA -c "select provider_event_id || ' x' || count(*) from provider_events where provider = 'creem' group by provider_event_id having count(*) > 1 order by 1")"
if [[ -n "${DUPLICATES}" ]]; then
  echo "duplicate Creem events found — resolve them manually before creating the index:" >&2
  echo "${DUPLICATES}" >&2
  exit 1
fi
echo "no duplicates found"

echo "==> creating ${INDEX_NAME}"
psql -v ON_ERROR_STOP=1 <<'SQL'
create unique index if not exists "provider_events_creem_event_uq"
  on "provider_events" ("provider", "provider_event_id")
  where "provider" = 'creem';
SQL

echo "==> verifying the index"
psql -tA -c "select indexdef from pg_indexes where indexname = '${INDEX_NAME}'"

cat <<'MSG'
Creem event de-duplication is now enforced by the database.

Next acceptance steps before enabling real payments:
  1. Replay the same signed event id twice and confirm the second delivery is
     rejected by the index and answered with duplicate=true.
  2. Resend the same event with a new id and confirm no second organization,
     entitlement or usage reset is created.
  3. Kill the web process between the marker insert and the business
     transaction, then replay the event and confirm it is processed again
     after the reclaim window (CREEM_EVENT_STALE_MS).
MSG