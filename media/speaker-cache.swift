// Only the locally signed build ships this helper. Keep its code independent of
// the app version: macOS can partition file-keychain items by executable hash.
import CryptoKit
import Foundation
import LocalAuthentication
import Security

func companionParent() -> Bool {
    let pid = getppid()
    let attrs = [kSecGuestAttributePid: pid] as CFDictionary
    var parent: SecCode?
    var requirement: SecRequirement?
    let rule = "identifier \"local.dsh-companion.pet\" and certificate leaf = H\"@IDENTITY@\""
    guard pid > 1,
          SecRequirementCreateWithString(rule as CFString, [], &requirement) == errSecSuccess,
          let requirement,
          SecCodeCopyGuestWithAttributes(nil, attrs, [], &parent) == errSecSuccess,
          let parent, SecCodeCheckValidity(parent, [], requirement) == errSecSuccess
    else { return false }
    return getppid() == pid
}

// This key only protects a disposable cache. Never read or change Electron's
// Safe Storage item. If access needs UI, use the original voiceprint path.
func cacheKey(create: Bool) -> SymmetricKey? {
    let context = LAContext()
    context.interactionNotAllowed = true
    let item: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "DSH Companion Voice Cache",
        kSecAttrAccount: "voice-cache-v1",
        kSecUseAuthenticationContext: context,
    ]
    var query = item
    query[kSecReturnData] = true
    var value: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &value)
    if status == errSecSuccess, let bytes = value as? Data, bytes.count == 32 {
        return SymmetricKey(data: bytes)
    }
    guard create, status == errSecItemNotFound else { return nil }
    let key = SymmetricKey(size: .bits256)
    var entry = item
    entry[kSecValueData] = key.withUnsafeBytes { Data($0) }
    guard SecItemAdd(entry as CFDictionary, nil) == errSecSuccess else { return nil }
    return key
}

func processCache() throws -> Data? {
    guard companionParent(), CommandLine.arguments.count == 2 else { return nil }
    let op = CommandLine.arguments[1]
    guard op == "open" || op == "seal" else { return nil }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard input.count > 32, input.count <= 8_000_000,
          let key = cacheKey(create: op == "seal") else { return nil }
    let context = input.prefix(32)
    let payload = input.dropFirst(32)
    if op == "seal" {
        return try AES.GCM.seal(payload, using: key, authenticating: context).combined
    }
    let box = try AES.GCM.SealedBox(combined: payload)
    return try AES.GCM.open(box, using: key, authenticating: context)
}

guard let output = try? processCache() else { exit(1) }
FileHandle.standardOutput.write(output)
