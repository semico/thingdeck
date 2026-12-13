#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$(cd "$ROOT/.." && pwd)/dist/ThingDeck.app"

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cp "$ROOT/Info.plist" "$APP_DIR/Contents/Info.plist"
if [ -f "$ROOT/AppIcon.icns" ]; then
  cp "$ROOT/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
fi
if [ -d "$ROOT/../web/dist" ]; then
  rm -rf "$APP_DIR/Contents/Resources/web"
  cp -R "$ROOT/../web/dist" "$APP_DIR/Contents/Resources/web"
fi

/usr/bin/swiftc \
  -O \
  -framework Cocoa \
  -framework WebKit \
  -framework Carbon \
  -framework ApplicationServices \
  -framework IOBluetooth \
  -framework IOKit \
  -framework EventKit \
  -framework Speech \
  "$ROOT/SystemMonitor.swift" \
  "$ROOT/MacDataFeeds.swift" \
  "$ROOT/BluetoothTransport.swift" \
  "$ROOT/StudioSchemeHandler.swift" \
  "$ROOT/VoiceRecognizer.swift" \
  "$ROOT/ActionExecutor.swift" \
  "$ROOT/main.swift" \
  -o "$APP_DIR/Contents/MacOS/ThingDeck"

SIGN_ID="${CODESIGN_IDENTITY:-}"
SIGN_ARGS=(--force --deep --identifier com.thingdeck.macos)
if [ -z "$SIGN_ID" ]; then
  SIGN_ID="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"Developer ID Application: \([^"]*\)".*/Developer ID Application: \1/p' | head -n 1 || true)"
fi
if [ -z "$SIGN_ID" ]; then
  SIGN_ID="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"Apple Development: \([^"]*\)".*/Apple Development: \1/p' | head -n 1 || true)"
fi
if [ -n "$SIGN_ID" ]; then
  if [[ "$SIGN_ID" == "Developer ID Application:"* ]]; then
    SIGN_ARGS+=(--options runtime --timestamp)
  fi
  codesign "${SIGN_ARGS[@]}" --sign "$SIGN_ID" "$APP_DIR"
  echo "Signed $APP_DIR with: $SIGN_ID"
else
  codesign "${SIGN_ARGS[@]}" --sign - "$APP_DIR" >/dev/null 2>&1 || true
  echo "Signed $APP_DIR (ad-hoc)"
fi
echo "Built $APP_DIR"
