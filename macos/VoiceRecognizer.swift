import Foundation
import Speech

final class VoiceRecognizer {
    static let shared = VoiceRecognizer()
    private init() {}

    func transcribe(wavData: Data, localeIdentifier: String, completion: @escaping (Result<String, Error>) -> Void) {
        let status = SFSpeechRecognizer.authorizationStatus()
        if status == .notDetermined {
            SFSpeechRecognizer.requestAuthorization { newStatus in
                if newStatus == .authorized {
                    self.runRecognition(wavData: wavData, localeIdentifier: localeIdentifier, completion: completion)
                } else {
                    completion(.failure(self.makeError("请在 macOS 系统设置 → 隐私与安全性 → 语音识别中允许 Thing Deck")))
                }
            }
            return
        }
        guard status == .authorized else {
            completion(.failure(makeError("未授予语音识别权限（系统设置 → 隐私与安全性 → 语音识别）")))
            return
        }
        runRecognition(wavData: wavData, localeIdentifier: localeIdentifier, completion: completion)
    }

    private func runRecognition(wavData: Data, localeIdentifier: String, completion: @escaping (Result<String, Error>) -> Void) {
        let locId = localeIdentifier.isEmpty ? "zh-CN" : localeIdentifier
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locId)) ?? SFSpeechRecognizer() else {
            completion(.failure(makeError("当前语言不支持语音识别: \(locId)")))
            return
        }
        guard recognizer.isAvailable else {
            completion(.failure(makeError("macOS 语音识别服务暂不可用")))
            return
        }

        let tmpURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("thingdeck-voice-\(UUID().uuidString).wav")
        do {
            try wavData.write(to: tmpURL)
        } catch {
            completion(.failure(error))
            return
        }

        let req = SFSpeechURLRecognitionRequest(url: tmpURL)
        req.shouldReportPartialResults = false
        if #available(macOS 13.0, *) {
            req.addsPunctuation = true
        }
        if recognizer.supportsOnDeviceRecognition {
            req.requiresOnDeviceRecognition = true
        }

        var finished = false
        let lock = NSLock()
        let finish: (Result<String, Error>) -> Void = { result in
            lock.lock()
            if finished {
                lock.unlock()
                return
            }
            finished = true
            lock.unlock()
            try? FileManager.default.removeItem(at: tmpURL)
            completion(result)
        }

        let task = recognizer.recognitionTask(with: req) { result, error in
            if let error = error {
                finish(.failure(error))
                return
            }
            if let result = result, result.isFinal {
                let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
                if text.isEmpty {
                    finish(.failure(self.makeError("未识别到有效语音")))
                } else {
                    finish(.success(text))
                }
            }
        }

        DispatchQueue.global().asyncAfter(deadline: .now() + 20.0) {
            lock.lock()
            let done = finished
            lock.unlock()
            if !done {
                task.cancel()
                finish(.failure(self.makeError("语音识别超时")))
            }
        }
    }

    private func makeError(_ msg: String) -> NSError {
        NSError(domain: "ThingDeckVoice", code: 1, userInfo: [NSLocalizedDescriptionKey: msg])
    }
}
