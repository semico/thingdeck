import Cocoa
import WebKit
import ApplicationServices

struct IncomingConfigSettings: Decodable {
    let weatherCity: String?
}

struct IncomingConfigWrap: Decodable {
    let settings: IncomingConfigSettings?
}

struct IncomingAgentMsg: Decodable {
    let type: String
    let action: ActionPayload?
    let label: String?
    let source: String?
    let config: IncomingConfigWrap?
    let reqId: String?
    let kind: String?
    let command: String?
    let url: String?
    let method: String?
    let headers: [String: String]?
    let body: String?
    let audioB64: String?
    let locale: String?
    let pressEnter: Bool?
    let status: Int?
    let contentType: String?
    let bodyB64: String?
    let cacheId: String?
    let chunkIndex: Int?
    let compress: Bool?
}

final class CarDockAppDelegate: NSObject, NSApplicationDelegate, URLSessionWebSocketDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var statusItem: NSStatusItem!
    private var statusMenuItem: NSMenuItem!
    private var statsMenuItem: NSMenuItem!
    private var appMenuItem: NSMenuItem!
    private var autostartMenuItem: NSMenuItem!
    private var updateMenuItem: NSMenuItem!
    private var studioWindow: NSWindow?
    private var studioWebView: WKWebView?
    private var studioSchemeHandler: StudioSchemeHandler?
    private var httpProxySeq: UInt64 = 0
    private var httpProxyCallbacks: [String: (Int, String, Data) -> Void] = [:]
    private var otaCache: [String: Data] = [:]
    private var otaChunkSize: Int { usbConnected ? 262144 : 16384 } // 256 KB over USB, 16 KB over BT
    private var otaChunkSizes: [String: Int] = [:]
    private var otaActiveUntil: Date = .distantPast
    private var stagedUpdateTag: String?
    private var stagedUpdateAppPath: String?

    private let endpoints = ["10.42.1.42:7700", "thingdeck.local:7700", "10.42.1.42:7700", "bridgething.local:7700", "nocturne.local:7700"]
    private var endpointIdx = 0
    private var connectedHost: String?
    private var wsTask: URLSessionWebSocketTask?
    private var session: URLSession!
    private var usbConnected = false

    private let bt = BluetoothTransport(channelID: 4)
    private let monitor = SystemMonitor()
    private let feeds = MacDataFeeds()
    private var weatherCity = ""

    private var reconnectTimer: Timer?
    private var pingTimer: Timer?
    private var statsTimer: Timer?
    private var mediaTimer: Timer?
    private var weatherTimer: Timer?
    private var calendarTimer: Timer?
    private var usbFailCount = 0

    private let launchAgentPath = (NSHomeDirectory() as NSString).appendingPathComponent("Library/LaunchAgents/com.thingdeck.macos.plist")

    private var activeTransport: String {
        if usbConnected { return "usb" }
        if bt.isConnected { return "bluetooth" }
        return "offline"
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 3.5
        cfg.timeoutIntervalForResource = 30.0
        session = URLSession(configuration: cfg, delegate: self, delegateQueue: OperationQueue.main)
        setupMenuBar()
        setupBluetooth()
        observeFrontmostApp()
        connectUSB()
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
            self?.checkForUpdatesSilent()
        }

        pingTimer = Timer.scheduledTimer(withTimeInterval: 15.0, repeats: true) { [weak self] _ in
            guard let self else { return }
            let otaBusy = Date() < self.otaActiveUntil
            if !otaBusy && self.bt.isConnected && !self.usbConnected && Date().timeIntervalSince(self.bt.lastActivityAt) > 35.0 {
                // Silent zombie Bluetooth link (no pong/data for >35s) -> reset & auto-reconnect
                self.bt.disconnect()
                self.scheduleReconnect()
                return
            }
            guard self.activeTransport != "offline", !otaBusy else { return }
            self.sendJSON(["type": "ping"])
        }

        statsTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            guard let self else { return }
            let s = self.monitor.sample()
            let batText = s.batteryPct >= 0 ? " · 电量 \(s.batteryPct)%" : ""
            self.statsMenuItem.title = String(format: "CPU %.0f%% · 内存 %.1fG%@", s.cpu, s.memUsedGb, batText)
            if self.activeTransport != "offline" && Date() >= self.otaActiveUntil {
                self.sendJSON([
                    "type": "system_stats",
                    "stats": [
                        "cpu": round(s.cpu * 10) / 10,
                        "memPct": round(s.memPct * 10) / 10,
                        "memUsedGb": round(s.memUsedGb * 10) / 10,
                        "memTotalGb": round(s.memTotalGb * 10) / 10,
                        "netUpKbps": round(s.netUpKbps * 10) / 10,
                        "netDownKbps": round(s.netDownKbps * 10) / 10,
                        "batteryPct": s.batteryPct,
                        "batteryCharging": s.batteryCharging,
                    ],
                ])
            }
        }

        mediaTimer = Timer.scheduledTimer(withTimeInterval: 3.0, repeats: true) { [weak self] _ in
            guard let self, self.activeTransport != "offline", Date() >= self.otaActiveUntil else { return }
            self.feeds.fetchNowPlaying { info in
                if let info {
                    self.sendJSON(["type": "now_playing", "nowPlaying": info])
                } else {
                    self.sendJSON(["type": "now_playing"])
                }
            }
        }

        weatherTimer = Timer.scheduledTimer(withTimeInterval: 900.0, repeats: true) { [weak self] _ in
            self?.refreshWeather()
        }

        calendarTimer = Timer.scheduledTimer(withTimeInterval: 60.0, repeats: true) { [weak self] _ in
            guard let self, self.activeTransport != "offline" else { return }
            self.sendJSON([
                "type": "sync_time",
                "unixSec": Int(Date().timeIntervalSince1970),
                "timezone": TimeZone.current.identifier,
            ])
            self.refreshCalendar()
        }
    }

    private func refreshWeather() {
        guard activeTransport != "offline" else { return }
        feeds.fetchWeather(city: weatherCity) { [weak self] info in
            if let info {
                self?.sendJSON(["type": "weather", "weather": info])
            }
        }
    }

    private func refreshCalendar() {
        guard activeTransport != "offline" else { return }
        feeds.fetchNextCalendarEvent { [weak self] ev in
            if let ev {
                self?.sendJSON(["type": "next_event", "nextEvent": ev])
            } else {
                self?.sendJSON(["type": "next_event"])
            }
        }
    }

    private func setupBluetooth() {
        bt.onConnected = { [weak self] _ in
            guard let self else { return }
            self.updateStatusIcon()
            self.pushInitialData()
        }
        bt.onDisconnected = { [weak self] in
            guard let self else { return }
            self.otaActiveUntil = .distantPast
            self.otaCache.removeAll()
            self.otaChunkSizes.removeAll()
            if !self.usbConnected && !self.httpProxyCallbacks.isEmpty {
                let pending = self.httpProxyCallbacks
                self.httpProxyCallbacks.removeAll()
                let errData = Data("{\"ok\":false,\"error\":\"蓝牙连接已断开，请重试或插上 USB 线更新\"}".utf8)
                for (_, cb) in pending {
                    cb(503, "application/json", errData)
                }
            }
            self.updateStatusIcon()
            if !self.usbConnected {
                self.scheduleReconnect()
            }
        }
        bt.onMessage = { [weak self] line in
            self?.handleIncoming(line)
        }
    }

    private func pushInitialData() {
        self.sendJSON([
            "type": "sync_time",
            "unixSec": Int(Date().timeIntervalSince1970),
            "timezone": TimeZone.current.identifier,
        ])
        if let appName = NSWorkspace.shared.frontmostApplication?.localizedName {
            self.appMenuItem.title = "前台应用: \(appName)"
            self.sendJSON(["type": "frontmost_app", "frontmostApp": appName])
        }
        self.refreshWeather()
        self.refreshCalendar()
    }

    private func setupMenuBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        updateStatusIcon()

        let menu = NSMenu()

        statusMenuItem = NSMenuItem(title: "正在搜索 Thing Deck...", action: nil, keyEquivalent: "")
        statusMenuItem.isEnabled = false
        menu.addItem(statusMenuItem)

        statsMenuItem = NSMenuItem(title: "CPU --% · 内存 -- GB", action: nil, keyEquivalent: "")
        statsMenuItem.isEnabled = false
        menu.addItem(statsMenuItem)

        appMenuItem = NSMenuItem(title: "前台应用: -", action: nil, keyEquivalent: "")
        appMenuItem.isEnabled = false
        menu.addItem(appMenuItem)

        menu.addItem(.separator())

        let studioItem = NSMenuItem(title: "打开 Thing Deck 配置台...", action: #selector(openStudioWindow), keyEquivalent: ",")
        studioItem.target = self
        menu.addItem(studioItem)

        let browserItem = NSMenuItem(title: "在浏览器中打开配置台", action: #selector(openStudioInBrowser), keyEquivalent: "")
        browserItem.target = self
        menu.addItem(browserItem)

        menu.addItem(.separator())

        autostartMenuItem = NSMenuItem(title: "开机自动启动 Thing Deck", action: #selector(toggleAutostart), keyEquivalent: "")
        autostartMenuItem.target = self
        autostartMenuItem.state = FileManager.default.fileExists(atPath: launchAgentPath) ? .on : .off
        menu.addItem(autostartMenuItem)

        let btItem = NSMenuItem(title: "通过蓝牙无线连接 Thing Deck", action: #selector(connectBluetoothNow), keyEquivalent: "b")
        btItem.target = self
        menu.addItem(btItem)

        let axItem = NSMenuItem(title: "检查辅助功能权限（快捷键/粘贴必需）", action: #selector(checkAccessibility), keyEquivalent: "")
        axItem.target = self
        menu.addItem(axItem)

        let reconnectItem = NSMenuItem(title: "立即重新连接", action: #selector(manualReconnect), keyEquivalent: "r")
        reconnectItem.target = self
        menu.addItem(reconnectItem)

        menu.addItem(.separator())

        let aboutItem = NSMenuItem(title: "关于 Thing Deck...", action: #selector(showAboutDialog), keyEquivalent: "")
        aboutItem.target = self
        menu.addItem(aboutItem)

        updateMenuItem = NSMenuItem(title: "检查更新...", action: #selector(checkForUpdates), keyEquivalent: "")
        updateMenuItem.target = self
        menu.addItem(updateMenuItem)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(title: "退出 Thing Deck", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    @objc private func toggleAutostart() {
        let fm = FileManager.default
        if fm.fileExists(atPath: launchAgentPath) {
            try? fm.removeItem(atPath: launchAgentPath)
            autostartMenuItem.state = .off
        } else {
            let dir = (launchAgentPath as NSString).deletingLastPathComponent
            try? fm.createDirectory(atPath: dir, withIntermediateDirectories: true)
            let appExec = Bundle.main.executablePath ?? "/Applications/ThingDeck.app/Contents/MacOS/ThingDeck"
            let plist = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
            <plist version="1.0">
            <dict>
                <key>Label</key>
                <string>com.thingdeck.macos</string>
                <key>ProgramArguments</key>
                <array>
                    <string>\(appExec)</string>
                </array>
                <key>RunAtLoad</key>
                <true/>
                <key>KeepAlive</key>
                <false/>
            </dict>
            </plist>
            """
            try? plist.write(toFile: launchAgentPath, atomically: true, encoding: .utf8)
            autostartMenuItem.state = .on
        }
    }

    private func updateStatusIcon() {
        guard let btn = statusItem.button else { return }
        let mode = activeTransport
        let symbol = mode == "offline" ? "dial.medium" : "dial.medium.fill"
        if let img = NSImage(systemSymbolName: symbol, accessibilityDescription: "Thing Deck") {
            img.isTemplate = true
            btn.image = img
            btn.title = mode == "bluetooth" ? " BT" : (mode == "offline" ? " ○" : "")
        } else {
            btn.title = mode == "offline" ? "🎛️○" : "🎛️"
        }
        switch mode {
        case "usb":
            statusMenuItem?.title = "● 已连接 Thing Deck (USB · \(connectedHost ?? ""))"
        case "bluetooth":
            statusMenuItem?.title = "● 已连接 Thing Deck (蓝牙无线 · \(bt.deviceName))"
        default:
            statusMenuItem?.title = "○ 等待连接 Thing Deck (USB / 蓝牙)..."
        }
    }

    private func observeFrontmostApp() {
        NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didWakeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            if self.bt.isConnected {
                self.bt.disconnect()
            }
            self.usbFailCount = 0
            self.connectUSB()
        }

        NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            guard let self,
                  let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
                  let name = app.localizedName else { return }
            self.appMenuItem.title = "前台应用: \(name)"
            if self.activeTransport != "offline" {
                self.sendJSON(["type": "frontmost_app", "frontmostApp": name])
            }
        }
    }

    private func connectUSB() {
        reconnectTimer?.invalidate()
        wsTask?.cancel(with: .goingAway, reason: nil)
        usbConnected = false
        updateStatusIcon()

        let host = endpoints[endpointIdx % endpoints.count]
        endpointIdx += 1
        guard let url = URL(string: "ws://\(host)/ws/agent") else { return }

        connectedHost = host
        let task = session.webSocketTask(with: url)
        wsTask = task
        task.resume()
        receiveLoop(for: task)

        // Watchdog: don't let dead .local DNS stall USB reconnection
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) { [weak self] in
            guard let self, self.wsTask === task, !self.usbConnected else { return }
            task.cancel(with: .goingAway, reason: nil)
            self.scheduleReconnect()
        }
    }

    private func scheduleReconnect() {
        reconnectTimer?.invalidate()
        reconnectTimer = Timer.scheduledTimer(withTimeInterval: 3.0, repeats: false) { [weak self] _ in
            guard let self else { return }
            self.usbFailCount += 1
            if !self.usbConnected && !self.bt.isConnected && self.usbFailCount >= 2 {
                _ = self.bt.connectToPairedCarThing()
            }
            self.connectUSB()
        }
    }

    private func receiveLoop(for task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let message):
                if case .string(let text) = message {
                    self.handleIncoming(text)
                }
                self.receiveLoop(for: task)
            case .failure:
                DispatchQueue.main.async {
                    if self.wsTask === task {
                        self.usbConnected = false
                        self.updateStatusIcon()
                        self.scheduleReconnect()
                    }
                }
            }
        }
    }

    private func handleIncoming(_ text: String) {
        guard let data = text.data(using: .utf8),
              let msg = try? JSONDecoder().decode(IncomingAgentMsg.self, from: data) else { return }

        if (msg.type == "hello" || msg.type == "config_updated"), let newCity = msg.config?.settings?.weatherCity {
            if newCity != weatherCity {
                weatherCity = newCity
                refreshWeather()
            }
        }

        if msg.type == "execute", let action = msg.action {
            let label = msg.label ?? ""
            ActionExecutor.shared.execute(action, sourceKey: msg.source ?? label) { [weak self] res in
                var payload: [String: Any] = [
                    "type": "result",
                    "ok": res.ok,
                    "label": label,
                    "message": res.message,
                ]
                if let vol = res.volume { payload["volume"] = vol }
                if let muted = res.muted { payload["muted"] = muted }
                DispatchQueue.main.async {
                    self?.sendJSON(payload)
                }
            }
            return
        }

        if msg.type == "http_proxy_response", let reqId = msg.reqId {
            if let cb = httpProxyCallbacks.removeValue(forKey: reqId) {
                let st = msg.status ?? 200
                let ct = msg.contentType ?? "application/json"
                let body = msg.bodyB64.flatMap { Data(base64Encoded: $0) } ?? Data()
                cb(st, ct, body)
            }
            return
        }

        if msg.type == "rpc_request", let reqId = msg.reqId {
            handleRPCRequest(reqId: reqId, msg: msg)
        }
    }

    private func handleRPCRequest(reqId: String, msg: IncomingAgentMsg) {
        let kind = msg.kind ?? "shell"
        if kind == "voice_transcribe" {
            guard let b64 = msg.audioB64, let wavData = Data(base64Encoded: b64) else {
                sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": "音频数据无效"])
                return
            }
            let locale = msg.locale ?? "zh-CN"
            let pressEnter = msg.pressEnter ?? false
            VoiceRecognizer.shared.transcribe(wavData: wavData, localeIdentifier: locale) { [weak self] result in
                switch result {
                case .success(let text):
                    DispatchQueue.global(qos: .userInitiated).async {
                        let executor = ActionExecutor()
                        _ = executor.runPasteText(text, pressEnter: pressEnter)
                        DispatchQueue.main.async {
                            self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": true, "output": text])
                        }
                    }
                case .failure(let err):
                    DispatchQueue.main.async {
                        self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": err.localizedDescription])
                    }
                }
            }
            return
        }
        if kind == "ota_prepare" {
            otaActiveUntil = Date().addingTimeInterval(90.0)
            guard let urlStr = msg.url?.trimmingCharacters(in: .whitespacesAndNewlines),
                  let url = URL(string: urlStr) else {
                sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": "无效的下载 URL"])
                return
            }
            let wantGzip = msg.compress ?? false
            var req = URLRequest(url: url, timeoutInterval: 75.0)
            req.httpMethod = "GET"
            req.setValue("ThingDeck-OTA/0.3.0", forHTTPHeaderField: "User-Agent")
            URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
                guard let self else { return }
                let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
                if let err = err {
                    DispatchQueue.main.async {
                        self.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "status": status, "error": err.localizedDescription])
                    }
                    return
                }
                guard (200..<300).contains(status), let rawData = data, !rawData.isEmpty else {
                    DispatchQueue.main.async {
                        self.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "status": status, "error": "GitHub 下载失败 (HTTP \(status))"])
                    }
                    return
                }
                var payload = rawData
                if wantGzip, let gz = self.gzipCompress(rawData) {
                    payload = gz
                }
                let cid = UUID().uuidString
                let chunkSize = self.otaChunkSize
                let chunks = (payload.count + chunkSize - 1) / chunkSize
                let meta: [String: Any] = [
                    "cacheId": cid,
                    "totalBytes": payload.count,
                    "rawBytes": rawData.count,
                    "chunks": chunks,
                ]
                let metaStr = (try? JSONSerialization.data(withJSONObject: meta)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
                DispatchQueue.main.async {
                    self.otaCache[cid] = payload
                    self.otaChunkSizes[cid] = chunkSize
                    self.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": true, "status": 200, "output": metaStr])
                }
            }.resume()
            return
        }
        if kind == "ota_chunk" {
            otaActiveUntil = Date().addingTimeInterval(45.0)
            guard let cid = msg.cacheId, let idx = msg.chunkIndex, let payload = otaCache[cid] else {
                sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": "OTA 缓存已失效"])
                return
            }
            let chunkSize = otaChunkSizes[cid] ?? otaChunkSize
            let start = idx * chunkSize
            guard start < payload.count else {
                otaCache.removeValue(forKey: cid)
                otaChunkSizes.removeValue(forKey: cid)
                sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": "分片索引越界"])
                return
            }
            let end = min(start + chunkSize, payload.count)
            let chunk = payload.subdata(in: start..<end)
            if end >= payload.count {
                otaCache.removeValue(forKey: cid)
                otaChunkSizes.removeValue(forKey: cid)
                otaActiveUntil = Date().addingTimeInterval(8.0)
            }
            sendJSON(["type": "rpc_response", "reqId": reqId, "ok": true, "status": 200, "output": chunk.base64EncodedString()])
            return
        }
        if kind == "http_b64" {
            guard let urlStr = msg.url?.trimmingCharacters(in: .whitespacesAndNewlines),
                  let url = URL(string: urlStr) else {
                sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": "无效的下载 URL"])
                return
            }
            var req = URLRequest(url: url, timeoutInterval: 60.0)
            req.httpMethod = "GET"
            req.setValue("ThingDeck-OTA/0.3.0", forHTTPHeaderField: "User-Agent")
            URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
                let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
                if let err = err {
                    DispatchQueue.main.async {
                        self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "status": status, "error": err.localizedDescription])
                    }
                    return
                }
                guard (200..<300).contains(status), let data, data.count <= 16 * 1024 * 1024 else {
                    DispatchQueue.main.async {
                        self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "status": status, "error": "下载失败 (HTTP \(status))"])
                    }
                    return
                }
                let b64 = data.base64EncodedString()
                DispatchQueue.main.async {
                    self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": true, "status": status, "output": b64])
                }
            }.resume()
            return
        }
        if kind == "http" {
            guard let urlStr = msg.url?.trimmingCharacters(in: .whitespacesAndNewlines),
                  let url = URL(string: urlStr) else {
                sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": "无效的 URL"])
                return
            }
            var req = URLRequest(url: url, timeoutInterval: 10.0)
            req.httpMethod = (msg.method ?? "GET").uppercased()
            req.setValue("ThingDeck/1.0", forHTTPHeaderField: "User-Agent")
            if let hdrs = msg.headers {
                for (k, v) in hdrs { req.setValue(v, forHTTPHeaderField: k) }
            }
            if let body = msg.body, !body.isEmpty, req.httpMethod != "GET" {
                req.httpBody = body.data(using: .utf8)
            }
            URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
                let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
                if let err = err {
                    DispatchQueue.main.async {
                        self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "status": status, "error": err.localizedDescription])
                    }
                    return
                }
                let raw = data.flatMap { String(data: $0.prefix(65536), encoding: .utf8) } ?? ""
                let ok = (200..<300).contains(status)
                DispatchQueue.main.async {
                    self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": ok, "status": status, "output": raw, "error": ok ? "" : "HTTP \(status)"])
                }
            }.resume()
            return
        }

        // Default: kind == "shell"
        let cmd = (msg.command ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cmd.isEmpty else {
            sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": "命令为空"])
            return
        }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
            proc.arguments = ["-lc", cmd]
            let outPipe = Pipe()
            let errPipe = Pipe()
            proc.standardOutput = outPipe
            proc.standardError = errPipe
            do {
                try proc.run()
                let timer = DispatchSource.makeTimerSource(queue: .global())
                timer.schedule(deadline: .now() + 9.5)
                timer.setEventHandler {
                    if proc.isRunning { proc.terminate() }
                }
                timer.resume()
                proc.waitUntilExit()
                timer.cancel()

                let outData = outPipe.fileHandleForReading.readDataToEndOfFile()
                let errData = errPipe.fileHandleForReading.readDataToEndOfFile()
                let outStr = (String(data: outData.prefix(65536), encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                let errStr = (String(data: errData.prefix(8192), encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                let ok = proc.terminationStatus == 0
                DispatchQueue.main.async {
                    self?.sendJSON([
                        "type": "rpc_response",
                        "reqId": reqId,
                        "ok": ok,
                        "output": outStr,
                        "error": ok ? "" : (errStr.isEmpty ? "exit \(proc.terminationStatus)" : errStr),
                    ])
                }
            } catch {
                DispatchQueue.main.async {
                    self?.sendJSON(["type": "rpc_response", "reqId": reqId, "ok": false, "error": error.localizedDescription])
                }
            }
        }
    }

    private func gzipCompress(_ data: Data) -> Data? {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/gzip")
        proc.arguments = ["-6", "-c"]
        let inPipe = Pipe()
        let outPipe = Pipe()
        proc.standardInput = inPipe
        proc.standardOutput = outPipe
        do {
            try proc.run()
        } catch {
            return nil
        }
        DispatchQueue.global(qos: .userInitiated).async {
            inPipe.fileHandleForWriting.write(data)
            try? inPipe.fileHandleForWriting.close()
        }
        let outData = outPipe.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()
        return proc.terminationStatus == 0 && !outData.isEmpty ? outData : nil
    }

    private func sendJSON(_ dict: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: dict),
              let str = String(data: data, encoding: .utf8) else { return }
        if usbConnected {
            wsTask?.send(.string(str)) { _ in }
        } else if bt.isConnected {
            bt.sendLine(str)
        }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        DispatchQueue.main.async {
            self.usbConnected = true
            self.usbFailCount = 0
            if self.bt.isConnected {
                self.bt.disconnect()
            }
            self.updateStatusIcon()
            self.pushInitialData()
        }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        DispatchQueue.main.async {
            self.usbConnected = false
            self.updateStatusIcon()
            self.scheduleReconnect()
        }
    }

    @objc private func connectBluetoothNow() {
        let ok = bt.connectToPairedCarThing()
        if !ok {
            let alert = NSAlert()
            alert.messageText = "蓝牙连接失败"
            alert.informativeText = bt.lastError.isEmpty ? "请先在 macOS 系统蓝牙设置中配对 Thing Deck，然后再试。" : bt.lastError
            NSApp.activate(ignoringOtherApps: true)
            alert.runModal()
        }
    }

    private func sendBTHTTPProxy(
        method: String,
        path: String,
        contentType: String,
        body: Data?,
        completion: @escaping (Int, String, Data) -> Void
    ) {
        DispatchQueue.main.async {
            guard self.activeTransport != "offline" else {
                let errData = Data("{\"ok\":false,\"error\":\"设备未连接\"}".utf8)
                completion(503, "application/json", errData)
                return
            }
            self.httpProxySeq += 1
            let reqId = "hp-\(self.httpProxySeq)"
            self.httpProxyCallbacks[reqId] = completion

            var payload: [String: Any] = [
                "type": "http_proxy",
                "reqId": reqId,
                "method": method,
                "path": path,
            ]
            if !contentType.isEmpty { payload["contentType"] = contentType }
            if let body, !body.isEmpty { payload["bodyB64"] = body.base64EncodedString() }
            self.sendJSON(payload)

            let timeoutSec: Double = path.hasPrefix("/api/ota/") ? 420.0 : 15.0
            DispatchQueue.main.asyncAfter(deadline: .now() + timeoutSec) { [weak self] in
                if let cb = self?.httpProxyCallbacks.removeValue(forKey: reqId) {
                    let errData = Data("{\"ok\":false,\"error\":\"蓝牙请求超时\"}".utf8)
                    cb(504, "application/json", errData)
                }
            }
        }
    }

    @objc private func openStudioWindow() {
        let useBluetoothScheme = !usbConnected
        if useBluetoothScheme && !bt.isConnected {
            _ = bt.connectToPairedCarThing()
        }
        let host = connectedHost ?? endpoints[0]
        let urlStr = useBluetoothScheme ? "thingdeck://local/studio" : "http://\(host)/studio"
        guard let url = URL(string: urlStr) else { return }

        if studioWindow == nil {
            let win = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 1240, height: 800),
                styleMask: [.titled, .closable, .miniaturizable, .resizable],
                backing: .buffered,
                defer: false
            )
            win.title = "Thing Deck Studio"
            win.center()
            win.setFrameAutosaveName("ThingDeckStudioWindow")
            win.isReleasedWhenClosed = false
            win.appearance = NSAppearance(named: .darkAqua)

            let webCfg = WKWebViewConfiguration()
            webCfg.userContentController.add(self, name: "saveFile")
            webCfg.userContentController.add(self, name: "btFetch")
            let btFetchBridgeJS = """
            (function() {
              if (location.protocol !== 'thingdeck:') return;
              const origFetch = window.fetch.bind(window);
              const pending = new Map();
              let seq = 0;
              window.__tdBtFetchResolve = function(id, status, ct, bodyB64) {
                const p = pending.get(id);
                if (!p) return;
                pending.delete(id);
                try {
                  const bin = atob(bodyB64 || '');
                  const bytes = new Uint8Array(bin.length);
                  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                  p.resolve(new Response(bytes, { status: status || 200, headers: { 'Content-Type': ct || 'application/json' } }));
                } catch (e) { p.reject(e); }
              };
              window.fetch = async function(input, init) {
                const rawUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
                let pathWithQuery = '';
                if (rawUrl.startsWith('/api/') || rawUrl.startsWith('/plugins/')) {
                  pathWithQuery = rawUrl;
                } else {
                  try {
                    const u = new URL(rawUrl, location.href);
                    if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/plugins/')) {
                      pathWithQuery = u.pathname + u.search;
                    }
                  } catch {}
                }
                if (!pathWithQuery) {
                  return origFetch(input, init);
                }
                const method = (init && init.method) || (typeof input !== 'string' && input.method) || 'GET';
                let contentType = '';
                if (init && init.headers) {
                  if (init.headers instanceof Headers) contentType = init.headers.get('Content-Type') || '';
                  else if (typeof init.headers === 'object') contentType = init.headers['Content-Type'] || init.headers['content-type'] || '';
                }
                let bodyB64 = '';
                if (init && init.body != null) {
                  let bytes;
                  if (typeof init.body === 'string') {
                    bytes = new TextEncoder().encode(init.body);
                  } else if (init.body instanceof ArrayBuffer) {
                    bytes = new Uint8Array(init.body);
                  } else if (init.body instanceof Blob) {
                    bytes = new Uint8Array(await init.body.arrayBuffer());
                  } else {
                    bytes = new TextEncoder().encode(String(init.body));
                  }
                  let bin = '';
                  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
                  bodyB64 = btoa(bin);
                }
                const id = 'bf-' + (++seq);
                return new Promise((resolve, reject) => {
                  pending.set(id, { resolve, reject });
                  window.webkit.messageHandlers.btFetch.postMessage({
                    id,
                    method,
                    path: pathWithQuery,
                    contentType,
                    bodyB64
                  });
                });
              };
            })();
            """
            webCfg.userContentController.addUserScript(
                WKUserScript(source: btFetchBridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: false)
            )
            let handler = StudioSchemeHandler { [weak self] method, path, ct, body, done in
                self?.sendBTHTTPProxy(method: method, path: path, contentType: ct, body: body, completion: done)
            }
            studioSchemeHandler = handler
            webCfg.setURLSchemeHandler(handler, forURLScheme: "thingdeck")

            let webView = WKWebView(frame: win.contentView!.bounds, configuration: webCfg)
            if #available(macOS 13.3, *) {
                webView.isInspectable = true
            }
            webView.uiDelegate = self
            webView.autoresizingMask = [.width, .height]
            win.contentView?.addSubview(webView)

            studioWindow = win
            studioWebView = webView
        }

        studioWindow?.title = useBluetoothScheme ? "Thing Deck Studio (蓝牙模式)" : "Thing Deck Studio"
        studioWebView?.load(URLRequest(url: url))
        NSApp.activate(ignoringOtherApps: true)
        studioWindow?.makeKeyAndOrderFront(nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "btFetch",
           let dict = message.body as? [String: Any],
           let id = dict["id"] as? String,
           let path = dict["path"] as? String {
            let method = (dict["method"] as? String) ?? "GET"
            let ct = (dict["contentType"] as? String) ?? ""
            let bodyB64 = (dict["bodyB64"] as? String) ?? ""
            let bodyData = bodyB64.isEmpty ? nil : Data(base64Encoded: bodyB64)
            sendBTHTTPProxy(method: method, path: path, contentType: ct, body: bodyData) { [weak self] status, respCT, respData in
                DispatchQueue.main.async {
                    let b64 = respData.base64EncodedString()
                    let escCT = respCT.replacingOccurrences(of: "'", with: "\\'")
                    let js = "window.__tdBtFetchResolve && window.__tdBtFetchResolve('\(id)', \(status), '\(escCT)', '\(b64)');"
                    self?.studioWebView?.evaluateJavaScript(js, completionHandler: nil)
                }
            }
            return
        }
        guard message.name == "saveFile",
              let dict = message.body as? [String: Any],
              let content = dict["content"] as? String else { return }
        let filename = (dict["filename"] as? String) ?? "thingdeck-config.json"

        let panel = NSSavePanel()
        panel.nameFieldStringValue = filename
        panel.canCreateDirectories = true
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first

        let writeBlock: (NSApplication.ModalResponse) -> Void = { response in
            guard response == .OK, let destURL = panel.url else { return }
            do {
                try content.write(to: destURL, atomically: true, encoding: .utf8)
                NSWorkspace.shared.activateFileViewerSelecting([destURL])
            } catch {
                let alert = NSAlert()
                alert.messageText = "导出失败"
                alert.informativeText = error.localizedDescription
                alert.runModal()
            }
        }

        if let win = studioWindow {
            panel.beginSheetModal(for: win, completionHandler: writeBlock)
        } else {
            writeBlock(panel.runModal())
        }
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        if let win = studioWindow {
            panel.beginSheetModal(for: win) { response in
                completionHandler(response == .OK ? panel.urls : nil)
            }
        } else {
            let response = panel.runModal()
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    @objc private func openStudioInBrowser() {
        let host = connectedHost ?? endpoints[0]
        if let url = URL(string: "http://\(host)/studio") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func checkAccessibility() {
        let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        let trusted = AXIsProcessTrustedWithOptions(opts)
        let alert = NSAlert()
        alert.messageText = trusted ? "辅助功能权限已授权" : "需要授予辅助功能权限"
        alert.informativeText = trusted
            ? "Thing Deck 已拥有模拟快捷键和自动粘贴预制文本的权限。"
            : "请在「系统设置 → 隐私与安全性 → 辅助功能」中勾选 ThingDeck，以便触发快捷键和预制文本输入。"
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }

    @objc private func manualReconnect() {
        usbFailCount = 0
        connectUSB()
    }

    @objc private func showAboutDialog() {
        let ver = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.2.0"
        let alert = NSAlert()
        alert.messageText = "Thing Deck v\(ver)"
        alert.informativeText = "把 Spotify Car Thing 变成开源 Stream Deck 与 Bento 桌面仪表盘。\n\n• Mac 端零监听端口（USB / 蓝牙出站连接）\n• 自由 Bento 网格 + 实时插件系统\n• MIT Open Source License"
        if let iconPath = Bundle.main.path(forResource: "AppIcon", ofType: "icns"),
           let img = NSImage(contentsOfFile: iconPath) {
            alert.icon = img
        }
        alert.addButton(withTitle: "确定")
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }

    private func findMacZipURL(in json: [String: Any]) -> String? {
        guard let assets = json["assets"] as? [[String: Any]] else { return nil }
        for a in assets {
            let name = (a["name"] as? String) ?? ""
            if name.hasPrefix("ThingDeck-") && name.hasSuffix("-macos.zip"),
               let url = a["browser_download_url"] as? String {
                return url
            }
        }
        return nil
    }

    private func stageUpdate(tag: String, zipURLStr: String, completion: @escaping (Result<String, Error>) -> Void) {
        guard let zipURL = URL(string: zipURLStr) else {
            completion(.failure(NSError(domain: "ThingDeckUpdate", code: 1, userInfo: [NSLocalizedDescriptionKey: "无效的下载地址"])))
            return
        }
        var req = URLRequest(url: zipURL, timeoutInterval: 60.0)
        req.setValue("ThingDeck-Updater/1.0", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: req) { data, resp, err in
            if let err = err {
                completion(.failure(err))
                return
            }
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(code), let data, data.count > 20000 else {
                completion(.failure(NSError(domain: "ThingDeckUpdate", code: code, userInfo: [NSLocalizedDescriptionKey: "下载失败 (HTTP \(code))"])))
                return
            }
            let baseDir = FileManager.default.temporaryDirectory
                .appendingPathComponent("thingdeck-update-\(tag)-\(UUID().uuidString)")
            let zipPath = baseDir.appendingPathComponent("update.zip")
            let extDir = baseDir.appendingPathComponent("extracted")
            do {
                try FileManager.default.createDirectory(at: extDir, withIntermediateDirectories: true)
                try data.write(to: zipPath)
                let p = Process()
                p.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
                p.arguments = ["-xk", zipPath.path, extDir.path]
                try p.run()
                p.waitUntilExit()
                guard p.terminationStatus == 0 else {
                    throw NSError(domain: "ThingDeckUpdate", code: 2, userInfo: [NSLocalizedDescriptionKey: "解压更新包失败"])
                }
                let appPath = extDir.appendingPathComponent("ThingDeck.app").path
                guard FileManager.default.fileExists(atPath: appPath) else {
                    throw NSError(domain: "ThingDeckUpdate", code: 3, userInfo: [NSLocalizedDescriptionKey: "更新包中未找到 ThingDeck.app"])
                }
                completion(.success(appPath))
            } catch {
                completion(.failure(error))
            }
        }.resume()
    }

    private func applyStagedUpdateAndRelaunch(newAppPath: String) {
        let currentAppPath = Bundle.main.bundlePath
        guard currentAppPath.hasSuffix(".app") else { return }
        let backupPath = currentAppPath + ".old"
        let script = """
        sleep 0.6
        rm -rf "$3"
        mv "$1" "$3" && mv "$2" "$1" && rm -rf "$3" || { mv "$3" "$1"; exit 1; }
        open -n "$1"
        """
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/bin/sh")
        proc.arguments = ["-c", script, "updater", currentAppPath, newAppPath, backupPath]
        try? proc.run()
        bt.disconnect()
        NSApp.terminate(nil)
    }

    private func checkForUpdatesSilent() {
        let ver = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.3.1"
        guard let url = URL(string: "https://api.github.com/repos/semico/thingdeck/releases/latest") else { return }
        var req = URLRequest(url: url, timeoutInterval: 8.0)
        req.setValue("ThingDeck/\(ver)", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: req) { [weak self] data, resp, _ in
            guard let self,
                  (resp as? HTTPURLResponse)?.statusCode == 200,
                  let data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let latestTag = json["tag_name"] as? String else { return }
            let cleanLatest = latestTag.trimmingCharacters(in: CharacterSet(charactersIn: "vV"))
            guard !cleanLatest.isEmpty && cleanLatest != ver else { return }
            DispatchQueue.main.async {
                self.updateMenuItem?.title = "🔔 正在后台下载 \(latestTag)..."
            }
            if let zipURL = self.findMacZipURL(in: json) {
                self.stageUpdate(tag: latestTag, zipURLStr: zipURL) { result in
                    DispatchQueue.main.async {
                        if case .success(let appPath) = result {
                            self.stagedUpdateTag = latestTag
                            self.stagedUpdateAppPath = appPath
                            self.updateMenuItem?.title = "🔄 重启并更新到 \(latestTag)（已就绪）"
                        } else {
                            self.updateMenuItem?.title = "🔔 发现新版本 \(latestTag)（点击更新）..."
                        }
                    }
                }
            } else {
                DispatchQueue.main.async {
                    self.updateMenuItem?.title = "🔔 发现新版本 \(latestTag)（点击更新）..."
                }
            }
        }.resume()
    }

    @objc private func checkForUpdates() {
        if let tag = stagedUpdateTag, let appPath = stagedUpdateAppPath,
           FileManager.default.fileExists(atPath: appPath) {
            let alert = NSAlert()
            alert.messageText = "新版本 \(tag) 已下载就绪"
            alert.informativeText = "点击「立即重启并更新」将自动替换并重启 ThingDeck.app（约 1 秒）。"
            alert.addButton(withTitle: "立即重启并更新")
            alert.addButton(withTitle: "稍后")
            NSApp.activate(ignoringOtherApps: true)
            if alert.runModal() == .alertFirstButtonReturn {
                applyStagedUpdateAndRelaunch(newAppPath: appPath)
            }
            return
        }

        let ver = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.3.1"
        guard let url = URL(string: "https://api.github.com/repos/semico/thingdeck/releases/latest") else { return }
        var req = URLRequest(url: url, timeoutInterval: 8.0)
        req.setValue("ThingDeck/\(ver)", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: req) { [weak self] data, resp, _ in
            guard let self else { return }
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            var latestTag = ""
            var htmlURL = "https://github.com/semico/thingdeck/releases"
            var zipURL: String? = nil
            if code == 200, let data,
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                latestTag = (json["tag_name"] as? String) ?? ""
                if let u = json["html_url"] as? String { htmlURL = u }
                zipURL = self.findMacZipURL(in: json)
            }
            DispatchQueue.main.async {
                let alert = NSAlert()
                let cleanLatest = latestTag.trimmingCharacters(in: CharacterSet(charactersIn: "vV"))
                if !cleanLatest.isEmpty && cleanLatest != ver {
                    alert.messageText = "发现新版本 \(latestTag)"
                    if let zip = zipURL {
                        alert.informativeText = "当前版本为 v\(ver)，点击后将自动下载、替换并重启 Thing Deck。"
                        alert.addButton(withTitle: "立即自动更新并重启")
                        alert.addButton(withTitle: "稍后")
                        NSApp.activate(ignoringOtherApps: true)
                        if alert.runModal() == .alertFirstButtonReturn {
                            self.updateMenuItem?.title = "⏳ 正在下载 \(latestTag)..."
                            self.stageUpdate(tag: latestTag, zipURLStr: zip) { result in
                                DispatchQueue.main.async {
                                    switch result {
                                    case .success(let appPath):
                                        self.applyStagedUpdateAndRelaunch(newAppPath: appPath)
                                    case .failure(let err):
                                        self.updateMenuItem?.title = "检查更新..."
                                        let errAlert = NSAlert()
                                        errAlert.messageText = "自动更新失败"
                                        errAlert.informativeText = err.localizedDescription
                                        errAlert.addButton(withTitle: "手动下载")
                                        errAlert.addButton(withTitle: "取消")
                                        NSApp.activate(ignoringOtherApps: true)
                                        if errAlert.runModal() == .alertFirstButtonReturn, let u = URL(string: htmlURL) {
                                            NSWorkspace.shared.open(u)
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        alert.informativeText = "当前版本为 v\(ver)，是否打开下载页面？"
                        alert.addButton(withTitle: "前往下载")
                        alert.addButton(withTitle: "稍后")
                        NSApp.activate(ignoringOtherApps: true)
                        if alert.runModal() == .alertFirstButtonReturn, let u = URL(string: htmlURL) {
                            NSWorkspace.shared.open(u)
                        }
                    }
                } else {
                    alert.messageText = "Thing Deck v\(ver)"
                    alert.informativeText = code == 200
                        ? "当前已是最新版本。"
                        : "当前运行版本 v\(ver)（暂未发布远程 Release 或网络不可达）。"
                    alert.addButton(withTitle: "确定")
                    NSApp.activate(ignoringOtherApps: true)
                    alert.runModal()
                }
            }
        }.resume()
    }

    @objc private func quitApp() {
        bt.disconnect()
        NSApp.terminate(nil)
    }
}

let app = NSApplication.shared
let delegate = CarDockAppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
