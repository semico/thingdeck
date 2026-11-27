# Thing Deck

**Turn your Spotify Car Thing into a tactile Stream Deck & live Bento Widget Dashboard for macOS — with zero listening ports on your Mac.**

[![Website](https://img.shields.io/badge/website-thingdeck.win-2563eb?style=flat-square)](https://thingdeck.win)
[![Release](https://img.shields.io/github/v/release/semico/thingdeck?style=flat-square&color=059669)](https://github.com/semico/thingdeck/releases/latest)
[![License](https://img.shields.io/github/license/semico/thingdeck?style=flat-square)](./LICENSE)
[![Flash in Browser](https://img.shields.io/badge/flash_in_browser-terbium.app-111318?style=flat-square)](https://terbium.app/?manifest=https%3A%2F%2Fthingdeck.win%2Fmanifest.json&channel=stable)

- **Zero Listening Ports on Mac**: The Go daemon (`thingdeckd`), configs, icons, plugins, and visual Studio editor all live on the Car Thing. The native Swift macOS menu bar app (`ThingDeck.app`) connects outbound automatically over **USB** or **Bluetooth RFCOMM**.
- **Free Bento Grid & Live Widgets**: Compose `3×2` to `5×3` screens with `1×1` through `5×1` cards — Clock & Weather, live CPU/RAM sparklines, Apple-style Now Playing (with real album artwork & progress bar), Pomodoro timer, Sticky Notes, Zero-Code Script/API Data Cards, and custom actions.
- **Extensible `.zip` Widget Plugin System**: Install lightweight ES module `.zip` plugins directly in Studio (`/api/plugins/install`). Official starter plugins (`countdown`, `world-clock`) are included under `plugins/`.
- **Pixel-Exact Visual Studio**: Live 1:1 800×480 Car Thing preview inside a hardware frame, drag-and-drop action library, per-button & screen-level display modes (Full / Label Only / Icon Only), bilingual English/Chinese UI, and global/per-screen overrides for all 6 physical keys + rotary dial.
- **Smart `-1` Context Screen & Auto-Fallback**: Automatically detects your frontmost macOS app (Browser, AI, Dev, Chat, Mail, Creative) and switches keymaps on the fly — falling back to your home screen when unmatched.

---

## Quick Start

### Option 1: 1-Click Browser Flash (Standalone Thing Deck OS — Recommended)

No CLI tools or manual firmware download required:

1. Unplug your Car Thing, hold top buttons **1 + 4**, and plug USB directly into your Mac (screen stays black = Maskrom mode).
2. Open **[Flash Thing Deck OS with terbium.app ↗](https://terbium.app/?manifest=https%3A%2F%2Fthingdeck.win%2Fmanifest.json&channel=stable)** in Chrome, Edge, Arc, or Brave — Thing Deck OS `v0.2.0` loads & verifies (SHA-256) automatically and flashes via WebUSB in ~60 seconds.
3. Unplug and replug USB to boot into Thing Deck OS.
4. Download [`ThingDeck-v0.2.0-macos.zip`](https://github.com/semico/thingdeck/releases/latest), drag `ThingDeck.app` to `/Applications`, and launch it.

### Option 2: Build Standalone OS from Source

Built cleanly on top of [`yocto-superbird`](https://github.com/JoeyEamigh/yocto-superbird) with custom U-Boot boot logo, Weston splash, Chromium Kiosk, CJK/Emoji fonts, BlueZ5, and `thingdeckd`:

```bash
cd os
./build-firmware.sh   # builds dist/firmware/thingdeck-image-superbird-flashthing.zip via Docker/OrbStack
flashthing-cli ../dist/firmware/thingdeck-image-superbird-flashthing.zip
```

### Option 3: Non-Destructive Install on Existing Nocturne / BridgeThing

Keep your existing Nocturne or BridgeThing firmware and switch back anytime:

```bash
# 1. Build daemon (linux/arm64), web UI, and macOS menu bar app
cd daemon && GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -ldflags="-s -w" -o ../dist/thingdeckd-arm64 .
cd ../web && bun install && bun run build
cd ../macos && ./build.sh

# 2. Deploy to your USB-connected Car Thing
cd .. && ./deploy.sh

# 3. Install & launch the macOS menu bar app
cp -R dist/ThingDeck.app /Applications/ThingDeck.app
open /Applications/ThingDeck.app
```

Switch back to native Nocturne / BridgeThing UI anytime:

```bash
./switch-mode.sh native      # restore Nocturne / BridgeThing
./switch-mode.sh thingdeck   # switch back to Thing Deck
```

---

## Project Layout

| Path | Description |
|---|---|
| `daemon/` | Zero-dependency Go `thingdeckd` daemon (HTTP/WS `:7700`, Bluetooth RFCOMM ch 4, `/api/rpc`, `/api/plugins`, config store) |
| `web/` | React + Vite frontend (`/` Car Thing panel, `/studio` visual editor, `/calibrate` live margin tuner, i18n) |
| `macos/` | Native Swift macOS menu bar app (`ThingDeck.app`, zero listening ports, USB + Bluetooth failover, Now Playing & RPC bridge) |
| `plugins/` | Official widget plugins (`countdown`, `world-clock`) and plugin development guide |
| `os/` | Clean `meta-thingdeck` Yocto layer, `kas/thingdeck.yml`, and `build-firmware.sh` for standalone flashable firmware |
| `docs/` | Official website (`thingdeck.win`) & Terbium `manifest.json` |
| `cloudflare-worker.js` | Edge Worker serving `thingdeck.win` & CORS-enabled release streaming for `terbium.app` |
| `deploy.sh` | Non-destructive installer for Nocturne / BridgeThing devices |
| `switch-mode.sh` | Toggle between Thing Deck and native firmware UI |

## License

MIT — Not affiliated with Spotify.
