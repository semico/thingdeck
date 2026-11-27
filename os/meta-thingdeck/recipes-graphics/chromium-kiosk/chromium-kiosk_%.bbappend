FILESEXTRAPATHS:prepend := "${THISDIR}/files:"

SRC_URI += "file://thingdeck-readiness.conf"

do_install:append() {
    install -d ${D}${systemd_system_unitdir}/chromium-kiosk.service.d
    install -m 0644 ${UNPACKDIR}/thingdeck-readiness.conf \
        ${D}${systemd_system_unitdir}/chromium-kiosk.service.d/thingdeck-readiness.conf
}

FILES:${PN} += "${systemd_system_unitdir}/chromium-kiosk.service.d"
RDEPENDS:${PN}:append = " thingdeck-daemon"
