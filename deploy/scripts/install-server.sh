#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
NODE_VERSION="${NODE_VERSION:-22.14.0}"
NODE_DIR="/opt/oweline/node"

dnf -y install nginx firewalld jq tar gzip curl shadow-utils openssl unzip

if ! id oweline >/dev/null 2>&1; then
  useradd --system --home-dir /opt/oweline --shell /sbin/nologin oweline
fi

mkdir -p /opt/oweline/releases /etc/oweline /var/lib/oweline /var/log/nginx \
  /etc/systemd/journald.conf.d /etc/logrotate.d /etc/nginx/ssl
# /opt/oweline holds root-executed scripts and the runtime, so it stays owned
# by root. Only the runtime state directory belongs to the service account.
chown -R root:root /opt/oweline
install -d -o oweline -g oweline -m 0750 /var/lib/oweline /var/lib/oweline/next-cache
chmod 750 /etc/oweline

if [[ ! -x "${NODE_DIR}/bin/node" ]]; then
  tmpdir="$(mktemp -d)"
  trap 'rm -rf "${tmpdir}"' EXIT
  (
    cd "${tmpdir}"
    curl -fsSLO --retry 3 "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz"
    curl -fsSLO --retry 3 "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt"
    grep " node-v${NODE_VERSION}-linux-x64.tar.xz$" SHASUMS256.txt | sha256sum -c -
    tar -xJf "node-v${NODE_VERSION}-linux-x64.tar.xz"
  )
  mkdir -p /opt/oweline
  cp -a "${tmpdir}/node-v${NODE_VERSION}-linux-x64" "${NODE_DIR}"
fi

ln -sfn "${NODE_DIR}/bin/node" /usr/local/bin/node
ln -sfn "${NODE_DIR}/bin/npm" /usr/local/bin/npm
ln -sfn "${NODE_DIR}/bin/npx" /usr/local/bin/npx

# ossutil is used for the internal OSS artifact download and for the encrypted
# database backup upload. The archive checksum is pinned to the published value.
OSSUTIL_VERSION="1.7.19"
OSSUTIL_ZIP_SHA256="dcc512e4a893e16bbee63bc769339d8e56b21744fd83c8212a9d8baf28767343"
if ! command -v ossutil >/dev/null 2>&1; then
  tmpdir="$(mktemp -d)"
  trap 'rm -rf "${tmpdir}"' EXIT
  (
    cd "${tmpdir}"
    curl -fsSLO --retry 3 "https://gosspublic.alicdn.com/ossutil/${OSSUTIL_VERSION}/ossutil-v${OSSUTIL_VERSION}-linux-amd64.zip"
    echo "${OSSUTIL_ZIP_SHA256}  ossutil-v${OSSUTIL_VERSION}-linux-amd64.zip" | sha256sum -c -
    unzip -q "ossutil-v${OSSUTIL_VERSION}-linux-amd64.zip"
  )
  # The archive contains a versioned directory, so the binary is located
  # instead of being assumed at the archive root.
  OSSUTIL_BIN="$(find "${tmpdir}" -type f -name ossutil | head -n 1)"
  [[ -n "${OSSUTIL_BIN}" ]] || { echo "ossutil binary not found in the archive" >&2; exit 1; }
  install -m 0755 "${OSSUTIL_BIN}" /usr/local/bin/ossutil
fi

# Pinned migration CLI. The web artifact never builds Next.js on this host.
# drizzle-kit imports "drizzle-orm/version" from its own resolution path, so
# drizzle-orm has to live in the same global prefix; the standalone artifact
# does not ship it.
npm install --global drizzle-kit@0.31.11 drizzle-orm@0.45.4 postgres@3.4.9

install -m 0644 "${REPO_ROOT}/deploy/systemd/oweline-web.service" /etc/systemd/system/oweline-web.service
install -m 0644 "${REPO_ROOT}/deploy/systemd/oweline-worker.service" /etc/systemd/system/oweline-worker.service
install -m 0644 "${REPO_ROOT}/deploy/systemd/oweline-worker-health.service" /etc/systemd/system/oweline-worker-health.service
install -m 0644 "${REPO_ROOT}/deploy/systemd/oweline-worker-health.timer" /etc/systemd/system/oweline-worker-health.timer
install -m 0644 "${REPO_ROOT}/deploy/nginx/oweline.conf" /etc/nginx/conf.d/oweline.conf
install -m 0644 "${REPO_ROOT}/deploy/logrotate/oweline-nginx" /etc/logrotate.d/oweline-nginx
install -m 0644 "${REPO_ROOT}/deploy/journald/oweline.conf" /etc/systemd/journald.conf.d/oweline.conf
# The scripts in /opt/oweline/bin are executed by root (systemd units with
# User=root and the migration/backup helpers). The directory must therefore be
# owned by root: a writable directory would let the unprivileged runtime user
# replace a root-executed script.
install -d -o root -g root -m 0755 /opt/oweline/bin
install -m 0755 "${REPO_ROOT}/deploy/scripts/migrate.sh" /opt/oweline/bin/migrate.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/deploy.sh" /opt/oweline/bin/deploy.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/rollback.sh" /opt/oweline/bin/rollback.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/smoke-test.sh" /opt/oweline/bin/smoke-test.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/check-instance.sh" /opt/oweline/bin/check-instance.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/install-postgres.sh" /opt/oweline/bin/install-postgres.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/backup-db.sh" /opt/oweline/bin/backup-db.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/verify-backup-restore.sh" /opt/oweline/bin/verify-backup-restore.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/verify-migrations.sh" /opt/oweline/bin/verify-migrations.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/apply-creem-dedupe-index.sh" /opt/oweline/bin/apply-creem-dedupe-index.sh
install -m 0755 "${REPO_ROOT}/deploy/scripts/backup-crypto.mjs" /opt/oweline/bin/backup-crypto.mjs
install -m 0644 "${REPO_ROOT}/deploy/systemd/oweline-db-backup.service" /etc/systemd/system/oweline-db-backup.service
install -m 0644 "${REPO_ROOT}/deploy/systemd/oweline-db-backup-alert.service" /etc/systemd/system/oweline-db-backup-alert.service
install -m 0755 "${REPO_ROOT}/deploy/scripts/backup-alert.sh" /opt/oweline/bin/backup-alert.sh
install -m 0644 "${REPO_ROOT}/deploy/systemd/oweline-db-backup.timer" /etc/systemd/system/oweline-db-backup.timer
install -m 0644 "${REPO_ROOT}/deploy/postgres/oweline.conf" /etc/oweline/postgres-tuning.conf

