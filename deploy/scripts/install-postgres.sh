#!/usr/bin/env bash
# Install and configure PostgreSQL 16 on Alibaba Cloud Linux 3 (RHEL 8 family).
#
# The database is bound to 127.0.0.1 only. No security-group rule may open
# 5432, and this script never writes a rule that would.
#
# Supply chain: the repository base URL is pinned, the PGDG signing key is
# pinned by SHA-256, and the package release is pinned. Verification is never
# disabled.
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
PG_MAJOR="${PG_MAJOR:-16}"
PG_BIN="/usr/pgsql-${PG_MAJOR}/bin"
PGDATA="${PGDATA:-/var/lib/pgsql/16/data}"

# Upstream PGDG reorganised its yum layout: the historical
# /pub/repos/yum/EL-8-x86_64/ path now returns 404 and the current layout is
# /pub/repos/yum/<major>/redhat/<distro>-<arch>/.
PG_REPO_BASEURL="https://download.postgresql.org/pub/repos/yum/${PG_MAJOR}/redhat/rhel-8-x86_64"
# The upstream keys directory states that the PGDG-prefixed key files sign
# PostgreSQL 11 and above, while the archived RPM-GPG-KEY-PGDG file only
# carries the 2008 DSA key used for v10 and older. The 16.x RPMs and the
# repository metadata are signed by 40BCA2B408B40D20, so the RHEL key file
# is the one that has to be pinned here.
PG_REPO_GPGKEY_URL="https://download.postgresql.org/pub/repos/yum/keys/PGDG-RPM-GPG-KEY-RHEL"
PG_REPO_GPGKEY_SHA256="a70c9527426017d00fa4e6f9d2941d515357a27a7be82e155248ece53bbe5453"
# The fingerprint is asserted as well, so a swapped file fails even if the
# SHA-256 pin were ever updated by mistake.
PG_REPO_GPGKEY_FINGERPRINT="D4BF08AE67A0B4C7A1DBCCD240BCA2B408B40D20"
# Pinned package release (verified against the PGDG primary metadata).
PG_PACKAGE_RELEASE="${PG_PACKAGE_RELEASE:-16.15-1PGDG.rhel8.10}"

: "${OWELINE_DB_NAME:=oweline}"
: "${OWELINE_DB_USER:=oweline}"
: "${OWELINE_BACKUP_USER:=oweline_backup}"

# The database password never appears in a command line argument. Either point
# OWELINE_DB_PASSWORD_FILE at a 0600 file or answer the interactive prompt.
OWELINE_DB_PASSWORD_FILE="${OWELINE_DB_PASSWORD_FILE:-}"
if [[ -n "${OWELINE_DB_PASSWORD_FILE}" ]]; then
  [[ -r "${OWELINE_DB_PASSWORD_FILE}" ]] || { echo "cannot read ${OWELINE_DB_PASSWORD_FILE}" >&2; exit 1; }
  OWELINE_DB_PASSWORD="$(head -n1 "${OWELINE_DB_PASSWORD_FILE}")"
elif [[ -t 0 ]]; then
  printf 'Password for database role %s: ' "${OWELINE_DB_USER}" >&2
  read -r -s OWELINE_DB_PASSWORD
  printf '\n' >&2
else
  echo "set OWELINE_DB_PASSWORD_FILE to a 0600 file, or run this script interactively" >&2
  exit 1
fi

if [[ ! "${OWELINE_DB_PASSWORD}" =~ ^[A-Za-z0-9._~!@%^+=:-]{16,128}$ ]]; then
  echo "the database password must be 16-128 chars from [A-Za-z0-9._~!@%^+=:-]" >&2
  exit 1
fi

# The read-only backup role reuses the application password unless a separate
# one is supplied. Both roles are reachable from the loopback interface only.
OWELINE_BACKUP_PASSWORD_FILE="${OWELINE_BACKUP_PASSWORD_FILE:-}"
if [[ -n "${OWELINE_BACKUP_PASSWORD_FILE}" ]]; then
  [[ -r "${OWELINE_BACKUP_PASSWORD_FILE}" ]] || { echo "cannot read ${OWELINE_BACKUP_PASSWORD_FILE}" >&2; exit 1; }
  OWELINE_BACKUP_PASSWORD="$(head -n1 "${OWELINE_BACKUP_PASSWORD_FILE}")"
