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
  "$ROOT/VoiceRecognizer.swift" \
  "$ROOT/ActionExecutor.swift" \
  "$ROOT/main.swift" \
  -o "$APP_DIR/Contents/MacOS/ThingDeck"

codesign --force --deep --sign - --identifier com.thingdeck.macos "$APP_DIR" >/dev/null 2>&1 || true
echo "Built $APP_DIR"