systemctl daemon-reload

# The backup unit depends on the PostgreSQL unit. PGDG ships
# postgresql-<major>.service on RHEL 8, but the name is detected at install
# time instead of being assumed. install-postgres.sh writes the detected
# name once the server package is installed; before that the generic unit
# name is kept.
PG_SYSTEMD_UNIT="$(cat /etc/oweline/pg-systemd-unit 2>/dev/null || true)"
if [[ -z "${PG_SYSTEMD_UNIT}" ]]; then
  for candidate in postgresql-16.service postgresql.service; do
    if systemctl list-unit-files "${candidate}" --no-legend 2>/dev/null | grep -q "^${candidate}"; then
      PG_SYSTEMD_UNIT="${candidate}"
      printf '%s\n' "${PG_SYSTEMD_UNIT}" > /etc/oweline/pg-systemd-unit
      break
    fi
  done
fi
if [[ -n "${PG_SYSTEMD_UNIT}" ]]; then
  sed -i "s|^Requires=.*postgresql.*service$|Requires=${PG_SYSTEMD_UNIT}|" /etc/systemd/system/oweline-db-backup.service
  sed -i "s|^After=.*postgresql.*service$|After=${PG_SYSTEMD_UNIT}|" /etc/systemd/system/oweline-db-backup.service
  # The backup also needs the PostgreSQL binaries on PATH.
  sed -i "s|^Environment=PATH=.*$|Environment=PATH=/usr/pgsql-16/bin:/opt/oweline/node/bin:/usr/local/bin:/usr/bin:/bin|" /etc/systemd/system/oweline-db-backup.service
fi
systemctl daemon-reload

# firewalld is the host-level second layer. Enabling it before the SSH
# service is allowed would lock the operator out, so the SSH service is added
# first and the reload is only accepted when sshd is still listening.
if [[ "${OWELINE_ENABLE_FIREWALLD:-1}" == "1" ]]; then
  # firewalld is the host-level second layer. A host where the daemon is not
  # running must not abort the install: `firewall-cmd` exits non-zero and
  # `set -e` would kill the whole deployment. The Alibaba Cloud security
  # group stays the primary boundary in that case.
  if ! systemctl is-active --quiet firewalld; then
    # The AL3 default public zone already carries the ssh service, so
    # starting the daemon keeps the operator reachable. If the start fails
    # the host is left exactly as it was.
    systemctl start firewalld || true
  fi
  if systemctl is-active --quiet firewalld; then
    firewall-cmd --permanent --add-service=ssh || true
    firewall-cmd --permanent --add-service=http || true
    firewall-cmd --permanent --add-service=https || true
    # cockpit is not part of this deployment and would expose an extra port.
    firewall-cmd --permanent --remove-service=cockpit || true
    if firewall-cmd --reload && ss -lnt | grep -q ':22'; then
      systemctl enable firewalld
    else
      echo "firewalld reload failed or sshd is not listening; leaving firewalld disabled" >&2
    fi
  else
    echo "firewalld is not running; the host firewall is left to the Alibaba Cloud security group" >&2
  fi
else
  echo "firewalld skipped (OWELINE_ENABLE_FIREWALLD=0)"
fi
systemctl restart systemd-journald
if [[ -f /etc/nginx/ssl/oweline-origin.pem && -f /etc/nginx/ssl/oweline-origin.key ]]; then
  nginx -t
  systemctl enable --now nginx
else
  echo "place Cloudflare Origin Certificate at /etc/nginx/ssl/oweline-origin.{pem,key}, then run: nginx -t && systemctl enable --now nginx"
fi
# Boot-time units must come back automatically after a reboot.
# The units are started as well: a timer that is only enabled never fires.
systemctl enable --now oweline-web.service oweline-worker.service \
  oweline-worker-health.timer oweline-db-backup.timer

systemd-analyze verify /etc/systemd/system/oweline-web.service /etc/systemd/system/oweline-worker.service \
  /etc/systemd/system/oweline-worker-health.service /etc/systemd/system/oweline-worker-health.timer \
  || echo "note: verify reports the missing first release at /opt/oweline/current until the first deploy"

echo "server scaffold installed; create /etc/oweline/web.env, worker.env and backup.env with mode 0600"
echo "next: sudo OWELINE_DB_PASSWORD_FILE=/root/pg.pass /opt/oweline/bin/install-postgres.sh"
