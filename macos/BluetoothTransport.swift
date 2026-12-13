import Foundation
import IOBluetooth

final class BluetoothTransport: NSObject, IOBluetoothRFCOMMChannelDelegate {
    private let channelID: BluetoothRFCOMMChannelID
    private var rfcommChannel: IOBluetoothRFCOMMChannel?
    private var rxBuffer = Data()
    private var txQueueData = Data()
    private var txInFlight = false

    var onConnected: ((String) -> Void)?
    var onDisconnected: (() -> Void)?
    var onError: ((String) -> Void)?
    var onMessage: ((String) -> Void)?

    private(set) var isConnected = false
    private(set) var deviceName: String = ""
    private(set) var lastError: String = ""
    private(set) var lastActivityAt: Date = Date()

    init(channelID: BluetoothRFCOMMChannelID = 4) {
        self.channelID = channelID
        super.init()
    }

    func connectToPairedCarThing() -> Bool {
        if isConnected { return true }
        lastError = ""
        guard let paired = IOBluetoothDevice.pairedDevices() as? [IOBluetoothDevice], !paired.isEmpty else {
            lastError = "未能读取已配对蓝牙设备列表，请确认「系统设置 → 隐私与安全性 → 蓝牙」中已允许 Thing Deck。"
            return false
        }
        let candidate = paired.first { dev in
            let n = (dev.name ?? "").lowercased()
            return n.contains("thing deck") || n.contains("thingdeck")
        } ?? paired.first { dev in
            let n = (dev.name ?? "").lowercased()
            return n.contains("bridgething") || n.contains("nocturne") || n.contains("car thing") || n.contains("superbird")
        }
        guard let device = candidate else {
            lastError = "未找到名为 Thing Deck / Car Thing / Nocturne 的已配对设备，请先在系统蓝牙设置中配对。"
            return false
        }
        deviceName = device.name ?? device.addressString ?? "Car Thing"

        var ch: IOBluetoothRFCOMMChannel?
        let status = device.openRFCOMMChannelAsync(&ch, withChannelID: channelID, delegate: self)
        if status == kIOReturnSuccess, let opened = ch {
            rfcommChannel = opened
            return true
        }
        lastError = "无法打开到 \(deviceName) 的 RFCOMM 通道 \(channelID)（错误码 0x\(String(status, radix: 16))）。请确认设备已开机且在蓝牙范围内。"
        return false
    }

    func disconnect() {
        rfcommChannel?.close()
        rfcommChannel = nil
        txQueueData.removeAll(keepingCapacity: false)
        txInFlight = false
        if isConnected {
            isConnected = false
            onDisconnected?()
        }
    }

    func sendLine(_ text: String) {
        let payload = Data((text + "\n").utf8)
        let enqueue = {
            guard self.isConnected, let ch = self.rfcommChannel, ch.isOpen() else { return }
            self.txQueueData.append(payload)
            self.pumpTX()
        }
        if Thread.isMainThread {
            enqueue()
        } else {
            DispatchQueue.main.async(execute: enqueue)
        }
    }

    private func pumpTX() {
        guard !txInFlight, isConnected, let ch = rfcommChannel else { return }
        guard !txQueueData.isEmpty else { return }
        guard ch.isOpen() else {
            disconnect()
            return
        }
        let mtu = max(64, min(Int(ch.getMTU()), 512))
        let count = min(mtu, txQueueData.count)
        var chunk = txQueueData.prefix(count)
        txQueueData.removeFirst(count)
        txInFlight = true
        let res: IOReturn = chunk.withUnsafeMutableBytes { rawBuf in
            guard let base = rawBuf.baseAddress else { return kIOReturnError }
            return ch.writeAsync(base, length: UInt16(count), refcon: nil)
        }
        if res != kIOReturnSuccess {
            txInFlight = false
            disconnect()
        }
    }

    func rfcommChannelWriteComplete(_ rfcommChannel: IOBluetoothRFCOMMChannel!, refcon: UnsafeMutableRawPointer!, status error: IOReturn) {
        DispatchQueue.main.async {
            self.txInFlight = false
            if error != kIOReturnSuccess {
                self.disconnect()
                return
            }
            self.pumpTX()
        }
    }

    // MARK: - IOBluetoothRFCOMMChannelDelegate

    func rfcommChannelOpenComplete(_ rfcommChannel: IOBluetoothRFCOMMChannel!, status error: IOReturn) {
        DispatchQueue.main.async {
            if error == kIOReturnSuccess {
                self.isConnected = true
                self.lastActivityAt = Date()
                self.onConnected?(self.deviceName)
            } else {
                self.isConnected = false
                self.rfcommChannel = nil
                self.lastError = "蓝牙 RFCOMM 握手失败（0x\(String(error, radix: 16))）。如果在系统设置里看到旧设备名，请忽略后重新配对 Thing Deck。"
                self.onError?(self.lastError)
                self.onDisconnected?()
            }
        }
    }

    func rfcommChannelClosed(_ rfcommChannel: IOBluetoothRFCOMMChannel!) {
        DispatchQueue.main.async {
            self.isConnected = false
            self.rfcommChannel = nil
            self.onDisconnected?()
        }
    }

    func rfcommChannelData(_ rfcommChannel: IOBluetoothRFCOMMChannel!, data dataPointer: UnsafeMutableRawPointer!, length dataLength: Int) {
        DispatchQueue.main.async { self.lastActivityAt = Date() }
        let chunk = Data(bytes: dataPointer, count: dataLength)
        rxBuffer.append(chunk)
        while let newlineRange = rxBuffer.range(of: Data([0x0A])) {
            let lineData = rxBuffer.subdata(in: 0..<newlineRange.lowerBound)
            rxBuffer.removeSubrange(0..<newlineRange.upperBound)
            if let line = String(data: lineData, encoding: .utf8), !line.isEmpty {
                DispatchQueue.main.async {
                    self.onMessage?(line)
                }
            }
        }
    }
}
