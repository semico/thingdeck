#!/usr/bin/env bash
set -euo pipefail

SSH_OPTS="-o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=5 -o LogLevel=ERROR"
ROOT="$(cd "$(dirname "$0")" && pwd)"

HOST="${SUPERBIRD_HOST:-}"
if [ -z "$HOST" ]; then
  for h in thingdeck.local bridgething.local nocturne.local 10.42.1.42; do
    if ssh $SSH_OPTS -o BatchMode=yes "root@$h" "true" 2>/dev/null; then
      HOST="$h"
      break
    fi
  done
fi

if [ -z "$HOST" ]; then
  echo "Could not reach Car Thing (tried thingdeck.local, bridgething.local, nocturne.local, 10.42.1.42)" >&2
  exit 1
fi

echo "[1/4] Preparing /var/lib/thingdeck on $HOST..."
ssh $SSH_OPTS "root@$HOST" '
set -e
mkdir -p /var/lib/thingdeck/bin /var/lib/thingdeck/web
if [ ! -f /var/lib/thingdeck/config.json ] && [ -f /var/lib/cardock/config.json ]; then
  cp /var/lib/cardock/config.json /var/lib/thingdeck/config.json
fi
'

echo "[2/4] Uploading thingdeckd-arm64 and web bundle..."
scp $SSH_OPTS "$ROOT/dist/thingdeckd-arm64" "root@$HOST:/var/lib/thingdeck/bin/thingdeckd.new"
tar -czf - -C "$ROOT/web/dist" . | ssh $SSH_OPTS "root@$HOST" "rm -rf /var/lib/thingdeck/web/* && tar -xzf - -C /var/lib/thingdeck/web"

echo "[3/4] Installing persistent boot hook and restarting kiosk..."
ssh $SSH_OPTS "root@$HOST" '
set -e
systemctl stop cardockd.service thingdeckd.service 2>/dev/null || true
pkill -x cardockd 2>/dev/null || true
pkill -x thingdeckd 2>/dev/null || true

mv /var/lib/thingdeck/bin/thingdeckd.new /var/lib/thingdeck/bin/thingdeckd
chmod +x /var/lib/thingdeck/bin/thingdeckd

KIOSK_ENV=""
if [ -d /opt/bridgething ]; then
  KIOSK_ENV="/opt/bridgething/kiosk-env"
elif [ -d /opt/nocturne ]; then
  KIOSK_ENV="/opt/nocturne/kiosk-env"
fi

if [ -n "$KIOSK_ENV" ]; then
  cat > "$KIOSK_ENV" <<'"'"'EOF'"'"'
KIOSK_URL=http://127.0.0.1:7700/
KIOSK_PROXY_SERVER=
if ! pgrep -x thingdeckd >/dev/null 2>&1 && [ -x /var/lib/thingdeck/bin/thingdeckd ]; then
    nohup /var/lib/thingdeck/bin/thingdeckd \
        --listen 0.0.0.0:7700 \
        --web /var/lib/thingdeck/web \
        --config /var/lib/thingdeck/config.json \
        --bt-channel 4 >/var/lib/thingdeck/thingdeckd.log 2>&1 </dev/null &
    for _i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
        wget -q -T 1 -O /dev/null http://127.0.0.1:7700/api/status && break
        sleep 0.2
    done
fi
EOF
fi

systemctl restart chromium-kiosk.service
sleep 2
'

echo "[4/4] Verifying thingdeckd and kiosk status..."
ssh $SSH_OPTS "root@$HOST" "pgrep -a thingdeckd && systemctl is-active chromium-kiosk.service && wget -qO- http://127.0.0.1:7700/api/status"
echo ""
echo "Done! Thing Deck is now persistent across reboots on $HOST."
echo "Studio URL: http://10.42.1.42:7700/studio (or http://$HOST:7700/studio)"
