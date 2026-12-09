SUMMARY = "Thing Deck on-device daemon and web UI"
LICENSE = "MIT"
LIC_FILES_CHKSUM = "file://${COMMON_LICENSE_DIR}/MIT;md5=0835ade698e0bcf8506ecda2f7b4f302"

inherit systemd

SRC_URI = "file://thingdeckd.service"

# Expects prebuilt artifacts mounted at /thingdeck/dist/thingdeckd-arm64 and /thingdeck/web/dist
THINGDECK_ROOT ?= "/thingdeck"

SYSTEMD_SERVICE:${PN} = "thingdeckd.service"
SYSTEMD_AUTO_ENABLE:${PN} = "enable"

do_compile[noexec] = "1"

do_install() {
    install -d ${D}${bindir}
    install -m 0755 ${THINGDECK_ROOT}/dist/thingdeckd-arm64 ${D}${bindir}/thingdeckd

    install -d ${D}${datadir}/thingdeck/web
    cp -r ${THINGDECK_ROOT}/web/dist/. ${D}${datadir}/thingdeck/web/

    install -d ${D}/var/lib/thingdeck/plugins
    if [ -d ${THINGDECK_ROOT}/plugins ]; then
        cp -r ${THINGDECK_ROOT}/plugins/countdown ${D}/var/lib/thingdeck/plugins/ 2>/dev/null || true
        cp -r ${THINGDECK_ROOT}/plugins/world-clock ${D}/var/lib/thingdeck/plugins/ 2>/dev/null || true
    fi

    install -d ${D}${systemd_system_unitdir}
    install -m 0644 ${UNPACKDIR}/thingdeckd.service ${D}${systemd_system_unitdir}/thingdeckd.service
}

INSANE_SKIP:${PN} = "already-stripped"
FILES:${PN} = "${bindir}/thingdeckd ${datadir}/thingdeck /var/lib/thingdeck/plugins ${systemd_system_unitdir}/thingdeckd.service"
