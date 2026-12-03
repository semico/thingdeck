import Cocoa
import CoreGraphics

let root = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "../meta-thingdeck"
let pngPath = "\(root)/recipes-graphics/weston-init/files/thingdeck-splash.png"
let bmpPath = "\(root)/recipes-bsp/superbird-logo/files/thingdeck-bootup.bmp"

func drawLogo(in ctx: CGContext, width: CGFloat, height: CGFloat) {
    // Pure black background
    ctx.setFillColor(red: 0, green: 0, blue: 0, alpha: 1.0)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

    NSGraphicsContext.saveGraphicsState()
    let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: false)
    NSGraphicsContext.current = nsCtx

    // Geometric sans-serif with circular dot on 'i' and '.' (Avenir Next / fallback SF Pro)
    let regularFont = NSFont(name: "AvenirNext-Medium", size: 126)
        ?? NSFont.systemFont(ofSize: 126, weight: .medium)
    let boldFont = NSFont(name: "AvenirNext-DemiBold", size: 126)
        ?? NSFont.systemFont(ofSize: 126, weight: .semibold)

    let line1 = NSAttributedString(string: "Thing.", attributes: [
        .font: regularFont,
        .foregroundColor: NSColor.white,
        .kern: -2.5,
    ])
    let line2 = NSAttributedString(string: "Deck", attributes: [
        .font: boldFont,
        .foregroundColor: NSColor.white,
        .kern: -2.5,
    ])

    let s1 = line1.size()
    let s2 = line2.size()
    let blockW = max(s1.width, s2.width)
    // Shift slightly left (~26px) so it looks dead-center in the visible area clear of the right dial
    let startX = (width - 52 - blockW) / 2.0

    // Tight stacked vertical rhythm matching the Car / Thing. reference
    let lineGap: CGFloat = -28
    let totalH = s1.height + s2.height + lineGap
    let baseY = (height - totalH) / 2.0

    // In non-flipped CGContext, y=0 is bottom: draw Deck on bottom, Thing. on top
    line2.draw(at: NSPoint(x: startX, y: baseY))
    line1.draw(at: NSPoint(x: startX, y: baseY + s2.height + lineGap))

    NSGraphicsContext.restoreGraphicsState()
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

drawLogo(in: ctx, width: CGFloat(W), height: CGFloat(H))

guard let cgImg = ctx.makeImage() else { fatalError("image failed") }

let pngRep = NSBitmapImageRep(cgImage: cgImg)
if let pngData = pngRep.representation(using: .png, properties: [:]) {
    try FileManager.default.createDirectory(atPath: (pngPath as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
    try pngData.write(to: URL(fileURLWithPath: pngPath))
    print("Wrote \(pngPath)")
}

let raw = ctx.data!.assumingMemoryBound(to: UInt8.self)
let bw = 480
let bh = 800
let rowBytes = bw * 3
let pixelBytes = rowBytes * bh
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

for dy in stride(from: bh - 1, through: 0, by: -1) {
    for dx in 0..<bw {
        let sx = dy
        let sy = H - 1 - dx
        let offset = (sy * W + sx) * 4
        bmp.append(raw[offset + 2])
        bmp.append(raw[offset + 1])
        bmp.append(raw[offset])
    }
}

try FileManager.default.createDirectory(atPath: (bmpPath as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
try bmp.write(to: URL(fileURLWithPath: bmpPath))
print("Wrote \(bmpPath) (\(bmp.count) bytes)")
