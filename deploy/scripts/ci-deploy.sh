#!/usr/bin/env bash
# Forced command for the CI deploy key.
#
# The key in the deploy account's authorized_keys points at this script, so
# the only thing a holder of the key can do on this host is run a deployment.
# The requested command arrives in SSH_ORIGINAL_COMMAND and is validated
# against a strict pattern before anything is executed.
set -euo pipefail

LOG=/var/log/oweline/deploy.log
mkdir -p "$(dirname "${LOG}")"
chmod 0750 "$(dirname "${LOG}")"

log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "${LOG}"
}

ORIGINAL="${SSH_ORIGINAL_COMMAND:-}"
log "requested: ${ORIGINAL}"

# The pattern lives in a variable: an inline regular expression with groups
# would be parsed by bash as a subshell.
PATTERN="^sudo /opt/oweline/bin/deploy\.sh '([^']+)' '([0-9a-f]{7,64})' '([0-9a-f]{64})'$"
if [[ ! "${ORIGINAL}" =~ ${PATTERN} ]]; then
  log "rejected: the command did not match the allowed deployment shape"
  echo "this account may only run the deployment helper" >&2
  exit 126
fi

URL="${BASH_REMATCH[1]}"
SHA="${BASH_REMATCH[2]}"
SHA256="${BASH_REMATCH[3]}"

log "starting deploy sha=${SHA}"
sudo /opt/oweline/bin/deploy.sh "${URL}" "${SHA}" "${SHA256}"