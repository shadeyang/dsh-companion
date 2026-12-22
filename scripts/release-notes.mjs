// Build GitHub Release notes from CHANGELOG.md and the download caveats.
import { readFileSync } from 'node:fs'

const version = process.argv[2]
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  throw Error('Usage: node scripts/release-notes.mjs <version>')
}
const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
const lines = changelog.split('\n')
const heading = new RegExp(`^## ${version.replaceAll('.', '\\.')}(?:\\s|$)`)
const start = lines.findIndex((line) => heading.test(line))
if (start < 0) throw Error(`CHANGELOG.md is missing the ${version} section`)
let end = lines.findIndex((line, index) => index > start && /^## /.test(line))
if (end < 0) end = lines.length
const entry = lines.slice(start, end).join('\n').trim()

const notes = [
  entry,
  '',
  '## 下载前请先阅读 / Read before downloading',
  '',
  '- 适用于 Apple Silicon Mac（arm64）与 macOS 13 或更高版本。需要先安装并登录 DeepSeek Harness 桌面端，本包不包含 DSH。',
  `- 下载 \`DSH-Companion-${version}-arm64.zip\` 和 \`DSH-Companion-${version}-arm64.zip.sha256\`；GitHub 自动生成的 Source code 压缩包只有源码。`,
  `- 校验：在 ZIP 所在目录运行 \`shasum -a 256 -c DSH-Companion-${version}-arm64.zip.sha256\`，显示 \`OK\` 再解压。`,
  '- 当前自动构建使用 ad-hoc 临时签名，未经 Developer ID 签名和 Apple 公证。首次打开可能被 macOS 拦截：确认来源与校验和后，在「系统设置 → 隐私与安全性」选择「仍要打开」。不要关闭 Gatekeeper 或系统完整性保护。',
  '- 首次启动仍需联网下载角色和语音资源，约 330 MB；macOS 15 及以上默认还会下载约 1.83 GB 的自然语音资源。',
  '- 完整说明：[中文](https://github.com/shadeyang/dsh-companion/blob/main/docs/zh-CN/install.md#直接下载-release-版本) · [English](https://github.com/shadeyang/dsh-companion/blob/main/docs/en/install.md#download-a-release)',
  '',
  '- Requires an Apple silicon Mac (arm64), macOS 13 or later and a configured DeepSeek Harness desktop app. DSH is not bundled.',
  '- These automated builds are ad hoc signed and not notarized by Apple. Verify the checksum, then allow the app under System Settings → Privacy & Security → Open Anyway. Keep system protection enabled.',
  '- The first launch still downloads characters and speech assets (about 330 MB, plus about 1.83 GB for the natural voice on macOS 15 and newer).',
  '',
].join('\n')

process.stdout.write(notes)
