#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

ARTIFACT_REF="${1:?usage: deploy.sh <artifact-path|https-url|oss-uri> <git-sha> [sha256]}"
SHA="${2:?usage: deploy.sh <artifact-path|https-url|oss-uri> <git-sha> [sha256]}"
EXPECTED_SHA256="${3:-}"
RELEASES_DIR="/opt/oweline/releases"
RELEASE_DIR="${RELEASES_DIR}/${SHA}"

[[ "${SHA}" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "invalid release id" >&2; exit 1; }

LOCAL_ARTIFACT="${ARTIFACT_REF}"
DOWNLOADED_ARTIFACT=0
if [[ "${ARTIFACT_REF}" == http://* || "${ARTIFACT_REF}" == https://* ]]; then
  LOCAL_ARTIFACT="/tmp/oweline-web-${SHA}.tar.gz"
  DOWNLOADED_ARTIFACT=1
  curl -fL --retry 3 --connect-timeout 15 "${ARTIFACT_REF}" -o "${LOCAL_ARTIFACT}"
elif [[ "${ARTIFACT_REF}" == oss://* ]]; then
  command -v ossutil >/dev/null 2>&1 || { echo "ossutil is required for oss:// artifact refs" >&2; exit 1; }
  LOCAL_ARTIFACT="/tmp/oweline-web-${SHA}.tar.gz"
  DOWNLOADED_ARTIFACT=1
  ossutil cp "${ARTIFACT_REF}" "${LOCAL_ARTIFACT}" -f \
    -e "${OSS_INTERNAL_ENDPOINT:-https://oss-us-east-1-internal.aliyuncs.com}"
else
  LOCAL_ARTIFACT="$(readlink -f "${ARTIFACT_REF}")"
fi
if [[ "${DOWNLOADED_ARTIFACT}" == 1 ]]; then
  trap 'rm -f "${LOCAL_ARTIFACT}"' EXIT
fi

[[ -f "${LOCAL_ARTIFACT}" ]] || { echo "artifact not found: ${LOCAL_ARTIFACT}" >&2; exit 1; }
if [[ -n "${EXPECTED_SHA256}" ]]; then
  echo "${EXPECTED_SHA256}  ${LOCAL_ARTIFACT}" | sha256sum -c -
fi

# Releases are root-owned and read-only for the runtime user. The Next.js
# cache lives outside the release so that ProtectSystem=strict can keep the
# release tree read-only.
install -d -o root -g root -m 0755 "${RELEASES_DIR}"
rm -rf "${RELEASE_DIR}"
install -d -o root -g root -m 0755 "${RELEASE_DIR}"
tar -xzf "${LOCAL_ARTIFACT}" -C "${RELEASE_DIR}"

for required in server.js scripts/worker.mjs scripts/worker-health.mjs drizzle drizzle.config.production.mjs; do
  [[ -e "${RELEASE_DIR}/${required}" ]] || { echo "artifact missing ${required}" >&2; exit 1; }
done

if [[ -f "${RELEASE_DIR}/deploy/runtime-overlay.json" ]]; then
  NODE_BIN="${NODE_BIN:-/opt/oweline/node/bin/node}"
  if [[ ! -x "${NODE_BIN}" ]]; then
    NODE_BIN="$(command -v node || true)"
  fi
  [[ -n "${NODE_BIN}" && -x "${NODE_BIN}" ]] || { echo "node is required for the runtime secret overlay" >&2; exit 1; }
  "${NODE_BIN}" "${RELEASE_DIR}/deploy/scripts/merge-runtime-env.mjs" \
    "${RELEASE_DIR}/deploy/runtime-overlay.json" "/etc/oweline/web.env"
  rm -f "${RELEASE_DIR}/deploy/runtime-overlay.json"
fi

# The operational helpers in /opt/oweline/bin are root-executed by systemd and
# by the CI forced command. They have to follow the release, otherwise a fix
# to a backup or deploy script would only apply on the next server bootstrap.
for helper in migrate.sh deploy.sh rollback.sh smoke-test.sh check-instance.sh \
  backup-db.sh verify-backup-restore.sh verify-migrations.sh \
  apply-creem-dedupe-index.sh backup-alert.sh ci-deploy.sh; do
  if [[ -f "${RELEASE_DIR}/deploy/scripts/${helper}" ]]; then
    install -m 0755 "${RELEASE_DIR}/deploy/scripts/${helper}" "/opt/oweline/bin/${helper}"
  fi
done
if [[ -f "${RELEASE_DIR}/deploy/scripts/backup-crypto.mjs" ]]; then
  install -m 0755 "${RELEASE_DIR}/deploy/scripts/backup-crypto.mjs" /opt/oweline/bin/backup-crypto.mjs
fi
if [[ -f "${RELEASE_DIR}/deploy/scripts/merge-runtime-env.mjs" ]]; then
  install -m 0755 "${RELEASE_DIR}/deploy/scripts/merge-runtime-env.mjs" /opt/oweline/bin/merge-runtime-env.mjs
fi

chown -R root:root "${RELEASE_DIR}"
install -d -o oweline -g oweline -m 0750 /var/lib/oweline/next-cache
rm -rf "${RELEASE_DIR}/.next/cache"
ln -sfn /var/lib/oweline/next-cache "${RELEASE_DIR}/.next/cache"
systemctl stop oweline-worker oweline-web || true

# Migrations run before the new release is exposed. If this fails, the old
# release stays selected and the operator must investigate before retrying.
if ! MIGRATION_DIR="${RELEASE_DIR}" /opt/oweline/bin/migrate.sh; then
  echo "migration failed; restarting the previous release" >&2
  systemctl start oweline-web oweline-worker || true
  exit 1
fi

ln -sfn "${RELEASE_DIR}" /opt/oweline/current
install -d -m 0755 /etc/systemd/system/oweline-web.service.d
printf '[Service]\nEnvironment=APP_VERSION=%s\n' "${SHA}" > /etc/systemd/system/oweline-web.service.d/version.conf
# systemd applies EnvironmentFile after Environment=, so a stale APP_VERSION
# in web.env would win over the drop-in and the health endpoint would keep
# reporting the previous release. The file is updated in place so the
# reported version always matches the running artifact.
if [[ -f /etc/oweline/web.env ]]; then
  if grep -q '^APP_VERSION=' /etc/oweline/web.env; then
    sed -i "s|^APP_VERSION=.*$|APP_VERSION=${SHA}|" /etc/oweline/web.env
  else
    printf 'APP_VERSION=%s\n' "${SHA}" >> /etc/oweline/web.env
  fi
  chmod 0600 /etc/oweline/web.env
fi
systemctl daemon-reload
systemctl start oweline-web

for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:3000/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

if ! curl -fsS "http://127.0.0.1:3000/api/health" >/dev/null; then
  echo "health check failed; rolling back" >&2
  /opt/oweline/bin/rollback.sh
  exit 1
fi

systemctl start oweline-worker
systemctl enable --now oweline-worker-health.timer
echo "release ${SHA} active"

# Keep the current and two previous releases. Every path is constrained to the
# releases directory before deletion.
mapfile -t old < <(find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' \
  | sort -nr | tail -n +4 | cut -d' ' -f2-)
for path in "${old[@]:-}"; do
  # The guard is the statement, so an empty or out-of-scope path must not be
  # the last command of the loop: under `set -e` a false condition there would
  # abort the script after a successful deployment.
  if [[ -n "${path}" && "${path}" == "${RELEASES_DIR}"/* ]]; then
    rm -rf "${path}"
  fi
done
exit 0
