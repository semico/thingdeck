SUMMARY = "Thing Deck standalone image for Spotify Car Thing"
DESCRIPTION = "Minimal read-only Linux image running Thing Deck (thingdeckd + Chromium kiosk) with zero third-party app bloat."
LICENSE = "MIT"

require recipes-core/images/superbird-bsp-image.bb

IMAGE_OVERHEAD_FACTOR = "1.0"
IMAGE_ROOTFS_EXTRA_SPACE = "4096"

IMAGE_INSTALL:append = " \
    mesa \
    weston \
    blank-cursor \
    cursor-suppress \
    superbird-fbpaint \
    chromium-ozone-wayland \
    chromium-kiosk \
    superbird-weston-init-kiosk \
    noto-color-emoji \
    noto-sans-cjk \
    thingdeck-daemon \
    bluez5 \
"

BAD_RECOMMENDATIONS += "adwaita-icon-theme-symbolic"
