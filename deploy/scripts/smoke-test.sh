#!/usr/bin/env bash
set -euo pipefail

BASE="${BASE_URL:-http://127.0.0.1:3000}"

curl -fsS "${BASE}/api/health" | jq .
[[ "$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/")" == "200" ]]
[[ "$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/pricing")" == "200" ]]
[[ "$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/login")" == "200" ]]
[[ "$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/api/cron/dunning")" == "401" ]]

systemctl is-active --quiet oweline-web oweline-worker nginx

if [[ -f /etc/oweline/worker.env ]]; then
  set -a
  # shellcheck disable=SC1091
  source /etc/oweline/worker.env
  set +a
  node /opt/oweline/current/scripts/worker-health.mjs
fi

echo "smoke tests passed; no business email or payment was triggered"
