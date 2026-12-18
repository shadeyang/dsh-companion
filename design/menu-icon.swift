// Native 18-point menu bar template. Draw each resolution on its own pixel grid.
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

func png(_ name: String, width: Int, height: Int, draw: (CGContext) -> Void) {
    let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.translateBy(x: 0, y: CGFloat(height))
    context.scaleBy(x: 1, y: -1)
    draw(context)
    let url = URL(fileURLWithPath: name)
    let target = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(target, context.makeImage()!, nil)
    precondition(CGImageDestinationFinalize(target))
}

// One silhouette, with the two pixels of light from the companion's visor.
func mark(_ c: CGContext, ink: CGFloat) {
    c.beginPath()
    c.move(to: CGPoint(x: 1, y: 9.8))
    c.addLine(to: CGPoint(x: 1, y: 3.3))
    c.addCurve(to: CGPoint(x: 2.8, y: 2.45), control1: CGPoint(x: 1, y: 2.12), control2: CGPoint(x: 1.87, y: 1.84))
    c.addLine(to: CGPoint(x: 6, y: 4.5))
    c.addCurve(to: CGPoint(x: 12, y: 4.5), control1: CGPoint(x: 7.6, y: 4.13), control2: CGPoint(x: 10.4, y: 4.13))
    c.addLine(to: CGPoint(x: 15.2, y: 2.45))
    c.addCurve(to: CGPoint(x: 17, y: 3.3), control1: CGPoint(x: 16.13, y: 1.84), control2: CGPoint(x: 17, y: 2.12))
    c.addLine(to: CGPoint(x: 17, y: 9.8))
    c.addCurve(to: CGPoint(x: 9, y: 16), control1: CGPoint(x: 17, y: 14.1), control2: CGPoint(x: 14.1, y: 16))
    c.addCurve(to: CGPoint(x: 1, y: 9.8), control1: CGPoint(x: 3.9, y: 16), control2: CGPoint(x: 1, y: 14.1))
    c.closePath()
    for x in [5, 11] {
        c.addPath(CGPath(roundedRect: CGRect(x: x, y: 8, width: 2, height: 4),
                         cornerWidth: 1, cornerHeight: 1, transform: nil))
    }
    c.setFillColor(gray: ink, alpha: 1)
    c.fillPath(using: .evenOdd)
}

for scale in [1, 2] {
    let suffix = scale == 2 ? "@2x" : ""
    png("desktop/resources/tray-icon\(suffix).png", width: 18 * scale, height: 18 * scale) { c in
        c.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
        mark(c, ink: 0)
    }
}
if CommandLine.arguments.count > 1 {
    png(CommandLine.arguments[1], width: 480, height: 176) { c in
        for (x, light) in [(0, true), (240, false)] {
            c.saveGState()
            c.translateBy(x: CGFloat(x), y: 0)
            c.setFillColor(gray: light ? 0.946 : 0.135, alpha: 1)
            c.fill(CGRect(x: 0, y: 0, width: 240, height: 176))
            c.translateBy(x: 36, y: 70)
            c.scaleBy(x: 2, y: 2)
            mark(c, ink: light ? 0.08 : 0.98)
            c.translateBy(x: 36, y: -18)
            c.scaleBy(x: 3, y: 3)
            mark(c, ink: light ? 0.08 : 0.98)
            c.restoreGState()
        }
    }
}
