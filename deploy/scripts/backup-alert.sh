#!/usr/bin/env bash
# Reports a failed database backup. This alert path is intentionally separate
# from the business sending switch: a missing backup must be reported even
# while customer email is paused.
set -euo pipefail

STATUS_DIR="${BACKUP_STATUS_DIR:-/var/lib/oweline/backup-status}"
DETAIL=""
if [[ -r "${STATUS_DIR}/last-backup.json" ]]; then
  DETAIL="$(cat "${STATUS_DIR}/last-backup.json")"
fi

if [[ -z "${ALERT_WEBHOOK_URL:-}" ]]; then
  echo "no ALERT_WEBHOOK_URL configured; backup failure recorded locally only" >&2
  echo "${DETAIL}" >&2
  exit 0
fi

PAYLOAD="$(printf '{"text":"Oweline database backup failed on %s: %s"}' "$(hostname -f 2>/dev/null || hostname)" "${DETAIL}")"
curl -fsS --max-time 20 -X POST -H 'Content-Type: application/json' \
  --data "${PAYLOAD}" "${ALERT_WEBHOOK_URL}" >/dev/null
echo "backup failure alert sent"