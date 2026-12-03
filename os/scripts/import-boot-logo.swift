import Cocoa
import CoreGraphics

guard CommandLine.arguments.count > 1 else {
    fatalError("Usage: swift import-boot-logo.swift <source-image-path> [meta-thingdeck-dir]")
}
let srcPath = CommandLine.arguments[1]
let root = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "../meta-thingdeck"
let pngPath = "\(root)/recipes-graphics/weston-init/files/thingdeck-splash.png"
let bmpPath = "\(root)/recipes-bsp/superbird-logo/files/thingdeck-bootup.bmp"

guard let nsImg = NSImage(contentsOfFile: srcPath),
      let srcCG = nsImg.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fatalError("Failed to load source image at \(srcPath)")
}

let W = 800
let H = 480
let colorSpace = CGColorSpaceCreateDeviceRGB()
guard let ctx = CGContext(
    data: nil,
    width: W,
    height: H,
    bitsPerComponent: 8,
    bytesPerRow: W * 4,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else { fatalError("context failed") }

// Fill pure black background
ctx.setFillColor(red: 0, green: 0, blue: 0, alpha: 1.0)
ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))

// Aspect-fit draw centered
let sw = CGFloat(srcCG.width)
let sh = CGFloat(srcCG.height)
let scale = min(CGFloat(W) / sw, CGFloat(H) / sh)
let dw = sw * scale
let dh = sh * scale
let dx = (CGFloat(W) - dw) / 2.0
let dy = (CGFloat(H) - dh) / 2.0
ctx.interpolationQuality = .high
ctx.draw(srcCG, in: CGRect(x: dx, y: dy, width: dw, height: dh))

guard let outCG = ctx.makeImage() else { fatalError("out image failed") }

// Save 800x480 PNG
let pngRep = NSBitmapImageRep(cgImage: outCG)
if let pngData = pngRep.representation(using: .png, properties: [:]) {
    try pngData.write(to: URL(fileURLWithPath: pngPath))
    print("Wrote \(pngPath) (\(W)x\(H))")
}

// Export 480x800 24-bit uncompressed BMP rotated 90° clockwise
let raw = ctx.data!.assumingMemoryBound(to: UInt8.self)
let bw = 480
let bh = 800
let pixelBytes = bw * 3 * bh
let fileSize = 54 + pixelBytes

var bmp = Data(capacity: fileSize)
func appendU16(_ v: UInt16) { var le = v.littleEndian; bmp.append(Data(bytes: &le, count: 2)) }
func appendU32(_ v: UInt32) { var le = v.littleEndian; bmp.append(Data(bytes: &le, count: 4)) }

bmp.append(contentsOf: [0x42, 0x4D])
appendU32(UInt32(fileSize))
appendU16(0); appendU16(0)
appendU32(54)

appendU32(40)
appendU32(UInt32(bw))
appendU32(UInt32(bh))
appendU16(1)
appendU16(24)
appendU32(0)
appendU32(UInt32(pixelBytes))
appendU32(2835); appendU32(2835)
appendU32(0); appendU32(0)

for py in stride(from: bh - 1, through: 0, by: -1) {
    for px in 0..<bw {
        let sx = py
        let sy = H - 1 - px
        let offset = (sy * W + sx) * 4
        bmp.append(raw[offset + 2])
        bmp.append(raw[offset + 1])
        bmp.append(raw[offset])
    }
}

try bmp.write(to: URL(fileURLWithPath: bmpPath))
print("Wrote \(bmpPath) (\(bmp.count) bytes)")
