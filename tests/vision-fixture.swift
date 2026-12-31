// Synthetic terminal pixels for the local Vision smoke test.
import AppKit
let random = CommandLine.arguments.contains("--random")
let size = random ? NSSize(width: 164, height: 32) : NSSize(width: 940, height: 244)
let image = NSImage(size: size)
image.lockFocus()
NSColor.black.setFill()
NSRect(origin: .zero, size: size).fill()
let lines = random ? [String(UUID().uuidString.prefix(10))] :
    ["连接失败 ECONNREFUSED", "Error code 73529", "PRIVATE DEMO 8426"]
for (i, line) in lines.enumerated() {
    let point = random ? NSPoint(x: 6, y: 5) : NSPoint(x: 25, y: 165 - 68 * i)
    (line as NSString).draw(at: point, withAttributes: [
        .foregroundColor: NSColor.white, .font: NSFont.systemFont(ofSize: random ? 18 : 42)
    ])
}
image.unlockFocus()
let rep = NSBitmapImageRep(data: image.tiffRepresentation!)!
FileHandle.standardOutput.write(rep.representation(using: .png, properties: [:])!)