else
  OWELINE_BACKUP_PASSWORD="${OWELINE_DB_PASSWORD}"
fi
if [[ ! "${OWELINE_BACKUP_PASSWORD}" =~ ^[A-Za-z0-9._~!@%^+=:-]{16,128}$ ]]; then
  echo "the backup password must be 16-128 chars from [A-Za-z0-9._~!@%^+=:-]" >&2
  exit 1
fi
echo "==> configuring the pinned PGDG repository"
dnf -y install dnf-plugins-core ca-certificates curl
KEY_FILE="$(mktemp)"
cleanup() { rm -f "${KEY_FILE}"; }
trap cleanup EXIT
curl -fsSL --retry 3 -o "${KEY_FILE}" "${PG_REPO_GPGKEY_URL}"
echo "${PG_REPO_GPGKEY_SHA256}  ${KEY_FILE}" | sha256sum -c - >/dev/null
if ! gpg --show-keys --with-colons "${KEY_FILE}" 2>/dev/null | grep -q "^fpr:::::::::${PG_REPO_GPGKEY_FINGERPRINT}:"; then
  echo "the PGDG key file does not carry the expected fingerprint ${PG_REPO_GPGKEY_FINGERPRINT}" >&2
  exit 1
fi
rpm --import "${KEY_FILE}"
install -d -m 0755 /etc/yum.repos.d
cat > "/etc/yum.repos.d/pgdg-${PG_MAJOR}.repo" <<REPOEOF
[pgdg-${PG_MAJOR}]
name=PostgreSQL ${PG_MAJOR} for RHEL 8 (PGDG)
baseurl=${PG_REPO_BASEURL}/
enabled=1
gpgcheck=1
gpgkey=${PG_REPO_GPGKEY_URL}
REPOEOF

# Alibaba Cloud Linux ships a "postgresql" module; it must not shadow PGDG.
dnf -y module disable postgresql || true
dnf -y clean metadata
echo "==> installing postgresql${PG_MAJOR}-${PG_PACKAGE_RELEASE}"
dnf -y --enablerepo="pgdg-${PG_MAJOR}" install \
  "postgresql${PG_MAJOR}-${PG_PACKAGE_RELEASE}" \
  "postgresql${PG_MAJOR}-server-${PG_PACKAGE_RELEASE}" \
  "postgresql${PG_MAJOR}-contrib-${PG_PACKAGE_RELEASE}"

echo "==> initialising the cluster in ${PGDATA}"
install -d -o postgres -g postgres -m 0700 "${PGDATA}"
if [[ ! -f "${PGDATA}/PG_VERSION" ]]; then
  PG_LOCALE="C.UTF-8"
  if ! locale -a 2>/dev/null | grep -qxE 'C\.utf-?8'; then
    echo "warning: C.UTF-8 is not available on this host; falling back to --locale=C" >&2
    PG_LOCALE="C"
  fi
  runuser -u postgres -- "${PG_BIN}/initdb" -D "${PGDATA}" --encoding=UTF8 --locale="${PG_LOCALE}"
fi

echo "==> applying the Oweline tuning and authentication files"
install -d -o postgres -g postgres -m 0755 "${PGDATA}/conf.d"
install -m 0644 -o postgres -g postgres "${REPO_ROOT}/deploy/postgres/oweline.conf" "${PGDATA}/conf.d/oweline.conf"
if ! grep -q "^include_dir\s*=\s*'conf.d'" "${PGDATA}/postgresql.conf"; then
  printf "\ninclude_dir = 'conf.d'\n" >> "${PGDATA}/postgresql.conf"
fi
if [[ -f "${PGDATA}/pg_hba.conf" && ! -f "${PGDATA}/pg_hba.conf.oweline-orig" ]]; then
  cp -a "${PGDATA}/pg_hba.conf" "${PGDATA}/pg_hba.conf.oweline-orig"
