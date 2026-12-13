#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
BUMP="${1:-patch}"
CUR_VER="$(tr -d ' \n\r' < "$ROOT/VERSION")"

IFS='.' read -r MAJ MIN PAT <<< "$CUR_VER"
case "$BUMP" in
  major) NEXT_VER="$((MAJ + 1)).0.0" ;;
  minor) NEXT_VER="${MAJ}.$((MIN + 1)).0" ;;
  patch) NEXT_VER="${MAJ}.${MIN}.$((PAT + 1))" ;;
  *)     NEXT_VER="${BUMP#v}" ;;
esac

TAG="v${NEXT_VER}"
BUILD_NUM="$((MAJ * 10000 + MIN * 100 + PAT + 1))"
echo "==> Bumping Thing Deck: v${CUR_VER} -> ${TAG} (build ${BUILD_NUM})"

# 1. Update VERSION and all version references
echo "$NEXT_VER" > "$ROOT/VERSION"
python3 - "$ROOT" "$CUR_VER" "$NEXT_VER" "$BUILD_NUM" <<'PY'
import pathlib, re, sys
root = pathlib.Path(sys.argv[1])
old_v, new_v, build_num = sys.argv[2], sys.argv[3], sys.argv[4]

def sub(rel, pattern, repl):
    p = root / rel
    txt = p.read_text()
    new_txt, n = re.subn(pattern, repl, txt)
    if n == 0:
        raise SystemExit(f"Pattern not found in {rel}: {pattern}")
    p.write_text(new_txt)

sub("daemon/main.go", r'const AppVersion = "[^"]+"', f'const AppVersion = "{new_v}"')
sub("macos/Info.plist",
    r'(<key>CFBundleVersion</key>\s*<string>)[^<]+(</string>)',
    rf'\g<1>{build_num}\g<2>')
sub("macos/Info.plist",
    r'(<key>CFBundleShortVersionString</key>\s*<string>)[^<]+(</string>)',
    rf'\g<1>{new_v}\g<2>')
sub("web/src/components/Studio.tsx", r'useState\("0\.\d+\.\d+"\)', f'useState("{new_v}")')

# Update website version badge & Mac app download link (keep firmware link intact unless rebuilt)
docs_html = root / "docs/index.html"
t = docs_html.read_text()
t = re.sub(r'"softwareVersion":\s*"[^"]+"', f'"softwareVersion": "{new_v}"', t)
t = t.replace(f"ThingDeck-v{old_v}-macos.zip", f"ThingDeck-v{new_v}-macos.zip")
t = t.replace(f"releases/download/v{old_v}/ThingDeck-v{new_v}-macos.zip", f"releases/download/v{new_v}/ThingDeck-v{new_v}-macos.zip")
t = re.sub(rf'(ver-pill">|Download Mac App \()v{re.escape(old_v)}', rf'\g<1>v{new_v}', t)
t = re.sub(rf'(<strong>Thing Deck</strong> )v{re.escape(old_v)}', rf'\g<1>v{new_v}', t)
docs_html.write_text(t)
PY

# Rename Yocto daemon recipe if present
OLD_BB="$ROOT/os/meta-thingdeck/recipes-core/thingdeck/thingdeck-daemon_${CUR_VER}.bb"
NEW_BB="$ROOT/os/meta-thingdeck/recipes-core/thingdeck/thingdeck-daemon_${NEXT_VER}.bb"
if [ -f "$OLD_BB" ] && [ "$OLD_BB" != "$NEW_BB" ]; then
  mv "$OLD_BB" "$NEW_BB"
fi

# 2. Build Go ARM64 daemon, Web UI + OTA tarball, and macOS app
echo "==> Building Go daemon (linux/arm64)..."
(cd "$ROOT/daemon" && GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -buildvcs=false -ldflags="-s -w" -o ../dist/thingdeckd-arm64 .)

echo "==> Building React Web UI..."
(cd "$ROOT/web" && bun run build && COPYFILE_DISABLE=1 tar -C dist -czf ../dist/thingdeck-web.tar.gz .)

