#!/usr/bin/env bash
# Create the restricted deployment account used by GitHub Actions.
#
# The account can only start a deployment through a forced command and can
# only reach root through a single sudoers entry that names one script.
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "run as root" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

DEPLOY_USER="${DEPLOY_USER:-deploy}"
DEPLOY_HOME="${DEPLOY_HOME:-/var/lib/oweline-deploy}"
# The CI public key. Provide it as a file so that the key never appears in a
# process argument list.
DEPLOY_KEY_FILE="${DEPLOY_KEY_FILE:-}"
if [[ -z "${DEPLOY_KEY_FILE}" || ! -r "${DEPLOY_KEY_FILE}" ]]; then
  echo "set DEPLOY_KEY_FILE to a file containing the CI public key" >&2
  exit 1
fi

id -u "${DEPLOY_USER}" >/dev/null 2>&1 || useradd --system --home-dir "${DEPLOY_HOME}" --shell /bin/bash "${DEPLOY_USER}"
install -d -m 0700 -o "${DEPLOY_USER}" -g "${DEPLOY_USER}" "${DEPLOY_HOME}"
install -d -m 0700 -o "${DEPLOY_USER}" -g "${DEPLOY_USER}" "${DEPLOY_HOME}/.ssh"

# The forced command restricts the key to deployment only. The public key is
# read from the file, so it never appears in the command line.
PUBKEY="$(cat "${DEPLOY_KEY_FILE}")"
if [[ -z "${PUBKEY}" || "${PUBKEY}" != ssh-ed25519* ]]; then
  echo "the CI public key file does not contain an OpenSSH ed25519 public key" >&2
  exit 1
fi
{
  printf 'command="/opt/oweline/bin/ci-deploy.sh",restrict,no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty %s\n' "${PUBKEY}"
} > "${DEPLOY_HOME}/.ssh/authorized_keys"
chown "${DEPLOY_USER}:${DEPLOY_USER}" "${DEPLOY_HOME}/.ssh/authorized_keys"
chmod 0600 "${DEPLOY_HOME}/.ssh/authorized_keys"

install -m 0755 "${REPO_ROOT}/deploy/scripts/ci-deploy.sh" /opt/oweline/bin/ci-deploy.sh
install -d -m 0750 /var/log/oweline

# A single sudoers entry: the deploy user may run exactly one script as root.
cat > /etc/sudoers.d/oweline-deploy <<'SUDOERS'
deploy ALL=(root) NOPASSWD: /opt/oweline/bin/deploy.sh
SUDOERS
chmod 0440 /etc/sudoers.d/oweline-deploy
chown root:root /etc/sudoers.d/oweline-deploy
visudo -c -f /etc/sudoers.d/oweline-deploy

echo "deploy account ready: ${DEPLOY_USER} (forced command + single sudoers entry)"