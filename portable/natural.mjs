import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createReadStream } from 'node:fs'
import { mkdir, lstat, rm, rename, readFile, writeFile, statfs } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { endpoints } from './channel.mjs'
import { naturalPath, ready, offlineEnv } from '../plugin/natural-settings.mjs'

const exec = promisify(execFile)
const info = (p) =>
  lstat(p).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
// Command-line curl does not read macOS HTTPS proxy settings.
export function httpsProxy(config) {
  const host = config.match(/^\s*HTTPSProxy\s*:\s*([a-z0-9.-]+)\s*$/im)?.[1]
  const port = Number(config.match(/^\s*HTTPSPort\s*:\s*(\d+)\s*$/m)?.[1])
  if (host && port > 0 && port <= 65535 && /^\s*HTTPSEnable\s*:\s*1\s*$/m.test(config))
    return ['--proxy', 'http://' + host + ':' + port]
  return []
}
let cachedProxy
async function proxyArgs() {
  if (process.platform !== 'darwin' || process.env.HTTPS_PROXY || process.env.https_proxy) return []
  if (!cachedProxy || cachedProxy.expires < Date.now()) {
    const args = exec('/usr/sbin/scutil', ['--proxy'], { timeout: 3000 }).then(
      ({ stdout }) => httpsProxy(stdout),
      () => [],
    )
    cachedProxy = { expires: Date.now() + 30000, args }
  }
  return cachedProxy.args
}
async function valid(p, item, signal) {
  const s = await info(p)
  if (!s?.isFile() || s.size !== item.size) return false
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(p, { signal, highWaterMark: 1048576 }))
    hash.update(chunk)
  return hash.digest('hex') === item.sha256
}

// All archives and model files are pinned by the signed application, including
// mirror downloads. Range resume is confined to the unpublished staging tree.
export async function acquire(root, p, item, signal) {
  if (await valid(p, item, signal)) return
  await mkdir(dirname(p), { recursive: true, mode: 0o700 })
  const tmp = p + '.part'
  let error
  for (const url of endpoints(root, item.url)) {
    for (let attempt = 0; attempt < 3; attempt++) {
      signal.throwIfAborted()
      const partial = await info(tmp)
      if (partial && (!partial.isFile() || partial.size >= item.size))
        await rm(tmp, { force: true })
      try {
        await exec(
          '/usr/bin/curl',
          [
            '-q',
            '-fsSL',
            ...(await proxyArgs()),
            '--proto',
            '=https',
            '--proto-redir',
            '=https',
            '--connect-timeout',
            '15',
            '--max-time',
            '1800',
            '--speed-time',
            '45',
            '--speed-limit',
            '2048',
            '--max-filesize',
            String(item.size),
            '-C',
            '-',
            '--output',
            tmp,
            url,
          ],
          { signal },
        )
        if (!(await valid(tmp, item, signal))) throw Error('INTEGRITY')
        await rename(tmp, p)
        return
      } catch (e) {
        signal.throwIfAborted()
        if (e.code === 33 || e.code === 63 || e.message === 'INTEGRITY')
          await rm(tmp, { force: true })
        error = e
      }
    }
  }
  throw error
}

const unpack = [
  'from pathlib import Path',
  'import sys, zipfile',
  'site = Path(sys.prefix)/"lib"/"python3.12"/"site-packages"',
  'for path in sys.argv[1:]:',
  '    with zipfile.ZipFile(path) as package:',
  '        package.extractall(site)',
].join('\n')

