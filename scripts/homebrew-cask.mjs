// Render the Homebrew cask for a published release. The tap repository runs
// this script from the release tag, so the cask always matches the release
// assets and never drifts from the shipped checksum.
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const repo = 'shadeyang/dsh-companion'
const bundle = 'local.dsh-companion.pet'
// Homebrew treats a URL without interpolation as unversioned and then asks
// for `sha256 :no_check`. Interpolating the version keeps the checksum check.
const v = '#{version}'

export function cask(version, sha256) {
  if (!/^\d+\.\d+\.\d+$/.test(version || '')) throw Error('Invalid version')
  if (!/^[a-f0-9]{64}$/.test(sha256 || '')) throw Error('Invalid sha256')
  return `cask "dsh-companion" do
  version "${version}"
  sha256 "${sha256}"

  url "https://github.com/${repo}/releases/download/v${v}/DSH-Companion-${v}-arm64.zip"
  name "DSH Companion"
  desc "Live2D desktop pet client for DeepSeek Harness"
  homepage "https://github.com/${repo}"

  app "DSH Companion.app"

  depends_on macos: :ventura

  caveats <<~EOS
    需要先安装并登录 DeepSeek Harness 桌面端，本 cask 不包含 DSH。
    适用于 Apple Silicon（arm64）与 macOS 13 或更高版本。

    当前构建使用 ad-hoc 临时签名，未经 Developer ID 签名和 Apple 公证。
    首次打开可能被 macOS 拦截：确认来源可靠且校验和一致后，
    在「系统设置 → 隐私与安全性」选择「仍要打开」。

    卸载时加 --zap 会一并删除 ~/.dsh-companion 中的角色、记忆与对话记录。

    Requires the DeepSeek Harness desktop app, which is not bundled.
    Apple silicon (arm64) and macOS 13 or later.

    These builds are ad hoc signed and not notarized by Apple. Verify the
    checksum, then allow the app under System Settings → Privacy & Security →
    Open Anyway. Keep system protection enabled.
  EOS

  zap trash: [
    "~/.dsh-companion",
    "~/Library/Application Support/DSH Companion",
    "~/Library/Preferences/${bundle}.plist",
    "~/Library/Caches/${bundle}",
    "~/Library/Saved Application State/${bundle}.savedState",
  ]
end
`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [version, sha256, output] = process.argv.slice(2)
  const text = cask(version, sha256)
  if (!output) process.stdout.write(text)
  else {
    writeFileSync(output, text)
    console.log('Wrote ' + output)
  }
}
