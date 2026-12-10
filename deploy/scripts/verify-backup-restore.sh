#!/usr/bin/env bash
# Verify a database backup end to end and restore it into an ISOLATED cluster.
#
# Isolation guarantees:
#   * the restore never connects to the production instance. It starts a
#     throwaway PostgreSQL cluster with its own data directory, its own port
#     and listen_addresses='', then drops it;
#   * the production data directory and port are asserted to differ;
#   * only the scratch database inside the throwaway cluster is touched.
#
# Integrity guarantees:
#   * the container is authenticated (AES-256-GCM) and the manifest digests
#     are verified before anything is restored. A matching file size is never
#     treated as proof of a complete backup;
#   * the key file may be supplied from an offline copy (--key-file), which is
#     how the offline key-recovery drill is performed.
#
# Usage:
#   verify-backup-restore.sh [--from-oss] [--key-file PATH] [--dir PATH]
#                             [--object NAME] [--verify-only]
set -euo pipefail

BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-/etc/oweline/backup.env}"
BACKUP_KEY_FILE="${BACKUP_KEY_FILE:-/etc/oweline/backup.key}"
BACKUP_DIR="${BACKUP_DIR:-/var/lib/oweline/backups}"
PG_BIN="${PG_BIN:-/usr/pgsql-16/bin}"
CRYPTO_TOOL="${CRYPTO_TOOL:-/opt/oweline/bin/backup-crypto.mjs}"
NODE_BIN="${NODE_BIN:-/opt/oweline/node/bin/node}"
OSS_INTERNAL="${BACKUP_OSS_ENDPOINT:-https://oss-us-east-1-internal.aliyuncs.com}"
RESTORE_ROOT="${RESTORE_ROOT:-/var/lib/pgsql/restore-check}"
SCRATCH_PORT="${SCRATCH_PORT:-55432}"
PRODUCTION_PGDATA="${PRODUCTION_PGDATA:-/var/lib/pgsql/16/data}"
PRODUCTION_PORT="${PRODUCTION_PORT:-5432}"

FROM_OSS=0
VERIFY_ONLY=0
OBJECT=""
KEY_FILE="${BACKUP_KEY_FILE}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-oss) FROM_OSS=1; shift ;;
    --verify-only) VERIFY_ONLY=1; shift ;;
    --key-file) KEY_FILE="$2"; shift 2 ;;
    --dir) BACKUP_DIR="$2"; shift 2 ;;
    --object) OBJECT="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[[ -r "${KEY_FILE}" ]] || { echo "key file not readable: ${KEY_FILE}" >&2; exit 1; }
[[ -f "${CRYPTO_TOOL}" ]] || { echo "missing ${CRYPTO_TOOL}" >&2; exit 1; }
[[ "${SCRATCH_PORT}" != "${PRODUCTION_PORT}" ]] || { echo "scratch port must differ from the production port" >&2; exit 1; }
RESTORE_PARENT="$(realpath -m -- "${RESTORE_ROOT}")"
PRODUCTION_ROOT="$(realpath -m -- "${PRODUCTION_PGDATA}")"
if [[ "${RESTORE_PARENT}" == "/" || "${RESTORE_PARENT}/" == "${PRODUCTION_ROOT}/"* || "${PRODUCTION_ROOT}/" == "${RESTORE_PARENT}/"* ]]; then
  echo "scratch and production data directories must not overlap" >&2
  exit 1
fi

WORKDIR="$(mktemp -d)"
SCRATCH_ROOT=""
cleanup() {
  if [[ -n "${SCRATCH_ROOT}" && "${SCRATCH_ROOT}" == "${RESTORE_PARENT}"/oweline-restore.* ]]; then
    if [[ -f "${SCRATCH_ROOT}/data/postmaster.pid" ]]; then
      runuser -u postgres -- "${PG_BIN}/pg_ctl" -D "${SCRATCH_ROOT}/data" -m immediate -w stop >/dev/null 2>&1 || true
    fi
    rm -rf -- "${SCRATCH_ROOT}"
  fi
  rm -rf -- "${WORKDIR}"
}
trap cleanup EXIT

# ---------------------------------------------------------------- locate
if [[ "${FROM_OSS}" == "1" ]]; then
  [[ -n "${BACKUP_BUCKET:-}" ]] || { echo "BACKUP_BUCKET is required for --from-oss" >&2; exit 1; }
  command -v ossutil >/dev/null 2>&1 || { echo "ossutil is required" >&2; exit 1; }
  if [[ -z "${OBJECT}" ]]; then
    OBJECT="$(ossutil ls -e "${OSS_INTERNAL}" "oss://${BACKUP_BUCKET}/${BACKUP_PREFIX:-db/}" 2>/dev/null \
      | grep -o 'oweline-[0-9TZ]*\.dump\.enc$' | sort | tail -n1)"
  fi
  [[ -n "${OBJECT}" ]] || { echo "no backup object found in OSS" >&2; exit 1; }
  echo "==> downloading oss://${BACKUP_BUCKET}/${BACKUP_PREFIX:-db/}${OBJECT}"
  ossutil cp -f -e "${OSS_INTERNAL}" "oss://${BACKUP_BUCKET}/${BACKUP_PREFIX:-db/}${OBJECT}" "${WORKDIR}/${OBJECT}" >/dev/null
  ossutil cp -f -e "${OSS_INTERNAL}" "oss://${BACKUP_BUCKET}/${BACKUP_PREFIX:-db/}${OBJECT}.manifest.json" "${WORKDIR}/${OBJECT}.manifest.json" >/dev/null
