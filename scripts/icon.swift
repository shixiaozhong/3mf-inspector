// Draws the app icon, a 1024×1024 PNG: a printed cube (its layers on its sides) and a magnifying
// glass over it, on a rounded square that follows the macOS icon grid.
// Run: swift scripts/icon.swift resources/icon.png
import AppKit

let size = 1024.0
let output = CommandLine.arguments.dropFirst().first ?? "icon.png"
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: Int(size), height: Int(size), bitsPerComponent: 8, bytesPerRow: 0,
                    space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!

func color(_ hex: UInt32, _ alpha: Double = 1) -> CGColor {
    CGColor(srgbRed: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255,
            blue: Double(hex & 0xff) / 255, alpha: alpha)
}

func polygon(_ points: [CGPoint]) -> CGPath {
    let path = CGMutablePath()
    path.addLines(between: points)
    path.closeSubpath()
    return path
}

// Background: 824 pt square with a 185 pt corner radius, a soft shadow and a diagonal gradient.
let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
let tilePath = CGPath(roundedRect: tile, cornerWidth: 185, cornerHeight: 185, transform: nil)
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: color(0x000000, 0.35))
ctx.addPath(tilePath)
ctx.setFillColor(color(0x164e63))
ctx.fillPath()
ctx.restoreGState()
ctx.saveGState()
ctx.addPath(tilePath)
ctx.clip()
let background = CGGradient(colorsSpace: space, colors: [color(0x0e7490), color(0x123e52)] as CFArray,
                            locations: [0, 1])!
ctx.drawLinearGradient(background, start: CGPoint(x: 100, y: 924), end: CGPoint(x: 924, y: 100), options: [])
ctx.restoreGState()

// The cube, seen from above at the isometric angle: its front top corner at (cx, cy), edges `s` long.
let cx = 455.0, cy = 560.0, s = 235.0
let dx = s * cos(.pi / 6), dy = s * 0.5
func p(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x, y: y) }
let top = polygon([p(cx, cy), p(cx + dx, cy + dy), p(cx, cy + 2 * dy), p(cx - dx, cy + dy)])
let left = polygon([p(cx, cy), p(cx - dx, cy + dy), p(cx - dx, cy + dy - s), p(cx, cy - s)])
let right = polygon([p(cx, cy), p(cx, cy - s), p(cx + dx, cy + dy - s), p(cx + dx, cy + dy)])

ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -14), blur: 30, color: color(0x000000, 0.35))
ctx.addPath(polygon([p(cx, cy - s), p(cx + dx, cy + dy - s), p(cx + dx, cy + dy), p(cx, cy + 2 * dy),
                     p(cx - dx, cy + dy), p(cx - dx, cy + dy - s)]))
ctx.setFillColor(color(0xffffff))
ctx.fillPath()
ctx.restoreGState()
for (face, fill) in [(top, color(0xffffff)), (left, color(0xd3e6ee)), (right, color(0xa6c8d6))] {
    ctx.addPath(face)
    ctx.setFillColor(fill)
    ctx.fillPath()
}

// The printed layers: lines along the two sides, parallel to their bottom edges.
ctx.setLineWidth(5)
ctx.setLineCap(.round)
let layers = 7
for i in 1..<layers {
    let y = cy - s * Double(i) / Double(layers)
    ctx.move(to: p(cx - dx + 14, y + dy - 7))
    ctx.addLine(to: p(cx - 4, y + 2))
    ctx.setStrokeColor(color(0x7fa9bb, 0.75))
    ctx.strokePath()
    ctx.move(to: p(cx + 4, y + 2))
    ctx.addLine(to: p(cx + dx - 14, y + dy - 7))
    ctx.setStrokeColor(color(0x6f97a8, 0.75))
    ctx.strokePath()
}
// The cube's edges, light so it reads as one solid.
ctx.setLineJoin(.round)
ctx.setLineWidth(8)
ctx.setStrokeColor(color(0xffffff, 0.9))
for face in [top, left, right] {
    ctx.addPath(face)
    ctx.strokePath()
}

// The magnifying glass over the cube's front corner: a tinted lens in a white ring, and a handle.
let lens = p(630, 380), radius = 150.0
let handleEnd = p(lens.x + 300 * cos(-.pi / 4), lens.y + 300 * sin(-.pi / 4))
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: color(0x000000, 0.4))
ctx.move(to: p(lens.x + radius * cos(-.pi / 4), lens.y + radius * sin(-.pi / 4)))
ctx.addLine(to: handleEnd)
ctx.setLineWidth(64)
ctx.setLineCap(.round)
ctx.setStrokeColor(color(0xf59e0b))
ctx.strokePath()
ctx.restoreGState()
let lensRect = CGRect(x: lens.x - radius, y: lens.y - radius, width: 2 * radius, height: 2 * radius)
ctx.addEllipse(in: lensRect)
ctx.setFillColor(color(0xe0f2fe, 0.28))
ctx.fillPath()
// A glint on the glass.
ctx.addArc(center: lens, radius: radius - 52, startAngle: .pi * 0.6, endAngle: .pi * 0.95, clockwise: false)
ctx.setLineWidth(16)
ctx.setLineCap(.round)
ctx.setStrokeColor(color(0xffffff, 0.7))
ctx.strokePath()
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -8), blur: 18, color: color(0x000000, 0.35))
ctx.addEllipse(in: lensRect)
ctx.setLineWidth(38)
ctx.setStrokeColor(color(0xffffff))
ctx.strokePath()
ctx.restoreGState()

let image = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: image)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: output))
