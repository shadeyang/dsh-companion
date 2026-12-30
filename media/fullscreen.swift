import CoreGraphics
import Foundation

// Inspect geometry only. No screen capture, titles, application names or input events.
func displayCovered() -> Bool {
    var count: UInt32 = 0
    guard CGGetActiveDisplayList(0, nil, &count) == .success, count > 0 else { return false }
    var displays = [CGDirectDisplayID](repeating: 0, count: Int(count))
    guard CGGetActiveDisplayList(count, &displays, &count) == .success,
          let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                   kCGNullWindowID) as? [[String: Any]]
    else { return false }
    let screens = displays.prefix(Int(count)).map { CGDisplayBounds($0).insetBy(dx: 1, dy: 1) }
    return windows.contains { window in
        guard window[kCGWindowLayer as String] as? Int == 0,
              (window[kCGWindowAlpha as String] as? Double ?? 1) > 0,
              let bounds = window[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary)
        else { return false }
        return screens.contains { rect.contains($0) }
    }
}

print(displayCovered() ? "1" : "0")