else
  if [[ -z "${OBJECT}" ]]; then
    OBJECT="$(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'oweline-*.dump.enc' -printf '%T@ %f\n' 2>/dev/null \
      | sort -nr | head -n1 | cut -d' ' -f2-)"
  fi
  [[ -n "${OBJECT}" ]] || { echo "no encrypted backup found in ${BACKUP_DIR}" >&2; exit 1; }
  cp -f "${BACKUP_DIR}/${OBJECT}" "${WORKDIR}/${OBJECT}"
  cp -f "${BACKUP_DIR}/${OBJECT}.manifest.json" "${WORKDIR}/${OBJECT}.manifest.json"
fi

# ---------------------------------------------------------------- verify
echo "==> verifying authenticity and digests of ${OBJECT}"
"${NODE_BIN}" "${CRYPTO_TOOL}" verify \
  --key-file "${KEY_FILE}" \
  --in "${WORKDIR}/${OBJECT}" \
  --manifest "${WORKDIR}/${OBJECT}.manifest.json"

if [[ "${VERIFY_ONLY}" == "1" ]]; then
  echo "verification only: the container is authentic and matches the manifest"
  exit 0
fi

echo "==> decrypting to a protected temporary file"
"${NODE_BIN}" "${CRYPTO_TOOL}" decrypt \
  --key-file "${KEY_FILE}" \
  --in "${WORKDIR}/${OBJECT}" \
  --out "${WORKDIR}/restore.dump" \
  --manifest "${WORKDIR}/${OBJECT}.manifest.json" >/dev/null

# ---------------------------------------------------------------- isolated cluster
echo "==> starting an isolated PostgreSQL cluster on port ${SCRATCH_PORT}"
if [[ ! -d "${RESTORE_PARENT}" ]]; then
  install -d -o postgres -g postgres -m 0700 "${RESTORE_PARENT}"
fi
SCRATCH_ROOT="$(mktemp -d "${RESTORE_PARENT}/oweline-restore.XXXXXX")"
chown postgres:postgres "${SCRATCH_ROOT}"
install -d -o postgres -g postgres -m 0700 "${SCRATCH_ROOT}/data" "${SCRATCH_ROOT}/sock"
runuser -u postgres -- "${PG_BIN}/initdb" -D "${SCRATCH_ROOT}/data" --auth=trust --encoding=UTF8 >/dev/null
SOCK="${SCRATCH_ROOT}/sock"
runuser -u postgres -- "${PG_BIN}/pg_ctl" -D "${SCRATCH_ROOT}/data" -w \
  -o "-p ${SCRATCH_PORT} -c listen_addresses='' -c unix_socket_directories='${SOCK}'" start >/dev/null

runuser -u postgres -- "${PG_BIN}/createdb" -h "${SOCK}" -p "${SCRATCH_PORT}" -U postgres restore_check
echo "==> restoring into the scratch database"
"${PG_BIN}/pg_restore" -h "${SOCK}" -p "${SCRATCH_PORT}" -U postgres \
  --no-owner --no-privileges --dbname=restore_check "${WORKDIR}/restore.dump"

echo "==> sanity checks"
USERS="$("${PG_BIN}/psql" -h "${SOCK}" -p "${SCRATCH_PORT}" -U postgres -tA -d restore_check -c "select count(*) from users")"
ORGS="$("${PG_BIN}/psql" -h "${SOCK}" -p "${SCRATCH_PORT}" -U postgres -tA -d restore_check -c "select count(*) from orgs")"
MIGRATIONS="$("${PG_BIN}/psql" -h "${SOCK}" -p "${SCRATCH_PORT}" -U postgres -tA -d restore_check -c "select count(*) from drizzle.__drizzle_migrations")"
TABLES="$("${PG_BIN}/psql" -h "${SOCK}" -p "${SCRATCH_PORT}" -U postgres -tA -d restore_check -c "select count(*) from information_schema.tables where table_schema='public'")"
for value in "${USERS}" "${ORGS}" "${MIGRATIONS}" "${TABLES}"; do
  [[ "${value}" =~ ^[0-9]+$ ]] || { echo "sanity check returned a non-numeric value" >&2; exit 1; }
done
[[ "${TABLES}" -gt 0 ]] || { echo "restored database has no tables" >&2; exit 1; }

echo "restore verification passed: users=${USERS} orgs=${ORGS} migrations=${MIGRATIONS} tables=${TABLES}"
echo "the isolated cluster is destroyed on exit; the production instance was never contacted"
