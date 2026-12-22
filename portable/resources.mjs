import { omitted } from './storage.mjs'
import { endpoints as downloadSources } from './channel.mjs'
import { execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
  readdir,
} from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'

const exec = promisify(execFile)
const inspect = (path) =>
  lstat(path).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'))
const sha = /^[0-9a-f]{64}$/
const curl = [
  '-q',
  '--fail',
  '--silent',
  '--show-error',
  '--location',
  '--proto',
  '=https',
  '--proto-redir',
  '=https',
  '--max-redirs',
  '5',
  '--connect-timeout',
  '12',
  '--user-agent',
  'DSH-Companion/3.6',
]
const repo = 'k2-fsa/sherpa-onnx'
const megabytes = (x) => (x / 1000000).toFixed(1) + ' MB'

async function digest(file, signal) {
  const hash = createHash('sha256')
  for await (const data of createReadStream(file, { signal, highWaterMark: 1024 * 1024 }))
    hash.update(data)
  return hash.digest('hex')
}
async function hashes(dir, spec, signal) {
  const values = {}
  if (!(await inspect(dir))?.isDirectory()) return null
  for (const file of Object.keys(spec.files)) {
    const path = join(dir, file)
    const info = await inspect(path)
    if (!info?.isFile() || info.nlink !== 1 || !info.size || info.size > 400e6) return null
    for (let d = dirname(path); d !== dir; d = dirname(d))
      if (!(await inspect(d))?.isDirectory()) return null
    values[file] = await digest(path, signal)
  }
  return values
}
const matches = (values, reference) =>
  values && Object.keys(values).every((file) => values[file] === reference?.[file])
async function installed(dir, spec, signal) {
  const values = await hashes(dir, spec, signal)
  const receipt = await readJSON(join(dir, '.verified.json')).catch(() => null)
  if (
    receipt?.name === spec.name &&
    sha.test(receipt.sha256) &&
    Date.parse(receipt.updated) > Date.parse(spec.updated) &&
    matches(values, receipt.files)
  )
    return receipt
  return matches(values, spec.files) ? spec : null
}
export function revision(spec, release) {
  const asset = release.assets.find((a) => a.name === spec.name + '.tar.bz2')
  if (!asset) throw Error('未找到匹配的语音资源')
  if (!(Date.parse(asset.updated_at) > Date.parse(spec.updated))) return spec
  if (
    !Number.isSafeInteger(asset.size) ||
    asset.size < 1 ||
    asset.size > 500e6 ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
  )
    throw Error('上游版本缺少可信校验信息，已保留本地版本')
  return {
    ...spec,
    asset: asset.id,
    size: asset.size,
    updated: asset.updated_at,
    sha256: asset.digest.slice(7),
  }
}
async function latest(spec, signal) {
  const url = 'https://api.github.com/repos/' + repo + '/releases/tags/' + spec.id + '-models'
  const { stdout } = await exec('/usr/bin/curl', [...curl, '--max-time', '8', url], {
    maxBuffer: 8e6,
    signal,
  })
  return revision(spec, JSON.parse(stdout))
}
async function download(dir, spec, progress, signal) {
  const url =
    'https://github.com/' +
    repo +
    '/releases/download/' +
    spec.id +
    '-models/' +
    spec.name +
    (spec.raw ? '' : '.tar.bz2')
  const endpoints = downloadSources(dirname(dir), url)
  if (Number.isSafeInteger(spec.asset))
    endpoints.splice(
      endpoints.length - 1,
      0,
      'https://api.github.com/repos/' + repo + '/releases/assets/' + spec.asset,
    )
  const path = join(dir, spec.id + '-' + (spec.sha256 || spec.size) + '.part')
  let downloaded = (await inspect(path))?.size || 0
  if (downloaded > spec.size) {
    await rm(path)
    downloaded = 0
  }
  const report = (n) =>
    progress('正在下载', megabytes(n) + ' / ' + megabytes(spec.size), n / spec.size)
  report(downloaded)
  const timer = setInterval(
    () =>
      inspect(path)
        .then((info) => {
          if (info && !signal.aborted) report(info.size)
        })
        .catch(() => {}),
    250,
  )
  try {
    if (downloaded < spec.size) {
      for (const endpoint of endpoints) {
        try {
          await exec(
            '/usr/bin/curl',
            [
              ...curl,
              '-H',
              'Accept: application/octet-stream',
              '--speed-limit',
              '1024',
              '--speed-time',
              '35',
              '--max-time',
              '3600',
              '--max-filesize',
              String(spec.size),
              '-C',
              '-',
              '--output',
              path,
              endpoint,
            ],
            { signal },
          )
          if ((await inspect(path))?.size !== spec.size) throw Error('下载不完整')
          if (spec.sha256 && (await digest(path, signal)) !== spec.sha256) {
            await rm(path, { force: true })
            throw Error('资源校验失败')
          }
          break
        } catch (e) {
          signal.throwIfAborted()
          if ([33, 63].includes(e.code)) await rm(path, { force: true })
          if (endpoint === url) throw e
        }
      }
    }
    if ((await inspect(path))?.size !== spec.size) throw Error('下载不完整')
    report(spec.size)
  } finally {
    clearInterval(timer)
  }
  return path
}

