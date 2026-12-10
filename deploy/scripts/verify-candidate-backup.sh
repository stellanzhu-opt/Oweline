#!/usr/bin/env bash
# Verify the shipped encryption and restore scripts against a disposable PG16 service.
set -euo pipefail

CONTAINER="${1:?pass the test PostgreSQL container ID}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
NODE="$(realpath -- "${BACKUP_TEST_NODE:-$(command -v node)}")"
[[ "$(docker inspect --format '{{.Config.Image}}' "${CONTAINER}")" == "postgres:16" ]] || {
  echo "expected the disposable postgres:16 service" >&2
  exit 1
}
docker exec "${CONTAINER}" sh -ec 'test "$POSTGRES_DB" = oweline_test && test "$POSTGRES_USER" = oweline_test'
WORK="$(docker exec "${CONTAINER}" mktemp -d /tmp/oweline-candidate-backup.XXXXXX)"
docker cp "${NODE}" "${CONTAINER}:${WORK}/node"
docker cp "${ROOT}/deploy/scripts/backup-crypto.mjs" "${CONTAINER}:${WORK}/backup-crypto.mjs"
docker cp "${ROOT}/deploy/scripts/verify-backup-restore.sh" "${CONTAINER}:${WORK}/verify-backup-restore.sh"

docker exec -i "${CONTAINER}" bash -s -- "${WORK}" <<'SH'
set -euo pipefail
work="$1"
cd "$work"
chmod 700 ./node
umask 077
pg_bin="$(pg_config --bindir)"
mkdir -m 755 scratch-parent
touch scratch-parent/keep
head -c 48 /dev/urandom | base64 > key
pg_dump -U oweline_test -Fc -d oweline_test -f candidate.dump
./node backup-crypto.mjs encrypt --key-file key --in candidate.dump --out oweline-candidate.dump.enc \
  --manifest oweline-candidate.dump.enc.manifest.json --source candidate
run_restore() {
  # PostgreSQL's OS account must be able to traverse the scratch parent.
  chmod 711 "$work"
  PG_BIN="$pg_bin" CRYPTO_TOOL="$work/backup-crypto.mjs" NODE_BIN="$work/node" \
    RESTORE_ROOT="${RESTORE_TEST_ROOT:-$work/scratch-parent}" PRODUCTION_PGDATA="$PGDATA" \
    bash verify-backup-restore.sh --dir "$work" --object oweline-candidate.dump.enc --key-file key "$@"
}
if RESTORE_TEST_ROOT="$PGDATA/../$(basename "$PGDATA")/unsafe-child" run_restore --verify-only; then
  echo "restore path overlap was accepted" >&2
  exit 1
fi
run_restore
test -f scratch-parent/keep
test -z "$(find scratch-parent -maxdepth 1 -type d -name 'oweline-restore.*' -print -quit)"
SH
