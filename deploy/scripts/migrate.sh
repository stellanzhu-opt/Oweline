#!/usr/bin/env bash
# Apply pending Drizzle migrations after taking an encrypted pre-deploy backup.
#
# The password is never passed as a command line argument: it comes from
# PGPASSWORD in /etc/oweline/web.env and is attached to the connection string
# inside the process environment only.
set -euo pipefail

ENV_FILE="${ENV_FILE:-/etc/oweline/web.env}"
BACKUP_KEY_FILE="${BACKUP_KEY_FILE:-/etc/oweline/backup.key}"
NODE_BIN="${NODE_BIN:-/opt/oweline/node/bin/node}"
CRYPTO_TOOL="${CRYPTO_TOOL:-/opt/oweline/bin/backup-crypto.mjs}"

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

# drizzle-kit is installed globally under the Node prefix that install-server.sh
# provisions. The migration script runs outside systemd, so the prefix has to
# be on PATH explicitly.
NODE_BIN_DIR="$(cd "$(dirname "${NODE_BIN}")" && pwd)"
export PATH="${NODE_BIN_DIR}:${PATH}"

: "${DATABASE_URL:?DATABASE_URL is required}"
MIGRATION_DIR="${MIGRATION_DIR:-/opt/oweline/current}"
cd "${MIGRATION_DIR}"

if [[ "${SKIP_MIGRATE:-0}" == "1" ]]; then
  echo "migration skipped by SKIP_MIGRATE=1"
  exit 0
fi

mkdir -p /var/lib/oweline/backups
chmod 700 /var/lib/oweline/backups
umask 077

# A migration without a restorable backup is not acceptable. If pg_dump or the
# backup key is missing the script fails instead of leaving a plaintext dump
# behind or migrating unprotected.
command -v pg_dump >/dev/null 2>&1 || { echo "pg_dump is not available; install the PostgreSQL client tools before migrating" >&2; exit 1; }
[[ -r "${BACKUP_KEY_FILE}" ]] || { echo "no readable backup key at ${BACKUP_KEY_FILE}; refusing to migrate without an encrypted backup" >&2; exit 1; }
[[ -f "${CRYPTO_TOOL}" ]] || { echo "missing ${CRYPTO_TOOL}; refusing to migrate without an encrypted backup" >&2; exit 1; }
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
raw="/var/lib/oweline/backups/pre-deploy-${stamp}.sql.gz"
pg_dump "${DATABASE_URL}" | gzip > "${raw}"
chmod 600 "${raw}"
"${NODE_BIN}" "${CRYPTO_TOOL}" encrypt \
  --key-file "${BACKUP_KEY_FILE}" \
  --in "${raw}" \
  --out "${raw}.enc" \
  --manifest "${raw}.enc.manifest.json" \
  --source "pre-deploy-${stamp}" >/dev/null
rm -f "${raw}"
echo "database backup written (encrypted): ${raw}.enc"

# drizzle-kit requires dbCredentials; drizzle.config.production.mjs reads them
# from MIGRATION_DATABASE_URL.
export MIGRATION_DATABASE_URL="$("${NODE_BIN}" "${MIGRATION_DIR}/scripts/migration-url.mjs")"
drizzle-kit migrate --config=drizzle.config.production.mjs
echo "migrations complete"