async function probe(voice, stage, id, signal) {
  const line =
    id === 'tts' ? { op: 'tts', text: '你好。' } : { op: 'asr', samples: new Array(16000).fill(0) }
  await new Promise((resolve, reject) => {
    const task = execFile(
      voice,
      [stage],
      { signal, timeout: 60000, maxBuffer: 4e6 },
      (err, output) => {
        try {
          if (err) throw err
          const result = JSON.parse(output)
          if (id === 'tts' ? !result.audio : typeof result.text !== 'string')
            throw Error('模型不兼容')
          resolve()
        } catch (e) {
          reject(e)
        }
      },
    )
    task.stdin.on('error', () => {})
    task.stdin.end(JSON.stringify(line) + '\n')
  })
}
async function replace(dir, payload, spec, target, local, progress, signal, fetchArchive) {
  const stage = await mkdtemp(join(dir, '.stage-'))
  const next = join(stage, spec.id),
    current = join(dir, spec.id),
    old = current + '.previous'
  let archive
  try {
    if (local) {
      progress('正在导入', '正在读取离线资源', 0)
      await mkdir(next)
      let n = 0
      for (const file of Object.keys(spec.files)) {
        signal.throwIfAborted()
        const out = join(next, file)
        await mkdir(dirname(out), { recursive: true })
        await copyFile(join(local, spec.id, file), out)
        progress('正在导入', '正在读取离线资源', ++n / Object.keys(spec.files).length)
      }
    } else {
      archive = await fetchArchive(dir, target, progress, signal)
      progress('正在校验', '验证下载文件')
      if (target.sha256 && (await digest(archive, signal)) !== target.sha256)
        throw Error('资源校验失败')
      progress('正在解压', '仅提取所需的模型和词典')
      await exec(
        '/usr/bin/tar',
        [
          '-xf',
          archive,
          '-C',
          stage,
          '--no-same-owner',
          '--no-same-permissions',
          ...Object.keys(spec.files).map((file) => spec.name + '/' + file),
        ],
        { signal, timeout: 180000 },
      )
      await rename(join(stage, spec.name), next)
    }
    progress('正在校验', '核对模型、词典和规则')
    const files = await hashes(next, spec, signal)
    if (!files || (target.updated === spec.updated && !matches(files, spec.files)))
      throw Error('语音文件校验失败')
    progress('正在试运行', '确认本机可以加载新模型')
    await probe(join(payload, 'voice/voice'), stage, spec.id, signal)
    await writeFile(join(next, '.verified.json'), JSON.stringify({ ...target, files }), {
      mode: 0o600,
      flag: 'wx',
    })
    signal.throwIfAborted()
    if (await inspect(current)) {
      await rm(old, { force: true, recursive: true })
      await rename(current, old)
    }
    try {
      await rename(next, current)
    } catch (e) {
      if (await inspect(old)) await rename(old, current)
      throw e
    }
    progress('已就绪', '语音资源已通过验证', 1)
  } finally {
    await rm(stage, { recursive: true, force: true })
    if (archive && !signal.aborted) await rm(archive, { force: true })
  }
}

