import Foundation
import IOBluetooth

final class BluetoothTransport: NSObject, IOBluetoothRFCOMMChannelDelegate {
    private let channelID: BluetoothRFCOMMChannelID
    private var rfcommChannel: IOBluetoothRFCOMMChannel?
    private var rxBuffer = Data()

    var onConnected: ((String) -> Void)?
    var onDisconnected: (() -> Void)?
    var onMessage: ((String) -> Void)?

    private(set) var isConnected = false
    private(set) var deviceName: String = ""

    init(channelID: BluetoothRFCOMMChannelID = 4) {
        self.channelID = channelID
        super.init()
    }

    func connectToPairedCarThing() -> Bool {
        if isConnected { return true }
        guard let paired = IOBluetoothDevice.pairedDevices() as? [IOBluetoothDevice] else {
            return false
        }
        let candidate = paired.first { dev in
            let n = (dev.name ?? "").lowercased()
            return n.contains("thingdeck") || n.contains("bridgething") || n.contains("nocturne") || n.contains("car thing") || n.contains("superbird")
        }
        guard let device = candidate else { return false }
        deviceName = device.name ?? device.addressString ?? "Car Thing"

        var ch: IOBluetoothRFCOMMChannel?
        let status = device.openRFCOMMChannelAsync(&ch, withChannelID: channelID, delegate: self)
        if status == kIOReturnSuccess, let opened = ch {
            rfcommChannel = opened
            return true
        }
        return false
    }

    func disconnect() {
        rfcommChannel?.close()
        rfcommChannel = nil
        if isConnected {
            isConnected = false
            onDisconnected?()
        }
    }

    func sendLine(_ text: String) {
        guard isConnected, let ch = rfcommChannel else { return }
        var data = Data((text + "\n").utf8)
        let len = data.count
        data.withUnsafeMutableBytes { rawBuf in
            if let base = rawBuf.baseAddress {
                _ = ch.writeSync(base, length: UInt16(min(len, Int(UInt16.max))))
            }
        }
    }

    // MARK: - IOBluetoothRFCOMMChannelDelegate

    func rfcommChannelOpenComplete(_ rfcommChannel: IOBluetoothRFCOMMChannel!, status error: IOReturn) {
        DispatchQueue.main.async {
            if error == kIOReturnSuccess {
                self.isConnected = true
                self.onConnected?(self.deviceName)
            } else {
                self.isConnected = false
                self.rfcommChannel = nil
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