fi
install -m 0600 -o postgres -g postgres "${REPO_ROOT}/deploy/postgres/pg_hba.conf" "${PGDATA}/pg_hba.conf"
echo "==> starting the service"
PG_SYSTEMD_UNIT=""
for candidate in "postgresql-${PG_MAJOR}.service" "postgresql.service"; do
  if systemctl list-unit-files "${candidate}" --no-legend 2>/dev/null | grep -q "^${candidate}"; then
    PG_SYSTEMD_UNIT="${candidate}"
    break
  fi
done
if [[ -z "${PG_SYSTEMD_UNIT}" ]]; then
  echo "no postgresql systemd unit found; install the PGDG server package first" >&2
  exit 1
fi
echo "using systemd unit ${PG_SYSTEMD_UNIT}"
systemctl enable --now "${PG_SYSTEMD_UNIT}"
systemctl restart "${PG_SYSTEMD_UNIT}"
install -d -m 0750 /etc/oweline
printf '%s\n' "${PG_SYSTEMD_UNIT}" > /etc/oweline/pg-systemd-unit

echo "==> creating the application role, the backup role and the database"
# The SQL is fed through stdin so the password never reaches a process
# argument list. format(%L) escapes the literal safely.
runuser -u postgres -- psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${OWELINE_DB_USER}') THEN
    EXECUTE format('ALTER ROLE %I WITH LOGIN PASSWORD %L', '${OWELINE_DB_USER}', '${OWELINE_DB_PASSWORD}');
  ELSE
    EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', '${OWELINE_DB_USER}', '${OWELINE_DB_PASSWORD}');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${OWELINE_BACKUP_USER}') THEN
    EXECUTE format('ALTER ROLE %I WITH LOGIN PASSWORD %L', '${OWELINE_BACKUP_USER}', '${OWELINE_BACKUP_PASSWORD}');
  ELSE
    EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', '${OWELINE_BACKUP_USER}', '${OWELINE_BACKUP_PASSWORD}');
  END IF;
END
\$\$;
SQL

runuser -u postgres -- psql -v ON_ERROR_STOP=1 -tAc \
  "select 1 from pg_database where datname='${OWELINE_DB_NAME}'" | grep -q 1 \
  || runuser -u postgres -- "${PG_BIN}/createdb" --owner="${OWELINE_DB_USER}" "${OWELINE_DB_NAME}"

# The backup role may read data but must not change it. pg_read_all_data
# covers tables, views and sequences; the schema usage right lets pg_dump
# resolve object definitions.
runuser -u postgres -- psql -v ON_ERROR_STOP=1 <<SQL
GRANT CONNECT ON DATABASE "${OWELINE_DB_NAME}" TO "${OWELINE_BACKUP_USER}";
GRANT USAGE ON SCHEMA public TO "${OWELINE_BACKUP_USER}";
GRANT pg_read_all_data TO "${OWELINE_BACKUP_USER}";
SQL

echo "==> verifying that PostgreSQL only listens on loopback"
sleep 2
LISTEN="$(ss -lntp 2>/dev/null | grep ':5432' || true)"
echo "${LISTEN}"
if [[ -z "${LISTEN}" ]]; then
  echo "PostgreSQL is not listening on 5432 — check systemctl status ${PG_SYSTEMD_UNIT}" >&2
  exit 1
fi
if echo "${LISTEN}" | grep -Ev '127\.0\.0\.1:5432|::1:5432|\[::1\]:5432' | grep -q .; then
  echo "PostgreSQL is listening on a non-loopback address — aborting" >&2
  exit 1
fi

cat <<'MSG'
PostgreSQL is installed and bound to 127.0.0.1.

Next steps:
  1. Put the same credentials into /etc/oweline/web.env (mode 0600). The
     password lives in PGPASSWORD, not in the URL:
       DATABASE_URL=postgres://oweline@127.0.0.1:5432/oweline?sslmode=disable
       PGPASSWORD=<the same password>
  2. Put the backup role into /etc/oweline/backup.env (mode 0600):
       BACKUP_PGUSER=oweline_backup
       PGPASSWORD=<the same password>
  3. Keep DB_POOL_MAX at or below 5 on this host.
  4. Run the migration, then the acceptance steps in deploy/README.md.
MSG