import Cocoa
import Carbon.HIToolbox

struct MacroStep: Decodable {
    let action: ActionPayload
    let delayMs: Int?
}

struct ActionPayload: Decodable {
    let type: String
    let keys: [String]?
    let keysB: [String]?
    let url: String?
    let method: String?
    let app: String?
    let path: String?
    let text: String?
    let pressEnter: Bool?
    let command: String?
    let script: String?
    let sound: String?
    let name: String?
    let title: String?
    let body: String?
    let steps: [MacroStep]?
}

struct ExecutionResult {
    let ok: Bool
    let message: String
    let volume: Int?
    let muted: Bool?
}

final class ActionExecutor {
    static let shared = ActionExecutor()
    private let queue = DispatchQueue(label: "com.thingdeck.executor", qos: .userInteractive)
    private var toggleStates: [String: Bool] = [:]
    private var lastMicInputVol: Int = 75

    func execute(_ action: ActionPayload, sourceKey: String = "", completion: @escaping (ExecutionResult) -> Void) {
        queue.async {
            let res = self.runSync(action, sourceKey: sourceKey)
            completion(res)
        }
    }

    private func runSync(_ action: ActionPayload, sourceKey: String = "") -> ExecutionResult {
        switch action.type {
        case "hotkey":
            return runHotkey(action.keys ?? [])
        case "hotkey_switch":
            let key = sourceKey.isEmpty ? (action.keys ?? []).joined(separator: "+") : sourceKey
            let useB = toggleStates[key] ?? false
            toggleStates[key] = !useB
            let targetKeys = useB ? (action.keysB ?? action.keys ?? []) : (action.keys ?? [])
            let res = runHotkey(targetKeys)
            return ExecutionResult(ok: res.ok, message: (useB ? "[B] " : "[A] ") + res.message, volume: nil, muted: nil)
        case "open_url":
            guard let raw = action.url?.trimmingCharacters(in: .whitespacesAndNewlines),
                  let url = URL(string: raw.contains("://") ? raw : "https://\(raw)") else {
                return ExecutionResult(ok: false, message: "无效网址", volume: nil, muted: nil)
            }
            let ok = NSWorkspace.shared.open(url)
            return ExecutionResult(ok: ok, message: ok ? "已打开网页" : "打开网页失败", volume: nil, muted: nil)
        case "open_app":
            guard let app = action.app?.trimmingCharacters(in: .whitespacesAndNewlines), !app.isEmpty else {
                return ExecutionResult(ok: false, message: "未指定应用名", volume: nil, muted: nil)
            }
            let ok = runProcess("/usr/bin/open", ["-a", app]).0
            return ExecutionResult(ok: ok, message: ok ? "已切换到 \(app)" : "未找到应用 \(app)", volume: nil, muted: nil)
        case "open_path":
            guard let raw = action.path?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
                return ExecutionResult(ok: false, message: "未指定路径", volume: nil, muted: nil)
            }
            let expanded = (raw as NSString).expandingTildeInPath
            let ok = runProcess("/usr/bin/open", [expanded]).0
            return ExecutionResult(ok: ok, message: ok ? "已打开路径" : "路径不存在", volume: nil, muted: nil)
        case "paste_text":
            return runPasteText(action.text ?? "", pressEnter: action.pressEnter ?? false)
        case "shell":
            guard let cmd = action.command, !cmd.isEmpty else {
                return ExecutionResult(ok: false, message: "空命令", volume: nil, muted: nil)
            }
            let (ok, _) = runProcess("/bin/zsh", ["-lc", cmd])
            return ExecutionResult(ok: ok, message: ok ? "命令已执行" : "命令执行失败", volume: nil, muted: nil)
        case "applescript":
            guard let script = action.script, !script.isEmpty else {
                return ExecutionResult(ok: false, message: "空脚本", volume: nil, muted: nil)
            }
            let (ok, _) = runProcess("/usr/bin/osascript", ["-e", script])
            return ExecutionResult(ok: ok, message: ok ? "脚本已执行" : "脚本执行失败", volume: nil, muted: nil)
        case "shortcut":
            guard let name = action.name, !name.isEmpty else {
                return ExecutionResult(ok: false, message: "未指定快捷指令名", volume: nil, muted: nil)
            }
            let (ok, _) = runProcess("/usr/bin/shortcuts", ["run", name])
            return ExecutionResult(ok: ok, message: ok ? "已运行 \(name)" : "快捷指令运行失败", volume: nil, muted: nil)
        case "media":
            return runMedia(action.command ?? "play_pause")
        case "mic_mute":
            return runMicMute()
        case "system":
            return runSystem(action.command ?? "lock_screen")
        case "window":
            return runWindow(action.command ?? "maximize")
        case "http_request":
            return runHTTP(urlStr: action.url ?? "", method: action.method ?? "GET", body: action.body ?? "")
        case "sound":
            return runSound(action.sound ?? "Glass")
        case "notify":
            let t = (action.title ?? "Thing Deck").replacingOccurrences(of: "\"", with: "\\\"")
            let b = (action.body ?? "").replacingOccurrences(of: "\"", with: "\\\"")
            let script = "display notification \"\(b)\" with title \"\(t)\" sound name \"Glass\""
            _ = runProcess("/usr/bin/osascript", ["-e", script])
            return ExecutionResult(ok: true, message: t, volume: nil, muted: nil)
        case "multi":
            for step in action.steps ?? [] {
                _ = runSync(step.action, sourceKey: sourceKey)
                if let ms = step.delayMs, ms > 0 {
                    Thread.sleep(forTimeInterval: Double(ms) / 1000.0)
                }
            }
            return ExecutionResult(ok: true, message: "多步宏已完成", volume: nil, muted: nil)
        default:
            return ExecutionResult(ok: true, message: "已忽略", volume: nil, muted: nil)
        }
    }

    private func runMicMute() -> ExecutionResult {
        let (_, curStr) = runProcess("/usr/bin/osascript", ["-e", "input volume of (get volume settings)"])
        let cur = Int(curStr.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
        if cur > 0 {
            lastMicInputVol = cur
            let (ok, _) = runProcess("/usr/bin/osascript", ["-e", "set volume input volume 0"])
            return ExecutionResult(ok: ok, message: "🎙️ 麦克风已静音", volume: nil, muted: true)
        } else {
            let restore = max(50, lastMicInputVol)
            let (ok, _) = runProcess("/usr/bin/osascript", ["-e", "set volume input volume \(restore)"])
            return ExecutionResult(ok: ok, message: "🎙️ 麦克风已开启 (\(restore)%)", volume: nil, muted: false)
        }
    }

    private func runSystem(_ cmd: String) -> ExecutionResult {
        switch cmd {
        case "lock_screen":
            return runHotkey(["ctrl", "cmd", "q"])
        case "sleep_display":
            let (ok, _) = runProcess("/usr/bin/pmset", ["displaysleepnow"])
            return ExecutionResult(ok: ok, message: "已息屏", volume: nil, muted: nil)
        case "dark_mode":
            let script = "tell application \"System Events\" to tell appearance preferences to set dark mode to not dark mode"
            let (ok, _) = runProcess("/usr/bin/osascript", ["-e", script])
            return ExecutionResult(ok: ok, message: "已切换深浅色模式", volume: nil, muted: nil)
        case "show_desktop":
            return runHotkey(["cmd", "f3"])
        case "mission_control":
            let (ok, _) = runProcess("/usr/bin/open", ["-a", "Mission Control"])
            return ExecutionResult(ok: ok, message: "调度中心", volume: nil, muted: nil)
        case "screenshot_area":
            return runHotkey(["cmd", "shift", "4"])
        case "screenshot_full":
            return runHotkey(["cmd", "shift", "3"])
        case "empty_trash":
            let script = "tell application \"Finder\" to empty the trash"
            let (ok, _) = runProcess("/usr/bin/osascript", ["-e", script])
            return ExecutionResult(ok: ok, message: ok ? "已清空废纸篓" : "清空失败", volume: nil, muted: nil)
        default:
            return ExecutionResult(ok: false, message: "未知系统指令", volume: nil, muted: nil)
        }
    }

    private func runWindow(_ cmd: String) -> ExecutionResult {
        switch cmd {
        case "close":
            return runHotkey(["cmd", "w"])
        case "minimize":
            return runHotkey(["cmd", "m"])
        case "hide":
            return runHotkey(["cmd", "h"])
        case "fullscreen":
            return runHotkey(["ctrl", "cmd", "f"])
        case "left_half", "right_half", "maximize", "center":
            guard let screen = NSScreen.main?.visibleFrame else {
                return ExecutionResult(ok: false, message: "无法获取屏幕尺寸", volume: nil, muted: nil)
            }
            let fullH = NSScreen.main?.frame.height ?? screen.height
            let topY = Int(fullH - (screen.origin.y + screen.height))
            let leftX = Int(screen.origin.x)
            let w = Int(screen.width)
            let h = Int(screen.height)

            let (tx, ty, tw, th): (Int, Int, Int, Int)
            switch cmd {
            case "left_half":
                (tx, ty, tw, th) = (leftX, topY, w / 2, h)
            case "right_half":
                (tx, ty, tw, th) = (leftX + w / 2, topY, w / 2, h)
            case "center":
                let cw = Int(Double(w) * 0.72)
                let ch = Int(Double(h) * 0.78)
                (tx, ty, tw, th) = (leftX + (w - cw) / 2, topY + (h - ch) / 2, cw, ch)
            default:
                (tx, ty, tw, th) = (leftX, topY, w, h)
            }

            let script = """
            tell application "System Events"
                set frontApp to first application process whose frontmost is true
                tell frontApp
                    if (count of windows) > 0 then
                        set position of window 1 to {\(tx), \(ty)}
                        set size of window 1 to {\(tw), \(th)}
                    end if
                end tell
            end tell
            """
            let (ok, _) = runProcess("/usr/bin/osascript", ["-e", script])
            return ExecutionResult(ok: ok, message: ok ? "已调整窗口" : "需要辅助功能权限", volume: nil, muted: nil)
        default:
            return ExecutionResult(ok: false, message: "未知窗口操作", volume: nil, muted: nil)
        }
    }

    private func runHTTP(urlStr: String, method: String, body: String) -> ExecutionResult {
        guard let url = URL(string: urlStr.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            return ExecutionResult(ok: false, message: "无效请求地址", volume: nil, muted: nil)
        }
        var req = URLRequest(url: url, timeoutInterval: 8.0)
        req.httpMethod = method.uppercased()
        if !body.isEmpty && req.httpMethod != "GET" {
            req.httpBody = body.data(using: .utf8)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let sem = DispatchSemaphore(value: 0)
        var statusCode = 0
        var errMsg: String?
        URLSession.shared.dataTask(with: req) { _, resp, err in
            if let err = err {
                errMsg = err.localizedDescription
            } else if let http = resp as? HTTPURLResponse {
                statusCode = http.statusCode
            }
            sem.signal()
        }.resume()
        _ = sem.wait(timeout: .now() + 9.0)
        if let errMsg = errMsg {
            return ExecutionResult(ok: false, message: "请求失败: \(errMsg)", volume: nil, muted: nil)
        }
        let ok = (200...299).contains(statusCode)
        return ExecutionResult(ok: ok, message: "HTTP \(statusCode)", volume: nil, muted: nil)
    }

    private func runSound(_ sound: String) -> ExecutionResult {
        let trimmed = sound.trimmingCharacters(in: .whitespacesAndNewlines)
        let path: String
        if trimmed.contains("/") {
            path = (trimmed as NSString).expandingTildeInPath
        } else {
            path = "/System/Library/Sounds/\(trimmed).aiff"
        }
        DispatchQueue.global().async {
            _ = self.runProcess("/usr/bin/afplay", [path])
        }
        return ExecutionResult(ok: true, message: "🔊 \(trimmed)", volume: nil, muted: nil)
    }

    private func runHotkey(_ keys: [String]) -> ExecutionResult {
        var flags = CGEventFlags()
        var keyCode: CGKeyCode?

        for raw in keys {
            switch raw.lowercased() {
            case "cmd", "command", "meta", "super":
                flags.insert(.maskCommand)
            case "shift":
                flags.insert(.maskShift)
            case "alt", "opt", "option":
                flags.insert(.maskAlternate)
            case "ctrl", "control":
                flags.insert(.maskControl)
            default:
                if let code = keyCodeMap[raw.lowercased()] {
                    keyCode = code
                }
            }
        }

        guard let code = keyCode else {
            return ExecutionResult(ok: false, message: "未识别按键: \(keys.joined(separator: "+"))", volume: nil, muted: nil)
        }

        sendKey(code: code, flags: flags)
        return ExecutionResult(ok: true, message: keys.joined(separator: "+").uppercased(), volume: nil, muted: nil)
    }

    private func runPasteText(_ text: String, pressEnter: Bool) -> ExecutionResult {
        let pb = NSPasteboard.general
        let previous = pb.string(forType: .string)

        DispatchQueue.main.sync {
            pb.clearContents()
            pb.setString(text, forType: .string)
        }

        Thread.sleep(forTimeInterval: 0.04)
        sendKey(code: CGKeyCode(kVK_ANSI_V), flags: .maskCommand)

        if pressEnter {
            Thread.sleep(forTimeInterval: 0.06)
            sendKey(code: CGKeyCode(kVK_Return), flags: [])
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
            if let prev = previous {
                pb.clearContents()
                pb.setString(prev, forType: .string)
            }
        }
        return ExecutionResult(ok: true, message: "已输入预制内容", volume: nil, muted: nil)
    }

    private func runMedia(_ cmd: String) -> ExecutionResult {
        switch cmd {
        case "volume_up":
            let script = """
            set cur to output volume of (get volume settings)
            set nextVol to cur + 6
            if nextVol > 100 then set nextVol to 100
            set volume output volume nextVol
            set volume without output muted
            return (nextVol as string) & ",false"
            """
            return parseVolumeResult(runProcess("/usr/bin/osascript", ["-e", script]))
        case "volume_down":
            let script = """
            set cur to output volume of (get volume settings)
            set nextVol to cur - 6
            if nextVol < 0 then set nextVol to 0
            set volume output volume nextVol
            return (nextVol as string) & "," & (output muted of (get volume settings) as string)
            """
            return parseVolumeResult(runProcess("/usr/bin/osascript", ["-e", script]))
        case "mute":
            let script = """
            set curMuted to output muted of (get volume settings)
            set nextMuted to not curMuted
            set volume output muted nextMuted
            set curVol to output volume of (get volume settings)
            return (curVol as string) & "," & (nextMuted as string)
            """
            return parseVolumeResult(runProcess("/usr/bin/osascript", ["-e", script]))
        case "play_pause":
            postMediaKey(16)
            return ExecutionResult(ok: true, message: "播放 / 暂停", volume: nil, muted: nil)
        case "next":
            postMediaKey(17)
            return ExecutionResult(ok: true, message: "下一首", volume: nil, muted: nil)
        case "prev":
            postMediaKey(18)
            return ExecutionResult(ok: true, message: "上一首", volume: nil, muted: nil)
        case "brightness_up":
            postMediaKey(2)
            return ExecutionResult(ok: true, message: "亮度 +", volume: nil, muted: nil)
        case "brightness_down":
            postMediaKey(3)
            return ExecutionResult(ok: true, message: "亮度 -", volume: nil, muted: nil)
        default:
            return ExecutionResult(ok: false, message: "未知媒体指令", volume: nil, muted: nil)
        }
    }

    private func parseVolumeResult(_ res: (Bool, String)) -> ExecutionResult {
        let parts = res.1.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ",")
        let vol = parts.first.flatMap { Int($0) }
        let muted = parts.count > 1 ? (parts[1].lowercased() == "true") : false
        return ExecutionResult(ok: res.0, message: muted ? "已静音" : "音量 \(vol ?? 0)%", volume: vol, muted: muted)
    }

    private func sendKey(code: CGKeyCode, flags: CGEventFlags) {
        let src = CGEventSource(stateID: .hidSystemState)
        if let down = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: true) {
            down.flags = flags
            down.post(tap: .cghidEventTap)
        }
        if let up = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: false) {
            up.flags = flags
            up.post(tap: .cghidEventTap)
        }
    }

    private func postMediaKey(_ key: Int32) {
        func send(down: Bool) {
            let flags = NSEvent.ModifierFlags(rawValue: down ? 0xa00 : 0xb00)
            let data1 = Int((key << 16) | ((down ? 0xa : 0xb) << 8))
            if let ev = NSEvent.otherEvent(
                with: .systemDefined,
                location: .zero,
                modifierFlags: flags,
                timestamp: 0,
                windowNumber: 0,
                context: nil,
                subtype: 8,
                data1: data1,
                data2: -1
            ) {
                ev.cgEvent?.post(tap: .cghidEventTap)
            }
        }
        send(down: true)
        send(down: false)
    }

    @discardableResult
    private func runProcess(_ launchPath: String, _ args: [String]) -> (Bool, String) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: launchPath)
        p.arguments = args
        let pipe = Pipe()
        p.standardOutput = pipe
        p.standardError = Pipe()
        do {
            try p.run()
            p.waitUntilExit()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            let out = String(data: data, encoding: .utf8) ?? ""
            return (p.terminationStatus == 0, out)
        } catch {
            return (false, error.localizedDescription)
        }
    }

    private let keyCodeMap: [String: CGKeyCode] = [
        "a": CGKeyCode(kVK_ANSI_A), "b": CGKeyCode(kVK_ANSI_B), "c": CGKeyCode(kVK_ANSI_C),
        "d": CGKeyCode(kVK_ANSI_D), "e": CGKeyCode(kVK_ANSI_E), "f": CGKeyCode(kVK_ANSI_F),
        "g": CGKeyCode(kVK_ANSI_G), "h": CGKeyCode(kVK_ANSI_H), "i": CGKeyCode(kVK_ANSI_I),
        "j": CGKeyCode(kVK_ANSI_J), "k": CGKeyCode(kVK_ANSI_K), "l": CGKeyCode(kVK_ANSI_L),
        "m": CGKeyCode(kVK_ANSI_M), "n": CGKeyCode(kVK_ANSI_N), "o": CGKeyCode(kVK_ANSI_O),
        "p": CGKeyCode(kVK_ANSI_P), "q": CGKeyCode(kVK_ANSI_Q), "r": CGKeyCode(kVK_ANSI_R),
        "s": CGKeyCode(kVK_ANSI_S), "t": CGKeyCode(kVK_ANSI_T), "u": CGKeyCode(kVK_ANSI_U),
        "v": CGKeyCode(kVK_ANSI_V), "w": CGKeyCode(kVK_ANSI_W), "x": CGKeyCode(kVK_ANSI_X),
        "y": CGKeyCode(kVK_ANSI_Y), "z": CGKeyCode(kVK_ANSI_Z),
        "0": CGKeyCode(kVK_ANSI_0), "1": CGKeyCode(kVK_ANSI_1), "2": CGKeyCode(kVK_ANSI_2),
        "3": CGKeyCode(kVK_ANSI_3), "4": CGKeyCode(kVK_ANSI_4), "5": CGKeyCode(kVK_ANSI_5),
        "6": CGKeyCode(kVK_ANSI_6), "7": CGKeyCode(kVK_ANSI_7), "8": CGKeyCode(kVK_ANSI_8),
        "9": CGKeyCode(kVK_ANSI_9),
        "space": CGKeyCode(kVK_Space), "enter": CGKeyCode(kVK_Return), "return": CGKeyCode(kVK_Return),
        "tab": CGKeyCode(kVK_Tab), "esc": CGKeyCode(kVK_Escape), "escape": CGKeyCode(kVK_Escape),
        "backspace": CGKeyCode(kVK_Delete), "delete": CGKeyCode(kVK_ForwardDelete),
        "up": CGKeyCode(kVK_UpArrow), "down": CGKeyCode(kVK_DownArrow),
        "left": CGKeyCode(kVK_LeftArrow), "right": CGKeyCode(kVK_RightArrow),
        "-": CGKeyCode(kVK_ANSI_Minus), "=": CGKeyCode(kVK_ANSI_Equal),
        "[": CGKeyCode(kVK_ANSI_LeftBracket), "]": CGKeyCode(kVK_ANSI_RightBracket),
        "f1": CGKeyCode(kVK_F1), "f2": CGKeyCode(kVK_F2), "f3": CGKeyCode(kVK_F3),
        "f4": CGKeyCode(kVK_F4), "f5": CGKeyCode(kVK_F5), "f6": CGKeyCode(kVK_F6),
        "f7": CGKeyCode(kVK_F7), "f8": CGKeyCode(kVK_F8), "f9": CGKeyCode(kVK_F9),
        "f10": CGKeyCode(kVK_F10), "f11": CGKeyCode(kVK_F11), "f12": CGKeyCode(kVK_F12),
        "f13": CGKeyCode(kVK_F13), "f14": CGKeyCode(kVK_F14), "f15": CGKeyCode(kVK_F15),
        "f16": CGKeyCode(kVK_F16), "f17": CGKeyCode(kVK_F17), "f18": CGKeyCode(kVK_F18),
        "f19": CGKeyCode(kVK_F19), "f20": CGKeyCode(kVK_F20),
    ]
}
