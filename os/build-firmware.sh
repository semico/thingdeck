#!/usr/bin/env bash
set -euo pipefail

OS_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$OS_DIR/.." && pwd)"
OUT_DIR="$REPO_ROOT/dist/firmware"
VOL_NAME="thingdeck-yocto"

mkdir -p "$OUT_DIR"

echo "==> Checking Docker..."
docker info >/dev/null

echo "==> Ensuring Docker build volume '$VOL_NAME'..."
docker volume inspect "$VOL_NAME" >/dev/null 2>&1 || docker volume create "$VOL_NAME" >/dev/null

echo "==> Ensuring /build ownership inside volume..."
docker run --rm -v "$VOL_NAME:/build" alpine:latest sh -c "mkdir -p /build/build /build/sources && rm -f /build/build/bitbake.lock /build/build/bitbake.sock /build/build/hashserve.sock && chown -R 1000:1000 /build"

echo "==> Starting Thing Deck OS (Yocto / kas) firmware build..."
docker run --rm \
  --platform linux/amd64 \
  --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --entrypoint /bin/bash \
  -u 1000:1000 \
  -w /build \
  -e HOME=/build \
  -e KAS_WORK_DIR=/build \
  -e KAS_BUILD_DIR=/build/build \
  -e DL_DIR=/build/downloads \
  -e SSTATE_DIR=/build/sstate-cache \
  -v "$VOL_NAME:/build" \
  -v "$REPO_ROOT:/thingdeck:ro" \
  -v "$OS_DIR/kas:/work/kas:ro" \
  -v "$OS_DIR/meta-thingdeck:/build/meta-thingdeck:ro" \
  -v "$OUT_DIR:/out" \
  ghcr.io/siemens/kas/kas:latest \
  -c '
    set -e
    kas build /work/kas/thingdeck.yml
    echo "==> Copying deploy artifacts to /out..."
    ls -lh /build/build/tmp/deploy/images/superbird/ || true
    cp -v /build/build/tmp/deploy/images/superbird/*flashthing* /out/ 2>/dev/null || \
    cp -v /build/build/tmp/deploy/images/superbird/thingdeck-image-superbird* /out/ || true
  '

echo "==> Firmware build complete! Output in: $OUT_DIR"
ls -lh "$OUT_DIR"
