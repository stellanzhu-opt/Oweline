#!/usr/bin/env bash
# Encrypted PostgreSQL backup to a private OSS bucket.
#
# Safety rules:
#   * read-only against the live database; never drops or truncates anything;
#   * the dump is encrypted with AES-256-GCM (authenticated) and every
#     ciphertext carries a manifest with digests of both the container and the
#     plaintext — a matching file size is never accepted as proof of integrity;
#   * the object that was uploaded is downloaded again and verified against the
#     manifest, so a corrupted or truncated OSS copy is detected immediately;
#   * a failed run exits non-zero and records the failure for alerting.
set -euo pipefail

BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-/etc/oweline/backup.env}"
BACKUP_KEY_FILE="${BACKUP_KEY_FILE:-/etc/oweline/backup.key}"
BACKUP_DIR="${BACKUP_DIR:-/var/lib/oweline/backups}"
STATUS_DIR="${STATUS_DIR:-/var/lib/oweline/backup-status}"
PG_BIN="${PG_BIN:-/usr/pgsql-16/bin}"
CRYPTO_TOOL="${CRYPTO_TOOL:-/opt/oweline/bin/backup-crypto.mjs}"
NODE_BIN="${NODE_BIN:-/opt/oweline/node/bin/node}"
OSS_INTERNAL="${BACKUP_OSS_ENDPOINT:-https://oss-us-east-1-internal.aliyuncs.com}"

set -a
# shellcheck disable=SC1090
source "${BACKUP_ENV_FILE}"
set +a

: "${BACKUP_PGDATABASE:?BACKUP_PGDATABASE is required}"
: "${BACKUP_PGUSER:?BACKUP_PGUSER is required}"
: "${BACKUP_PGPASSWORD:?BACKUP_PGPASSWORD is required}"

# The password is passed through the environment, never as a command argument.
export PGHOST="${BACKUP_PGHOST:-127.0.0.1}"
export PGPORT="${BACKUP_PGPORT:-5432}"
export PGUSER="${BACKUP_PGUSER}"
export PGPASSWORD="${BACKUP_PGPASSWORD}"
export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-10}"

mkdir -p "${BACKUP_DIR}" "${STATUS_DIR}"
chmod 700 "${BACKUP_DIR}" "${STATUS_DIR}"
umask 077

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NAME="oweline-${STAMP}.dump"
TMPDIR_B="$(mktemp -d)"
trap 'rm -rf "${TMPDIR_B}"' EXIT

status_fail() {
  printf '{"ok":false,"ts":"%s","error":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" \
    > "${STATUS_DIR}/last-backup.json"
  echo "backup failed: $1" >&2
  if [[ -n "${ALERT_WEBHOOK_URL:-}" ]]; then
    curl -fsS --max-time 15 -X POST "${ALERT_WEBHOOK_URL}" \
      -H 'content-type: application/json' \
      -d "{\"service\":\"oweline-db-backup\",\"status\":\"failed\",\"message\":\"$1\",\"ts\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" \
      >/dev/null 2>&1 || true
  fi
  exit 1
}

[[ -r "${BACKUP_KEY_FILE}" ]] || status_fail "backup key file missing: ${BACKUP_KEY_FILE}"
[[ -x "${NODE_BIN}" ]] || status_fail "node runtime missing: ${NODE_BIN}"
[[ -f "${CRYPTO_TOOL}" ]] || status_fail "backup crypto tool missing: ${CRYPTO_TOOL}"
[[ -x "${PG_BIN}/pg_dump" ]] || command -v pg_dump >/dev/null 2>&1 || status_fail "pg_dump is not installed"

echo "==> dumping ${BACKUP_PGDATABASE}"
"${PG_BIN}/pg_dump" --format=custom --no-owner --no-privileges --compress=6 \
  --file="${TMPDIR_B}/${NAME}" --dbname="${BACKUP_PGDATABASE}" || status_fail "pg_dump failed"
[[ -s "${TMPDIR_B}/${NAME}" ]] || status_fail "dump file is empty"

echo "==> encrypting (AES-256-GCM) and writing the manifest"
"${NODE_BIN}" "${CRYPTO_TOOL}" encrypt \
  --key-file "${BACKUP_KEY_FILE}" \
  --in "${TMPDIR_B}/${NAME}" \
  --out "${TMPDIR_B}/${NAME}.enc" \
  --manifest "${TMPDIR_B}/${NAME}.enc.manifest.json" \
  --source "${NAME}" || status_fail "encryption failed"

LOCAL_PATH="${BACKUP_DIR}/${NAME}.enc"
LOCAL_MANIFEST="${BACKUP_DIR}/${NAME}.enc.manifest.json"
cp -f "${TMPDIR_B}/${NAME}.enc" "${LOCAL_PATH}"
cp -f "${TMPDIR_B}/${NAME}.enc.manifest.json" "${LOCAL_MANIFEST}"
chmod 600 "${LOCAL_PATH}" "${LOCAL_MANIFEST}"

REMOTE_STATE="skipped"
if [[ -n "${BACKUP_BUCKET:-}" ]]; then
  command -v ossutil >/dev/null 2>&1 || status_fail "ossutil is required for OSS upload"
  OBJECT="oss://${BACKUP_BUCKET}/${BACKUP_PREFIX:-db/}${NAME}.enc"
  MANIFEST_OBJECT="oss://${BACKUP_BUCKET}/${BACKUP_PREFIX:-db/}${NAME}.enc.manifest.json"
  echo "==> uploading ${OBJECT}"
  ossutil cp -f -e "${OSS_INTERNAL}" "${LOCAL_PATH}" "${OBJECT}" || status_fail "oss upload failed"
  ossutil cp -f -e "${OSS_INTERNAL}" "${LOCAL_MANIFEST}" "${MANIFEST_OBJECT}" || status_fail "oss manifest upload failed"

  echo "==> downloading the uploaded objects again and verifying them"
  ossutil cp -f -e "${OSS_INTERNAL}" "${OBJECT}" "${TMPDIR_B}/roundtrip.enc" || status_fail "oss download failed"
  ossutil cp -f -e "${OSS_INTERNAL}" "${MANIFEST_OBJECT}" "${TMPDIR_B}/roundtrip.manifest.json" || status_fail "oss manifest download failed"
  "${NODE_BIN}" "${CRYPTO_TOOL}" verify \
    --key-file "${BACKUP_KEY_FILE}" \
    --in "${TMPDIR_B}/roundtrip.enc" \
    --manifest "${TMPDIR_B}/roundtrip.manifest.json" || status_fail "the object stored in OSS does not match the manifest"
  REMOTE_STATE="uploaded-and-verified"
fi

RETENTION="${BACKUP_RETENTION_DAYS:-14}"
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'oweline-*.dump.enc*' -mtime "+${RETENTION}" -delete

MANIFEST_SUMMARY="$(cat "${LOCAL_MANIFEST}" | tr -d '\n')"
printf '{"ok":true,"ts":"%s","file":"%s","remote":"%s","manifest":%s}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${NAME}.enc" "${REMOTE_STATE}" "${MANIFEST_SUMMARY}" \
  > "${STATUS_DIR}/last-backup.json"
chmod 600 "${STATUS_DIR}/last-backup.json"

echo "backup complete: ${LOCAL_PATH} (remote=${REMOTE_STATE})"