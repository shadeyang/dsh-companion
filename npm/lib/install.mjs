// Install DSH Companion from its GitHub Release. This package carries no
// application payload: it downloads the published arm64 archive, verifies the
// published checksum and places the app in an Applications folder.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export const repo = 'shadeyang/dsh-companion'
export const app = 'DSH Companion.app'
const agent = 'dsh-companion-installer'

export function unsupported(reason) {
  return Error(reason)
}

export function assertHost() {
  if (process.platform !== 'darwin') throw unsupported('DSH Companion 只支持 macOS。')
  if (process.arch !== 'arm64') throw unsupported('DSH Companion 只支持 Apple Silicon（arm64）。')
}

export function releaseUrl(version, file) {
  return `https://github.com/${repo}/releases/download/v${version}/${file}`
}

export async function latestVersion() {
  const headers = { 'user-agent': agent, accept: 'application/vnd.github+json' }
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  if (token) headers.authorization = 'Bearer ' + token
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers,
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw Error('无法查询最新版本，HTTP ' + response.status)
  const data = await response.json()
  const version = String(data.tag_name || '').replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('无法解析最新版本号。')
  return version
}

export async function download(url, target) {
  const headers = { 'user-agent': agent }
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  if (token) headers.authorization = 'Bearer ' + token
  const response = await fetch(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(30 * 60 * 1000),
  })
  if (!response.ok) throw Error('下载失败 ' + url + '，HTTP ' + response.status)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(target))
  return target
}

export function digest(path) {
  const hash = createHash('sha256')
  hash.update(readFileSync(path))
  return hash.digest('hex')
}

export function extract(archive, destination) {
  // ditto keeps the symlinks and permissions the signed archive relies on.
  execFileSync('/usr/bin/ditto', ['-x', '-k', archive, destination], { stdio: 'inherit' })
}

export function applicationsDir(preferred) {
  if (preferred) return preferred
  const system = '/Applications'
  try {
    mkdirSync(system, { recursive: true })
    const probe = join(system, '.dsh-companion-write-test')
    writeFileSync(probe, '')
    rmSync(probe, { force: true })
    return system
  } catch {
    const home = join(homedir(), 'Applications')
    mkdirSync(home, { recursive: true })
    return home
  }
}

export function installedVersion(target) {
  const plist = join(target, app, 'Contents', 'Info.plist')
  if (!existsSync(plist)) return ''
  // Electron writes an XML property list, so read it without shelling out.
  const match = readFileSync(plist, 'utf8').match(
    /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]*)<\/string>/,
  )
  if (match) return match[1].trim()
  try {
    return execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', plist], {
      encoding: 'utf8',
    }).trim()
  } catch {
    return ''
  }
}

export async function install({ version, directory, force = false } = {}) {
  assertHost()
  const wanted = version || (await latestVersion())
  if (!/^\d+\.\d+\.\d+$/.test(wanted)) throw Error('版本号无效：' + wanted)
  const folder = applicationsDir(directory)
  const target = join(folder, app)
  const current = installedVersion(folder)
  if (current === wanted && !force) {
    return { version: wanted, folder, action: 'kept' }
  }
  // Stage inside the destination folder so every move stays on one volume.
  const work = mkdtempSync(join(folder, '.dsh-companion-stage-'))
  try {
    const zip = join(work, `DSH-Companion-${wanted}-arm64.zip`)
    const sums = join(work, `DSH-Companion-${wanted}-arm64.zip.sha256`)
    console.log('正在下载 DSH Companion ' + wanted + ' …')
    await download(releaseUrl(wanted, `DSH-Companion-${wanted}-arm64.zip`), zip)
    await download(releaseUrl(wanted, `DSH-Companion-${wanted}-arm64.zip.sha256`), sums)
    const expected = readFileSync(sums, 'utf8').trim().split(/\s+/)[0]
    if (!/^[a-f0-9]{64}$/.test(expected)) throw Error('校验文件内容无效。')
    const actual = digest(zip)
    if (actual !== expected) throw Error('校验和不匹配，下载的文件已损坏。')
    console.log('校验和一致，正在解压 …')
    const unpack = join(work, 'unpacked')
    mkdirSync(unpack, { recursive: true })
    extract(zip, unpack)
    const source = join(unpack, app)
    if (!existsSync(source)) throw Error('压缩包里没有找到 ' + app + '。')
    const previous = join(folder, '.dsh-companion-previous-' + process.pid)
    const had = existsSync(target)
    if (had) renameSync(target, previous)
    try {
      renameSync(source, target)
    } catch (error) {
      if (had) renameSync(previous, target)
      throw error
    }
    if (had) rmSync(previous, { recursive: true, force: true })
    const executable = join(target, 'Contents/MacOS/DSH Companion')
    if (existsSync(executable)) chmodSync(executable, 0o755)
    return { version: wanted, folder, action: had ? 'replaced' : 'installed' }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
