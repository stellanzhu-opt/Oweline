#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

RELEASES_DIR="/opt/oweline/releases"
TARGET="${1:-}"
if [[ -z "${TARGET}" ]]; then
  TARGET="$(find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' \
    | sort -nr | sed -n '2p' | cut -d' ' -f2-)"
fi

[[ -n "${TARGET}" && "${TARGET}" == "${RELEASES_DIR}"/* ]] || {
  echo "no previous release found" >&2
  exit 1
}

systemctl stop oweline-worker oweline-web || true
ln -sfn "${TARGET}" /opt/oweline/current
install -d -m 0755 /etc/systemd/system/oweline-web.service.d
printf '[Service]\nEnvironment=APP_VERSION=%s\n' "$(basename "${TARGET}")" \
  > /etc/systemd/system/oweline-web.service.d/version.conf
systemctl daemon-reload
systemctl start oweline-web
sleep 3
curl -fsS "http://127.0.0.1:3000/api/health" >/dev/null
systemctl start oweline-worker
echo "rolled back to ${TARGET}"
echo "NOTE: database migrations are forward-only; restore the pre-deploy backup if incompatible."
