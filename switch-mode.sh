#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-}"
SSH_OPTS="-o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=5 -o LogLevel=ERROR"

HOST="${SUPERBIRD_HOST:-}"
if [ -z "$HOST" ]; then
  for h in thingdeck.local bridgething.local nocturne.local 10.42.1.42; do
    if ssh $SSH_OPTS -o BatchMode=yes "root@$h" "true" 2>/dev/null; then
      HOST="$h"
      break
    fi
  done
fi

case "$MODE" in
  thingdeck)
    "$(cd "$(dirname "$0")" && pwd)/deploy.sh"
    ;;
  native|bridgething|nocturne)
    ssh $SSH_OPTS "root@$HOST" 'rm -f /opt/bridgething/kiosk-env /opt/nocturne/kiosk-env && pkill -x thingdeckd 2>/dev/null || true && systemctl restart chromium-kiosk.service'
    echo "Switched Car Thing ($HOST) back to native UI."
    ;;
  *)
    echo "Usage: $0 [thingdeck|native]"
    exit 1
    ;;
esac