export async function ensureNatural({
  root,
  payload,
  signal,
  manual = false,
  progress = () => {},
  fetchFile = acquire,
}) {
  const dest = naturalPath(root, payload)
  const cache = dest + '.cache',
    stage = dest + '.install',
    old = dest + '.previous'
  const spec = JSON.parse(await readFile(join(payload, 'natural.json'), 'utf8'))
  const report = (action, detail, value) => progress({ label: 'Qwen3-TTS', action, detail, value })
  if (!ready(dest) && ready(old) && !(await info(dest))) await rename(old, dest)
  if (ready(dest)) {
    if (!manual) return false
    report('正在校验', '检查本机语音模型')
    let intact = true
    for (const item of spec.model)
      if (!(await valid(join(dest, 'model', item.name), item, signal))) {
        intact = false
        break
      }
    if (intact) {
      try {
        await exec(
          join(dest, 'python/bin/python3'),
          ['-I', '-c', 'import mlx.core, mlx_audio.tts.utils'],
          { env: offlineEnv(), signal, timeout: 60000 },
        )
        return false
      } catch {
        signal.throwIfAborted()
      }
    }
  }
  const all = [...spec.runtime, ...spec.model]
  const total = all.reduce((s, i) => s + i.size, 0)
  const path = (item) => join(cache, item.name)
  await mkdir(cache, { recursive: true, mode: 0o700 })
  const fs = await statfs(cache)
  let remaining = total
  for (const i of all) remaining -= Math.min(i.size, (await info(path(i)))?.size || 0)
  if (fs.bavail * fs.bsize < remaining + 750000000) throw Error('DISK_SPACE')
  const active = new Set()
  let done = 0,
    downloading = true
  const notify = async () => {
    let n = done
    for (const file of [...active.keys()]) n += (await info(file + '.part'))?.size || 0
    if (!signal.aborted && downloading)
      report(
        '准备自然语音',
        Math.floor(Math.min(total, n) / 1e6) + ' / ' + Math.ceil(total / 1e6) + ' MB · 可转入后台',
        Math.min(1, n / total),
      )
  }
  const jobs = [...all].sort((a, b) => b.size - a.size)
  const abort = new AbortController()
  const combined = AbortSignal.any([signal, abort.signal])
  const runner = async () => {
    while (jobs.length) {
      combined.throwIfAborted()
      const item = jobs.shift(),
        file = path(item)
      active.add(file)
      await fetchFile(root, file, item, combined)
      active.delete(file)
      done += item.size
    }
  }
  report('准备自然语音', '首次下载约 1.83 GB，期间使用轻量语音', 0)
  const timer = setInterval(() => void notify().catch(() => {}), 500)
  const runners = Array.from({ length: 4 }, runner)
  try {
    await Promise.all(runners)
  } catch (e) {
    abort.abort()
    await Promise.allSettled(runners)
    throw e
  } finally {
    downloading = false
    clearInterval(timer)
  }
  report('校验自然语音', '确认所有文件完整后再安装')
  for (const item of all) if (!(await valid(path(item), item, signal))) throw Error('INTEGRITY')
  await rm(stage, { recursive: true, force: true })
  await mkdir(stage, { mode: 0o700 })
  const options = { signal, timeout: 120000, env: offlineEnv() }
  report('安装自然语音', '正在准备独立的本机运行环境')
  const [archive, ...wheels] = spec.runtime
  await exec('/usr/bin/tar', ['-xzf', path(archive), '-C', stage], options)
  const python = join(stage, 'python/bin/python3')
  await exec(python, ['-I', '-c', unpack, ...wheels.map(path)], options)
  // Clone where APFS permits, so a paused install retains verified files.
  const { copyFile, constants } = await import('node:fs/promises')
  for (const item of spec.model) {
    const file = join(stage, 'model', item.name)
    await mkdir(dirname(file), { recursive: true })
    await copyFile(path(item), file, constants.COPYFILE_FICLONE)
  }
  report('验证自然语音', '正在试读，首次加载可能需要几十秒')
  const { stdout } = await new Promise((ok, fail) => {
    const child = execFile(
      python,
      ['-I', join(payload, 'voice/natural.py'), join(stage, 'model')],
      options,
      (e, stdout) => (e ? fail(e) : ok({ stdout })),
    )
    child.stdin.on('error', () => {})
    child.stdin.end('{"op":"warm"}\n')
  })
  if (!JSON.parse(stdout).done) throw Error('NATURAL_PROBE')
  signal.throwIfAborted()
  await writeFile(join(stage, '.ready'), '1', { mode: 0o600 })
  if (await info(dest)) {
    await rm(old, { recursive: true, force: true })
    await rename(dest, old)
  }
  try {
    await rename(stage, dest)
  } catch (e) {
    if (await info(old)) await rename(old, dest)
    throw e
  }
  await rm(cache, { recursive: true, force: true })
  return true
}