echo "==> Building macOS ThingDeck.app..."
(cd "$ROOT/macos" && ./build.sh)
rm -f "$ROOT/dist/ThingDeck-${TAG}-macos.zip"
ditto -c -k --sequesterRsrc --keepParent "$ROOT/dist/ThingDeck.app" "$ROOT/dist/ThingDeck-${TAG}-macos.zip"

# Optional Apple Notarization + Stapling (uses local Keychain profile, zero secrets in repo)
NOTARY_PROFILE="${NOTARY_PROFILE:-thingdeck-notary}"
if codesign -dvv "$ROOT/dist/ThingDeck.app" 2>&1 | grep -q "Developer ID Application"; then
  if xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null 2>&1; then
    echo "==> Submitting ThingDeck.app for Apple Notarization (profile: ${NOTARY_PROFILE})..."
    xcrun notarytool submit "$ROOT/dist/ThingDeck-${TAG}-macos.zip" --keychain-profile "$NOTARY_PROFILE" --wait
    echo "==> Stapling notarization ticket..."
    xcrun stapler staple "$ROOT/dist/ThingDeck.app"
    rm -f "$ROOT/dist/ThingDeck-${TAG}-macos.zip"
    ditto -c -k --sequesterRsrc --keepParent "$ROOT/dist/ThingDeck.app" "$ROOT/dist/ThingDeck-${TAG}-macos.zip"
  else
    echo "==> Skipping notarization (no keychain profile '${NOTARY_PROFILE}' found)."
  fi
fi

# Refresh local /Applications/ThingDeck.app
(killall ThingDeck 2>/dev/null || true)
rm -rf /Applications/ThingDeck.app
cp -R "$ROOT/dist/ThingDeck.app" /Applications/ThingDeck.app
sleep 1
open /Applications/ThingDeck.app

# 3. Commit, push, and create immutable GitHub Release
echo "==> Committing and pushing ${TAG}..."
git -C "$ROOT" add VERSION daemon/main.go macos/Info.plist web/src/components/Studio.tsx docs/index.html os/meta-thingdeck/recipes-core/thingdeck/ release.sh
git -C "$ROOT" commit -m "chore(release): ${TAG}"
git -C "$ROOT" push origin main

echo "==> Publishing GitHub Release ${TAG}..."
git -C "$ROOT" fetch --tags >/dev/null 2>&1 || true
NOTES_FILE="$(mktemp)"
{
  echo "## Thing Deck ${TAG}"
  echo ""
  echo "### Changes since v${CUR_VER}"
  git -C "$ROOT" log "v${CUR_VER}..HEAD" --pretty=format:"- %s (%h)" --no-merges | grep -v "chore(release)" || true
  echo ""
  echo "### How to Update"
  echo "- **On Car Thing (v0.3.0+)**: Open Studio → **About → Check for Updates → ⚡ 1-Click OTA Update** (takes ~5s over USB or ~30s over Bluetooth)."
  echo "- **On macOS**: Download \`ThingDeck-${TAG}-macos.zip\` and replace \`/Applications/ThingDeck.app\`."
  echo ""
  echo "### SHA-256 Checksums"
  echo '```text'
  (cd "$ROOT/dist" && shasum -a 256 "ThingDeck-${TAG}-macos.zip" thingdeckd-arm64 thingdeck-web.tar.gz)
  echo '```'
} > "$NOTES_FILE"

gh release create "$TAG" --repo semico/thingdeck --title "Thing Deck ${TAG}" --notes-file "$NOTES_FILE" \
  "$ROOT/dist/ThingDeck-${TAG}-macos.zip" \
  "$ROOT/dist/thingdeckd-arm64" \
  "$ROOT/dist/thingdeck-web.tar.gz"
rm -f "$NOTES_FILE"

# 4. Redeploy website to Cloudflare if wrangler is cached
WRANGLER="$(find "$HOME/.npm/_npx" -name wrangler -type l 2>/dev/null | head -n 1 || true)"
if [ -n "$WRANGLER" ]; then
  echo "==> Deploying updated thingdeck.win..."
  (cd "$ROOT" && "$WRANGLER" deploy)
fi

echo "==> Released ${TAG} successfully!"
