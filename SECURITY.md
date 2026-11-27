# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 0.2.x   | Yes       |

## Architecture & Security Model

Thing Deck is intentionally designed with **zero listening network ports on macOS**:

- All HTTP/WebSocket endpoints, configuration files, icons, and plugins live on the Car Thing (`thingdeckd`).
- The native Swift macOS companion app (`ThingDeck.app`) only initiates outbound connections over local USB networking (`10.42.1.42`) or Bluetooth RFCOMM channel 4.
- Standalone Thing Deck OS firmware releases include SHA-256 checksums verified by `terbium.app` prior to flashing.

## Reporting a Vulnerability

If you discover a security vulnerability in Thing Deck, please **do not** open a public issue with exploit details. Instead:

1. Use [GitHub Private Vulnerability Reporting](https://github.com/semico/thingdeck/security/advisories/new) on this repository; or
2. Contact the maintainer via GitHub (`@semico`) with reproduction steps and impact details.

We will acknowledge reports within 72 hours and work on a fix and advisory promptly.
