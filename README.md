# Thing Deck

Turn your **Spotify Car Thing** into a customizable **Stream Deck + Bento Widget Dashboard** for macOS.

- **Zero listening ports on Mac**: All configs, icons, plugins, and the Studio web editor live on the Car Thing (`thingdeckd`). The native macOS menu bar app (`ThingDeck.app`) connects outbound over **USB** or **Bluetooth RFCOMM** automatically.
- **Free Bento Grid & Live Widgets**: Compose screens with `1×1` to `5×1` cards across `3×2` to `5×3` grids — Clock, live CPU/RAM sparkline monitor, Apple-style Now Playing (with real album artwork & progress bar), Pomodoro timer, Sticky Notes, Zero-Code Script/API Data Cards, and custom actions.
- **Extensible Widget Plugin System**: Install `.zip` widget plugins directly from Studio (`/api/plugins/install`), with official starter plugins (`countdown`, `world-clock`) included under `plugins/`.
- **Visual Studio with Real Hardware Preview**: Pixel-accurate 800×480 live Car Thing preview inside a hardware frame, drag-and-drop action library, per-button & screen-level display modes (Full / Label Only / Icon Only), bilingual Chinese/English UI, and global/per-screen overrides for all 6 physical keys + rotary dial.
- **Smart `-1` Context Screen & Auto-Fallback**: Automatically activates context presets for Browser, AI Tools, Chat, Mail, Dev, and Creative apps, or switches to your custom app rules — and falls back to your home screen when unmatched.

---

## Choose Your Installation Path

### Option 1: Standalone Pure Thing Deck OS Image (Recommended)

Built cleanly on top of the open-source [`yocto-superbird`](https://github.com/JoeyEamigh/yocto-superbird) BSP with custom boot logo, Weston splash, Chromium Kiosk, CJK/Emoji fonts, Bluetooth, and `thingdeckd` preinstalled:

```bash
cd os
./build-firmware.sh   # builds dist/firmware/thingdeck-image-superbird-flashthing.zip via Docker/OrbStack
```

Then hold top buttons **1 + 4** while plugging in your Car Thing (Maskrom mode) and flash with `flashthing-cli`:

```bash
flashthing-cli dist/firmware/thingdeck-image-superbird-flashthing.zip
```

### Option 2: Install on Existing Nocturne or BridgeThing (Non-Destructive)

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
| `deploy.sh` | Non-destructive installer for Nocturne / BridgeThing devices |
| `switch-mode.sh` | Toggle between Thing Deck and native firmware UI |

## License

MIT