export async function syncResources({
  root,
  payload,
  offline,
  manual = false,
  progress = () => {},
  signal = new AbortController().signal,
  check = latest,
  fetchArchive = download,
  now = Date.now(),
}) {
  const dir = join(root, 'voice')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  for (const file of await readdir(dir))
    if (/^\.stage-[a-zA-Z0-9]{6}$/.test(file))
      await rm(join(dir, file), { force: true, recursive: true })
  const specs = await readJSON(join(payload, 'voice.json'))
  const stamp = join(dir, 'last-check.json')
  const elapsed = now - (await readJSON(stamp).catch(() => 0))
  const due = manual || elapsed < 0 || elapsed > 86400000
  const warnings = [],
    failed = [],
    changed = []
  const states = []
  for (const spec of specs) {
    if(omitted(root,spec.id))continue
    const path = join(dir, spec.id)
    const show = (action, detail, value) =>
      progress({ id: spec.id, label: spec.label, action, detail, value })
    if (manual) show('正在检查', '验证本地文件')
    let current = await installed(path, spec, signal)
    if (!current && (await installed(path + '.previous', spec, signal))) {
      await rm(path, { recursive: true, force: true })
      await rename(path + '.previous', path)
      current = await installed(path, spec, signal)
    }
    if (!current && offline && (await inspect(join(offline, spec.id)))?.isDirectory()) {
      try {
        await replace(dir, payload, spec, spec, offline, show, signal)
        current = spec
        changed.push(spec.label)
      } catch {
        signal.throwIfAborted()
      }
    }
    states.push({ spec, current, show })
  }
  const missingBytes = states.reduce((n, { current, spec }) => n + (current ? 0 : spec.size), 0)
  if (missingBytes)
    progress({
      label: '语音资源',
      action: '正在检查',
      detail: '需下载约 ' + megabytes(missingBytes) + '，可在后台继续',
    })
  const checks = await Promise.all(
    states.map(async ({ spec, current, show }) => {
      if (current && !due) return null
      if (manual) show('正在检查', '查询可用版本')
      try {
        return await check(spec, signal)
      } catch {
        signal.throwIfAborted()
        warnings.push(spec.label)
        return spec
      }
    }),
  )
  for (const [i, { spec, current, show }] of states.entries()) {
    const target = checks[i]
    if (!target || (current && Date.parse(current.updated) >= Date.parse(target.updated))) continue
    try {
      if (current) show('正在更新', '已找到可用的新版本', 0)
      await replace(dir, payload, spec, target, null, show, signal, fetchArchive)
      changed.push(spec.label)
    } catch (e) {
      signal.throwIfAborted()
      console.warn('Voice resource', spec.id, e.code || 'verification failed')
      failed.push({ label: spec.label, retained: !!current })
    }
  }
  if (due && !warnings.length && !failed.length)
    await writeFile(stamp, JSON.stringify(now), { mode: 0o600 })
  return { changed, warnings, failed }
}

// Keep this model pinned. Vectors from different extractors are not interchangeable.
export const speakerModel = {
  id: 'speaker-recongition',
  raw: true,
  name: '3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx',
  asset: 766772606,
  size: 28281139,
  sha256: 'e6af4d4c444f3dab01d991bb9b7d5af98eb979e329f6c8880a19d5553561ed25',
}
export async function ensureSpeakerModel(root, signal, progress = () => {}) {
  const dir = join(root, 'voice'),
    target = join(dir, 'speaker.onnx')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const info = await inspect(target)
  if (
    info?.isFile() &&
    info.size === speakerModel.size &&
    (await digest(target, signal)) === speakerModel.sha256
  )
    return
  const file = await download(dir, speakerModel, progress, signal)
  if ((await digest(file, signal)) !== speakerModel.sha256) {
    await rm(file, { force: true })
    throw Error('SPEAKER_MODEL')
  }
  signal.throwIfAborted()
  await rename(file, target)
}
