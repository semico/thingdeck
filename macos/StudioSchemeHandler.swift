import Foundation
import WebKit

final class StudioSchemeHandler: NSObject, WKURLSchemeHandler {
    typealias ProxyFetcher = (
        _ method: String,
        _ path: String,
        _ contentType: String,
        _ body: Data?,
        _ completion: @escaping (_ status: Int, _ contentType: String, _ data: Data) -> Void
    ) -> Void

    private let proxyFetcher: ProxyFetcher
    private var cancelledTasks = Set<ObjectIdentifier>()

    init(proxyFetcher: @escaping ProxyFetcher) {
        self.proxyFetcher = proxyFetcher
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let taskKey = ObjectIdentifier(urlSchemeTask)
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "ThingDeckScheme", code: 400))
            return
        }

        var path = url.path.isEmpty ? "/studio" : url.path
        if let q = url.query, !q.isEmpty {
            path += "?\(q)"
        }

        // Tunnel /api/* and /plugins/* over Bluetooth RFCOMM
        if url.path.hasPrefix("/api/") || url.path.hasPrefix("/plugins/") {
            let method = urlSchemeTask.request.httpMethod ?? "GET"
            let ct = urlSchemeTask.request.value(forHTTPHeaderField: "Content-Type") ?? ""
            var body = urlSchemeTask.request.httpBody
            if body == nil, let stream = urlSchemeTask.request.httpBodyStream {
                body = readStream(stream)
            }
            proxyFetcher(method, path, ct, body) { [weak self] status, respCT, respData in
                DispatchQueue.main.async {
                    guard let self, !self.cancelledTasks.contains(taskKey) else { return }
                    let headers: [String: String] = [
                        "Content-Type": respCT.isEmpty ? "application/json" : respCT,
                        "Content-Length": "\(respData.count)",
                        "Access-Control-Allow-Origin": "*",
                        "Cache-Control": "no-store",
                    ]
                    if let resp = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) {
                        urlSchemeTask.didReceive(resp)
                        urlSchemeTask.didReceive(respData)
                        urlSchemeTask.didFinish()
                    } else {
                        urlSchemeTask.didFailWithError(NSError(domain: "ThingDeckScheme", code: 500))
                    }
                }
            }
            return
        }

        // Serve static Studio bundle directly from ThingDeck.app/Contents/Resources/web
        guard let webRoot = Bundle.main.resourceURL?.appendingPathComponent("web") else {
            urlSchemeTask.didFailWithError(NSError(domain: "ThingDeckScheme", code: 404))
            return
        }
        let relPath = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        var fileURL = webRoot.appendingPathComponent(relPath)
        var isDir: ObjCBool = false
        if relPath.isEmpty || !FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDir) || isDir.boolValue {
            fileURL = webRoot.appendingPathComponent("index.html")
        }

        guard var data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(NSError(domain: "ThingDeckScheme", code: 404))
            return
        }

        // Inline Vite's CSS & JS bundle directly into index.html for custom scheme `thingdeck://`
        // so WebKit never hits opaque-origin ES module CORS restrictions.
        if fileURL.lastPathComponent == "index.html", var html = String(data: data, encoding: .utf8) {
            if let regex = try? NSRegularExpression(pattern: #"<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>"#),
               let m = regex.firstMatch(in: html, range: NSRange(html.startIndex..., in: html)),
               let hrefRange = Range(m.range(at: 1), in: html),
               let fullRange = Range(m.range, in: html) {
                let cssRel = String(html[hrefRange]).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                if let cssStr = try? String(contentsOf: webRoot.appendingPathComponent(cssRel), encoding: .utf8) {
                    html.replaceSubrange(fullRange, with: "<style>\n\(cssStr)\n</style>")
                }
            }
            if let regex = try? NSRegularExpression(pattern: #"<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*></script>"#),
               let m = regex.firstMatch(in: html, range: NSRange(html.startIndex..., in: html)),
               let srcRange = Range(m.range(at: 1), in: html),
               let fullRange = Range(m.range, in: html) {
                let jsRel = String(html[srcRange]).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                if let jsStr = try? String(contentsOf: webRoot.appendingPathComponent(jsRel), encoding: .utf8) {
                    let safeJS = jsStr.replacingOccurrences(of: "</script>", with: "<\\/script>")
                    html.replaceSubrange(fullRange, with: "<script type=\"module\">\n\(safeJS)\n</script>")
                }
            }
            data = Data(html.utf8)
        }

        let mime = mimeType(for: fileURL.pathExtension)
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
        ]
        if let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            urlSchemeTask.didReceive(resp)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } else {
            urlSchemeTask.didFailWithError(NSError(domain: "ThingDeckScheme", code: 500))
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        cancelledTasks.insert(ObjectIdentifier(urlSchemeTask))
    }

    private func readStream(_ stream: InputStream) -> Data {
        stream.open()
        defer { stream.close() }
        var data = Data()
        let bufSize = 16384
        let buf = UnsafeMutablePointer<UInt8>.allocate(capacity: bufSize)
        defer { buf.deallocate() }
        while stream.hasBytesAvailable {
            let n = stream.read(buf, maxLength: bufSize)
            if n <= 0 { break }
            data.append(buf, count: n)
        }
        return data
    }

    private func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "webp": return "image/webp"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        case "ico": return "image/x-icon"
        default: return "application/octet-stream"
        }
    }
}
