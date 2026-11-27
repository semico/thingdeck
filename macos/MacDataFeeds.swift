import Cocoa
import Foundation
import EventKit

final class MacDataFeeds {
    private let eventStore = EKEventStore()
    private let queue = DispatchQueue(label: "com.thingdeck.feeds", qos: .utility)
    private var lastTrackKey = ""
    private var lastArtworkDataURL = ""

    private func fetchResizedArtwork(cliPath: String) -> String {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: cliPath)
        p.arguments = ["get", "artworkData"]
        let pipe = Pipe()
        p.standardOutput = pipe
        p.standardError = Pipe()
        do {
            try p.run()
            let outData = pipe.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            let b64 = (String(data: outData, encoding: .utf8) ?? "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            guard !b64.isEmpty, b64 != "null",
                  let rawData = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
                  let img = NSImage(data: rawData) else { return "" }

            let targetSize = NSSize(width: 160, height: 160)
            let rep = NSBitmapImageRep(
                bitmapDataPlanes: nil,
                pixelsWide: Int(targetSize.width),
                pixelsHigh: Int(targetSize.height),
                bitsPerSample: 8,
                samplesPerPixel: 4,
                hasAlpha: true,
                isPlanar: false,
                colorSpaceName: .deviceRGB,
                bytesPerRow: 0,
                bitsPerPixel: 0
            )
            guard let rep else { return "" }
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
            NSGraphicsContext.current?.imageInterpolation = .high
            // Center-crop square
            let srcSize = img.size
            let side = min(srcSize.width, srcSize.height)
            let srcRect = NSRect(
                x: (srcSize.width - side) / 2,
                y: (srcSize.height - side) / 2,
                width: side,
                height: side
            )
            img.draw(in: NSRect(origin: .zero, size: targetSize), from: srcRect, operation: .copy, fraction: 1.0)
            NSGraphicsContext.restoreGraphicsState()

            guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.72]) else { return "" }
            return "data:image/jpeg;base64,\(jpeg.base64EncodedString())"
        } catch {
            return ""
        }
    }

    func fetchNowPlaying(completion: @escaping ([String: Any]?) -> Void) {
        queue.async {
            // Tier 1: System-wide Now Playing via nowplaying-cli (supports Chrome, Safari, NetEase, QQ Music, Spotify, Apple Music, etc.)
            let cliPaths = ["/opt/homebrew/bin/nowplaying-cli", "/usr/local/bin/nowplaying-cli"]
            if let cliPath = cliPaths.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) {
                let p = Process()
                p.executableURL = URL(fileURLWithPath: cliPath)
                p.arguments = ["get", "title", "artist", "playbackRate", "elapsedTime", "duration"]
                let pipe = Pipe()
                p.standardOutput = pipe
                p.standardError = Pipe()
                do {
                    try p.run()
                    let outData = pipe.fileHandleForReading.readDataToEndOfFile()
                    p.waitUntilExit()
                    let raw = String(data: outData, encoding: .utf8) ?? ""
                    let lines = raw.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                    if lines.count >= 3 {
                        let title = lines[0]
                        let artist = lines[1] == "null" ? "" : lines[1]
                        let rate = Double(lines[2]) ?? 0
                        let elapsed = lines.count >= 4 ? (Double(lines[3]) ?? 0) : 0
                        let duration = lines.count >= 5 ? (Double(lines[4]) ?? 0) : 0
                        if !title.isEmpty && title != "null" {
                            let trackKey = "\(title)||\(artist)"
                            if trackKey != self.lastTrackKey {
                                self.lastTrackKey = trackKey
                                self.lastArtworkDataURL = self.fetchResizedArtwork(cliPath: cliPath)
                            }
                            var payload: [String: Any] = [
                                "app": "Mac 媒体",
                                "playing": rate > 0,
                                "title": title,
                                "artist": artist,
                                "elapsed": elapsed,
                                "duration": duration,
                            ]
                            if !self.lastArtworkDataURL.isEmpty {
                                payload["artwork"] = self.lastArtworkDataURL
                            }
                            DispatchQueue.main.async {
                                completion(payload)
                            }
                            return
                        }
                    }
                } catch {}
            }

            // Tier 2: Fallback to AppleScript for Spotify & Apple Music
            let script = """
            if application "Spotify" is running then
                tell application "Spotify"
                    set st to player state as string
                    if st is "playing" or st is "paused" then
                        return "Spotify||" & st & "||" & (name of current track) & "||" & (artist of current track)
                    end if
                end tell
            end if
            if application "Music" is running then
                tell application "Music"
                    set st to player state as string
                    if st is "playing" or st is "paused" then
                        return "Music||" & st & "||" & (name of current track) & "||" & (artist of current track)
                    end if
                end tell
            end if
            return ""
            """
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
            p.arguments = ["-e", script]
            let pipe = Pipe()
            p.standardOutput = pipe
            p.standardError = Pipe()
            do {
                try p.run()
                p.waitUntilExit()
                let out = (String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? "")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                let parts = out.components(separatedBy: "||")
                if parts.count >= 4 {
                    DispatchQueue.main.async {
                        completion([
                            "app": parts[0],
                            "playing": parts[1].lowercased() == "playing",
                            "title": parts[2],
                            "artist": parts[3],
                        ])
                    }
                    return
                }
            } catch {}
            DispatchQueue.main.async { completion(nil) }
        }
    }

    func fetchWeather(city: String, completion: @escaping ([String: Any]?) -> Void) {
        let encoded = city.trimmingCharacters(in: .whitespacesAndNewlines)
            .addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? ""
        let urlStr = encoded.isEmpty ? "https://wttr.in/?format=j1" : "https://wttr.in/\(encoded)?format=j1"
        guard let url = URL(string: urlStr) else { completion(nil); return }

        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue("curl/8.0", forHTTPHeaderField: "User-Agent")

        URLSession.shared.dataTask(with: req) { data, _, err in
            guard err == nil, let data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let curArr = json["current_condition"] as? [[String: Any]],
                  let cur = curArr.first else {
                DispatchQueue.main.async { completion(nil) }
                return
            }
            let tempC = (cur["temp_C"] as? String) ?? "--"
            let feels = (cur["FeelsLikeC"] as? String) ?? tempC
            let code = Int((cur["weatherCode"] as? String) ?? "113") ?? 113
            let desc = ((cur["weatherDesc"] as? [[String: Any]])?.first?["value"] as? String) ?? ""

            var resolvedCity = city.trimmingCharacters(in: .whitespacesAndNewlines)
            if resolvedCity.isEmpty,
               let areaArr = json["nearest_area"] as? [[String: Any]],
               let area = areaArr.first,
               let name = (area["areaName"] as? [[String: Any]])?.first?["value"] as? String {
                resolvedCity = name
            }

            let icon = Self.weatherEmoji(for: code)
            DispatchQueue.main.async {
                completion([
                    "city": resolvedCity.isEmpty ? "本地" : resolvedCity,
                    "tempC": tempC,
                    "feelsLike": feels,
                    "desc": desc,
                    "icon": icon,
                ])
            }
        }.resume()
    }

    private static func weatherEmoji(for code: Int) -> String {
        switch code {
        case 113: return "☀️"
        case 116: return "⛅"
        case 119, 122: return "☁️"
        case 143, 248, 260: return "🌫️"
        case 176, 263, 266, 293, 296, 299, 302, 305, 308, 353, 356, 359: return "🌧️"
        case 200, 386, 389, 392, 395: return "⛈️"
        case 179, 227, 230, 323, 326, 329, 332, 335, 338, 368, 371: return "❄️"
        default: return "🌤️"
        }
    }

    func fetchNextCalendarEvent(completion: @escaping ([String: Any]?) -> Void) {
        let auth = EKEventStore.authorizationStatus(for: .event)
        let fetchBlock = {
            let now = Date()
            let end = now.addingTimeInterval(24 * 3600)
            let pred = self.eventStore.predicateForEvents(withStart: now, end: end, calendars: nil)
            let events = self.eventStore.events(matching: pred)
                .filter { !$0.isAllDay && $0.endDate > now }
                .sorted { $0.startDate < $1.startDate }
            if let next = events.first {
                DispatchQueue.main.async {
                    completion([
                        "title": next.title ?? "日程",
                        "startUnix": Int(next.startDate.timeIntervalSince1970),
                        "location": next.location ?? "",
                    ])
                }
            } else {
                DispatchQueue.main.async { completion(nil) }
            }
        }

        if auth == .authorized || auth.rawValue == 3 { // .fullAccess == 3 on macOS 14+
            queue.async(execute: fetchBlock)
        } else if auth == .notDetermined {
            if #available(macOS 14.0, *) {
                eventStore.requestFullAccessToEvents { granted, _ in
                    if granted { self.queue.async(execute: fetchBlock) }
                    else { DispatchQueue.main.async { completion(nil) } }
                }
            } else {
                eventStore.requestAccess(to: .event) { granted, _ in
                    if granted { self.queue.async(execute: fetchBlock) }
                    else { DispatchQueue.main.async { completion(nil) } }
                }
            }
        } else {
            completion(nil)
        }
    }
}
