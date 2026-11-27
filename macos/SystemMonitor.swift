import Foundation
import Darwin
import IOKit.ps

struct SystemStatsSample {
    let cpu: Double
    let memPct: Double
    let memUsedGb: Double
    let memTotalGb: Double
    let netUpKbps: Double
    let netDownKbps: Double
    let batteryPct: Int
    let batteryCharging: Bool
}

final class SystemMonitor {
    private var prevUser: UInt64 = 0
    private var prevSystem: UInt64 = 0
    private var prevIdle: UInt64 = 0
    private var prevNice: UInt64 = 0
    private var hasPrevCPU = false

    private var prevRx: UInt64 = 0
    private var prevTx: UInt64 = 0
    private var prevNetTime: TimeInterval = 0

    func sample() -> SystemStatsSample {
        let cpu = sampleCPU()
        let (usedGb, totalGb, pct) = sampleMemory()
        let (upKbps, downKbps) = sampleNetwork()
        let (batPct, charging) = sampleBattery()
        return SystemStatsSample(
            cpu: cpu,
            memPct: pct,
            memUsedGb: usedGb,
            memTotalGb: totalGb,
            netUpKbps: upKbps,
            netDownKbps: downKbps,
            batteryPct: batPct,
            batteryCharging: charging
        )
    }

    private func sampleCPU() -> Double {
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info_data_t>.stride / MemoryLayout<integer_t>.stride)
        var info = host_cpu_load_info_data_t()
        let kr = withUnsafeMutablePointer(to: &info) { ptr -> kern_return_t in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { intPtr in
                host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, intPtr, &count)
            }
        }
        guard kr == KERN_SUCCESS else { return 0 }

        let user = UInt64(info.cpu_ticks.0)
        let system = UInt64(info.cpu_ticks.1)
        let idle = UInt64(info.cpu_ticks.2)
        let nice = UInt64(info.cpu_ticks.3)

        defer {
            prevUser = user
            prevSystem = system
            prevIdle = idle
            prevNice = nice
            hasPrevCPU = true
        }

        guard hasPrevCPU else { return 0 }
        let dUser = user &- prevUser
        let dSys = system &- prevSystem
        let dIdle = idle &- prevIdle
        let dNice = nice &- prevNice
        let total = dUser + dSys + dIdle + dNice
        guard total > 0 else { return 0 }
        let busy = Double(dUser + dSys + dNice)
        return min(100.0, max(0.0, (busy / Double(total)) * 100.0))
    }

    private func sampleMemory() -> (Double, Double, Double) {
        let totalBytes = Double(ProcessInfo.processInfo.physicalMemory)
        let totalGb = totalBytes / 1_073_741_824.0

        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64_data_t>.stride / MemoryLayout<integer_t>.stride)
        var vm = vm_statistics64_data_t()
        let kr = withUnsafeMutablePointer(to: &vm) { ptr -> kern_return_t in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { intPtr in
                host_statistics64(mach_host_self(), HOST_VM_INFO64, intPtr, &count)
            }
        }
        guard kr == KERN_SUCCESS else { return (0, totalGb, 0) }

        let pageSize = Double(vm_kernel_page_size)
        let usedBytes = Double(vm.active_count + vm.wire_count + vm.compressor_page_count) * pageSize
        let usedGb = usedBytes / 1_073_741_824.0
        let pct = totalBytes > 0 ? min(100.0, max(0.0, (usedBytes / totalBytes) * 100.0)) : 0
        return (usedGb, totalGb, pct)
    }

    private func sampleNetwork() -> (Double, Double) {
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return (0, 0) }
        defer { freeifaddrs(ifaddr) }

        var rx: UInt64 = 0
        var tx: UInt64 = 0
        var ptr: UnsafeMutablePointer<ifaddrs>? = first
        while let cur = ptr {
            let flags = Int32(cur.pointee.ifa_flags)
            if (flags & IFF_UP) != 0 && (flags & IFF_LOOPBACK) == 0,
               let addr = cur.pointee.ifa_addr,
               addr.pointee.sa_family == UInt8(AF_LINK),
               let namePtr = cur.pointee.ifa_name {
                let name = String(cString: namePtr)
                if name.hasPrefix("en") || name.hasPrefix("utun") {
                    if let data = cur.pointee.ifa_data?.assumingMemoryBound(to: if_data.self) {
                        rx &+= UInt64(data.pointee.ifi_ibytes)
                        tx &+= UInt64(data.pointee.ifi_obytes)
                    }
                }
            }
            ptr = cur.pointee.ifa_next
        }

        let now = Date().timeIntervalSince1970
        defer {
            prevRx = rx
            prevTx = tx
            prevNetTime = now
        }
        guard prevNetTime > 0, now > prevNetTime else { return (0, 0) }
        let dt = now - prevNetTime
        let downKbps = Double(rx &- prevRx) / 1024.0 / dt
        let upKbps = Double(tx &- prevTx) / 1024.0 / dt
        return (max(0, upKbps), max(0, downKbps))
    }

    private func sampleBattery() -> (Int, Bool) {
        guard let snap = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let list = IOPSCopyPowerSourcesList(snap)?.takeRetainedValue() as? [CFTypeRef] else {
            return (-1, false)
        }
        for ps in list {
            guard let desc = IOPSGetPowerSourceDescription(snap, ps)?.takeUnretainedValue() as? [String: Any] else {
                continue
            }
            if let cap = desc[kIOPSCurrentCapacityKey as String] as? Int {
                let charging = (desc[kIOPSIsChargingKey as String] as? Bool) ?? false
                return (cap, charging)
            }
        }
        return (-1, false)
    }
}
