# Thing Deck Roadmap

Thing Deck is evolving from a dedicated **Spotify Car Thing** firmware into a unified, zero-listening-port **macOS Stream Deck & Bento Dashboard ecosystem** across Car Thing hardware, tablets, and phones.

---

## Core Architectural Principle

> **Zero Listening Ports on macOS.**
> Every display device (Car Thing, iPad, iPhone, Android tablet) self-hosts its own `:7700` server, Studio editor, config store, and plugins. `ThingDeck.app` on macOS discovers devices via USB / mDNS (`_thingdeck._tcp`) / Bluetooth RFCOMM and only initiates outbound connections.

---

## Phase 1 — Car Thing Voice & Microphone Capabilities (4-Mic Array)

The Spotify Car Thing includes a built-in 4-microphone far-field array (`axg-sound-card` / `pcmC0D0c`, already active in Thing Deck OS Linux `7.0.2-superbird`).

- [ ] **1A. Push-to-Talk Voice Typing & AI Voice Commands**
  - Hold a physical key (or screen tile) on Car Thing to record locally via `arecord` with a live waveform HUD.
  - Stream audio over the existing USB/Bluetooth WebSocket to `ThingDeck.app`.
  - Transcribe locally on macOS via Apple `SFSpeechRecognizer` (offline, zero API cost) or optional Whisper / LLM API, then auto-type directly at the active cursor — or route to AI prompt / Mac automation actions.
- [ ] **1B. Native USB Audio Class 2.0 Microphone (`f_uac2`)**
  - Add `f_uac2` to Car Thing's Linux ConfigFS composite USB gadget alongside USB networking.
  - Expose Car Thing as a driverless macOS system microphone (`Thing Deck Microphone`) for Zoom, Discord, Meet, and Dictation, paired with a hardware Mic Mute button & on-screen mute status indicator.

---

## Phase 2 — Tablets & Phones as Self-Hosted Thing Deck Devices

Bring the exact same zero-port Mac architecture to idle iPads, iPhones, and Android tablets — allowing side-by-side multi-device setups (e.g., Car Thing for tactile dial/keys + iPad for a large Bento dashboard).

- [ ] **2A. Multi-Device Discovery & Responsive Bento Layouts**
  - Add Bonjour/mDNS (`_thingdeck._tcp`) discovery and concurrent multi-device outbound connections in `ThingDeck.app`.
  - Extend `DevicePanel.tsx` & Studio with responsive grid presets for tablets (`6×4`, `8×4`) and portrait phones (`3×5`).
- [ ] **2B. Android Device App (`.apk`)**
  - Embed the existing Go `thingdeckd` binary (`linux/arm64`) inside a lightweight Android WebView shell (100% backend & frontend reuse).
  - Distribute directly via GitHub Releases `.apk` with zero store friction.
- [ ] **2C. iPadOS / iOS Device App (Swift)**
  - Self-host `:7700` HTTP/WebSocket on-device using Apple `Network.framework` (`NWListener`) + Bonjour `_thingdeck._tcp` + full-screen `WKWebView`.
  - Always-on desk mode (`isIdleTimerDisabled = true`) with automatic 1-second reconnect when returning to foreground.

---

## Phase 3 — Car Thing as an iPhone / iPad Peripheral

Use Car Thing standalone with an iPad or iPhone — no Mac required.

- [ ] **3A. Bluetooth LE HID Mode (Zero-App iPad/iPhone Control)**
  - Emulate a standard BLE HID keyboard + rotary/consumer-control device via Linux BlueZ5.
  - Zero iOS app installation: pair in iOS Settings and use the tactile dial & buttons for Procreate (brush size/opacity/undo), Final Cut Pro / Logic Pro (timeline scrub), GoodNotes, media control, camera shutter, or page turning.
- [ ] **3B. Native Bluetooth AVRCP + ANCS**
  - Pull Now Playing track metadata (AVRCP) and real-time iOS notifications (BLE ANCS) directly onto the Car Thing screen without an iOS companion app.
- [ ] **3C. USB-C Direct Network (`CDC-ECM/NCM`)**
  - Enable iPadOS-native USB Ethernet gadget so plugging Car Thing into an iPad USB-C port lets you open `http://10.42.1.42:7700/studio` directly in iPad Safari.

---

## Phase 4 — Ecosystem, Community & Release Polish

- [ ] **Visual Demos**: Add real Car Thing hardware desk photos & a 15-second demo GIF/MP4 to `README.md` and `thingdeck.win`.
- [ ] **Community & SEO**: Publish to `r/CarThing`, `Show HN`, `V2EX`, `r/macapps` App Pile, and Thing Labs Discord; submit `https://thingdeck.win/sitemap.xml` to Google Search Console & Bing Webmaster Tools.
- [ ] **Plugin Gallery**: Ship additional official `.zip` widgets (GitHub CI status, Home Assistant toggle, Pomodoro sync, OBS Studio scene switcher).
- [ ] **CI/CD & Trust**: Add GitHub Actions workflows for automated `thingdeckd-arm64` & `ThingDeck.app` builds, plus signed commits.
