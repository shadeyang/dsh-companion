import { join, dirname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs'
import { mkdir, copyFile, writeFile, readFile, rename, rm, lstat } from 'node:fs/promises'
import { endpoints } from './channel.mjs'
import {
  expressionsOf,
  listImported,
  motionGroupsOf,
  writeImported,
} from './character-package.mjs'

const exec = promisify(execFile)
export const catalog = (payload) =>
  JSON.parse(readFileSync(join(payload, 'characters.json'), 'utf8'))
const exists = (path) =>
  lstat(path).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
async function valid(file, spec) {
  const info = await exists(file)
  return (
    !!info?.isFile() &&
    info.size === spec.size &&
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex') === spec.sha256
  )
}
const safe = (name) => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name)
async function validSet(base, files) {
  if (!(await exists(base))?.isDirectory()) return false
  for (const [file, spec] of Object.entries(files)) {
    const parts = file.split('/')
    if (!parts.every(safe)) throw Error('不安全的资源路径')
    let dir = base
    for (const part of parts.slice(0, -1)) {
      dir = join(dir, part)
      if (!(await exists(dir))?.isDirectory()) return false
    }
    if (!(await valid(join(base, file), spec))) return false
  }
  return true
}
async function getFile({ root, revision, signal, offline }, file, dest, spec) {
  await mkdir(dirname(dest), { recursive: true })
  if (offline && (await valid(join(offline, file), spec))) {
    await copyFile(join(offline, file), dest)
    return
  }
  const suffix = revision + '/Samples/Resources/' + file
  const raw = 'https://raw.githubusercontent.com/Live2D/CubismWebSamples/' + suffix
  const cdn = 'https://cdn.jsdelivr.net/gh/Live2D/CubismWebSamples@' + suffix
  const urls = endpoints(root, raw)
  urls.splice(urls.length - 1, 0, cdn)
  for (const url of [...urls, cdn.replace('cdn.jsdelivr.net', 'fastly.jsdelivr.net'), raw, cdn]) {
    signal.throwIfAborted()
    try {
      const partial = await exists(dest)
      if (partial && (!partial.isFile() || partial.size >= spec.size)) await rm(dest)
      await exec(
        '/usr/bin/curl',
        [
          '-q',
          '-fsSL',
          '--proto',
          '=https',
          '--proto-redir',
          '=https',
          '--max-redirs',
          '4',
          '--connect-timeout',
          '10',
          '--max-time',
          spec.size > 100000 ? '240' : '25',
          '--speed-limit',
          '1024',
          '--speed-time',
          '25',
          '--max-filesize',
          String(spec.size),
          '-C',
          '-',
          '-o',
          dest,
          url,
        ],
        { signal },
      )
      if (await valid(dest, spec)) return
      await rm(dest, { force: true })
    } catch (e) {
      signal.throwIfAborted()
      if ([33, 63].includes(e.code)) await rm(dest, { force: true })
    }
  }
  throw Error('下载或校验失败 · ' + file)
}
async function fetchSet(options, label, prefix, base, files) {
  const entries = Object.entries(files)
  const total = entries.reduce((sum, [, f]) => sum + f.size, 0)
  let done = 0,
    failure
  const show = () =>
    options.progress?.({
      label,
      action: '正在准备',
      detail: done + ' / ' + entries.length + ' 个文件 · ' + (total / 1e6).toFixed(1) + ' MB',
      value: done / entries.length,
    })
  show()
  let next = 0
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      try {
        while (next < entries.length && !failure) {
          options.signal.throwIfAborted()
          const [name, spec] = entries[next++]
          if (!name.split('/').every(safe)) throw Error('文件名无效')
          const dest = join(base, name)
          if (!(await valid(dest, spec)))
            await (options.fetchFile || getFile)(options, prefix + name, dest, spec)
          if (!(await valid(dest, spec))) throw Error('资源校验失败')
          done++
          show()
        }
      } catch (e) {
        failure = e
      }
    }),
  )
  if (failure) throw failure
  options.signal.throwIfAborted()
}
export async function installCharacter(options, name) {
  const { root, payload } = options
  const list = catalog(payload),
    entry = list.models.find((m) => m.name === name)
  if (!entry || !safe(name) || !/^[a-f0-9]{40}$/.test(list.revision)) throw Error('角色无效')
  const dir = join(root, 'assets/live2d-models')
  await mkdir(dir, { recursive: true })
  const live = join(dir, name),
    old = live + '.previous',
    stage = join(dir, '.' + name + '-' + list.revision)
  if ((await exists(stage))?.isSymbolicLink()) throw Error('无效的下载目录')
  if (!existsSync(live) && existsSync(old)) await rename(old, live)
  if (await validSet(live, entry.files)) return false
  if (await validSet(old, entry.files)) {
    await rm(live, { force: true, recursive: true })
    await rename(old, live)
    return true
  }
  const signal = options.signal || new AbortController().signal
  await fetchSet(
    { ...options, signal, revision: list.revision },
    name,
    name + '/',
    stage,
    entry.files,
  )
  if (!(await validSet(stage, entry.files))) throw Error('角色文件校验失败')
  const refs = JSON.parse(await readFile(join(stage, name + '.model3.json'))).FileReferences
  const required = [
    refs.Moc,
    ...refs.Textures,
    refs.Physics,
    refs.Pose,
    ...(refs.Expressions || []).map((x) => x.File),
    ...Object.values(refs.Motions || {})
      .flat()
      .flatMap((x) => [x.File, x.Sound]),
  ].filter(Boolean)
  if (!refs.Moc || !refs.Textures.length || required.some((f) => !Object.hasOwn(entry.files, f)))
    throw Error('角色资源不完整')
  signal.throwIfAborted()
  await writeFile(
    join(stage, '.verified.json'),
    JSON.stringify({ name, revision: list.revision, files: entry.files }),
    { mode: 0o600 },
  )
  if (existsSync(live)) {
    await rm(old, { recursive: true, force: true })
    await rename(live, old)
  }
  try {
    await rename(stage, live)
  } catch (e) {
    if (existsSync(old)) await rename(old, live)
    throw e
  }
  return true
}
function localCustom(root) {
  const dir = join(root, 'assets')
  const privateFile = join(dir, 'local-models.json')
  const local = existsSync(privateFile) ? JSON.parse(readFileSync(privateFile)) : []
  return local.filter(
    (m) => ['mianyin', 'mao_pro', 'heibaiMaoMao'].includes(m.name) && existsSync(join(dir, m.url)),
  )
}
const tagPattern = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,62}$/u
// Chat tags follow the expressions the selected character actually has. The
// character's shipped mapping stays in the dictionary as aliases for the
// reactions that still look up classic names such as joy or sad.
export function emotionMapFor(model, expressions) {
  const map = {}
  for (const [key, value] of Object.entries(model?.emotionMap || {})) {
    const tag = key.toLowerCase()
    if (tagPattern.test(tag) && Number.isInteger(value) && value >= 0) map[tag] = value
  }
  if (Array.isArray(expressions)) {
    expressions.forEach((expression, index) => {
      const name = typeof expression === 'string' ? expression : expression?.name
      const tag = String(name || '').trim().toLowerCase()
      if (tagPattern.test(tag)) map[tag] = index
    })
  }
  return map
}
function modelExpressions(root, model) {
  try {
    const spec = JSON.parse(readFileSync(join(root, 'assets', model.url), 'utf8'))
    const list = expressionsOf(spec)
    return list.length ? list : null
  } catch {
    return null
  }
}
function modelMotions(root, model) {
  try {
    const spec = JSON.parse(readFileSync(join(root, 'assets', model.url), 'utf8'))
    const groups = motionGroupsOf(spec)
      .map((name) => ({ raw: name, tag: name.trim().toLowerCase() }))
      .filter((item) => tagPattern.test(item.tag))
    return groups.length ? [...new Set(groups.map((item) => item.raw))] : null
  } catch {
    return null
  }
}
function describeModel(root, model) {
  const expressions = modelExpressions(root, model)
  const motions = modelMotions(root, model)
  return {
    ...model,
    ...(expressions ? { expressions: expressions.map((item) => item.name) } : {}),
    ...(motions ? { motions } : {}),
    emotionMap: emotionMapFor(model, expressions),
  }
}
export async function writeModelDict(root, payload) {
  const dir = join(root, 'assets')
  await mkdir(dir, { recursive: true })
  const custom = localCustom(root)
  const imported = listImported(root).filter((m) => existsSync(join(dir, m.url)))
  const manifest = join(dir, 'model_dict.json'),
    tmp = manifest + '.' + randomUUID()
  const merged = [...custom, ...catalog(payload).models.map((x) => x.model), ...imported]
  const unique = [...new Map(merged.map((m) => [m.name, m])).values()].map((model) =>
    describeModel(root, model),
  )
  await writeFile(tmp, JSON.stringify(unique), { mode: 0o600 })
  await rename(tmp, manifest)
  return manifest
}
export async function prepareCharacters(options) {
  const { root, payload } = options
  const dir = join(root, 'assets'),
    models = catalog(payload).models
  for (const sub of ['backgrounds', 'avatars', 'live2d-models'])
    await mkdir(join(dir, sub), { recursive: true })
  await copyFile(join(payload, 'assets/avatars/companion.png'), join(dir, 'avatars/companion.png'))
  await writeModelDict(root, payload)
  const custom = localCustom(root)
  const installed = models.filter(
    (x) =>
      existsSync(join(dir, 'live2d-models', x.name)) ||
      existsSync(join(dir, 'live2d-models', x.name + '.previous')),
  )
  if (!custom.length && !installed.length) installed.push(models[0])
  const retained = []
  let available = custom.length,
    problem
  for (const m of installed) {
    try {
      await installCharacter(options, m.name)
      available++
    } catch (e) {
      options.signal?.throwIfAborted()
      problem = e
      const live = join(dir, 'live2d-models', m.name)
      const receipt = await readFile(join(live, '.verified.json'), 'utf8')
        .then(JSON.parse)
        .catch(() => null)
      // A failed upgrade may keep a complete earlier release. Never activate a corrupt download.
      if (
        receipt?.name === m.name &&
        receipt.files?.[m.name + '.model3.json'] &&
        (await validSet(live, receipt.files))
      ) {
        available++
      } else if (existsSync(live)) {
        await rename(live, live + '.damaged-' + randomUUID())
      }
      retained.push(m.name)
    }
  }
  if (!available) throw problem || Error('未能准备角色')
  return retained
}
export async function ensureBackground(options) {
  const { root, payload } = options,
    list = catalog(payload)
  const dir = join(root, 'assets/backgrounds'),
    stage = join(root, 'assets/.background-' + list.revision)
  const [name] = Object.keys(list.background)
  if (await valid(join(dir, name), list.background[name])) return false
  await fetchSet(
    { ...options, signal: options.signal || new AbortController().signal, revision: list.revision },
    '窗口背景',
    '',
    stage,
    list.background,
  )
  await mkdir(dir, { recursive: true })
  await rename(join(stage, name), join(dir, name))
  return true
}
export function characterDirectory(root, name) {
  return join(root, 'assets/live2d-models', name)
}
export function characterRoot(root, model) {
  return dirname(join(root, 'assets', model.url))
}
export function characterInstallDir(root, model) {
  const parts = model.url.split('/').filter(Boolean)
  const index = parts.indexOf('live2d-models')
  return index < 0 ? characterRoot(root, model) : join(root, 'assets', ...parts.slice(0, index + 2))
}
export function activeCharacter(root) {
  try {
    const parsed = JSON.parse(readFileSync(join(root, 'run/active-pet.json'), 'utf8'))
    return typeof parsed.name === 'string' ? parsed.name : ''
  } catch {
    return ''
  }
}
export function rememberActive(root, name) {
  const file = join(root, 'run/active-pet.json')
  writeFileSync(file + '.tmp', JSON.stringify({ name }), { mode: 0o600 })
  renameSync(file + '.tmp', file)
}
function countFiles(dir) {
  let total = 0
  const visit = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      if (entry.isDirectory()) visit(join(path, entry.name))
      else if (entry.isFile()) total++
    }
  }
  try {
    visit(dir)
  } catch {
    return 0
  }
  return total
}
export function listCharacters(root, payload) {
  const imported = listImported(root)
  const active = activeCharacter(root)
  const rows = catalog(payload).models.map((entry) => ({
    name: entry.name,
    source: 'catalog',
    model: entry.model,
  }))
  for (const model of localCustom(root)) {
    if (rows.some((row) => row.name === model.name)) continue
    rows.push({ name: model.name, source: 'local', model })
  }
  for (const model of imported) {
    if (rows.some((row) => row.name === model.name)) continue
    rows.push({ name: model.name, source: 'imported', model })
  }
  return rows.map((row) => {
    const installed = existsSync(join(root, 'assets', row.model.url))
    const model = describeModel(root, row.model)
    return {
      ...row,
      model,
      installed,
      active: active === row.name,
      count: installed ? countFiles(characterRoot(root, model)) : 0,
      previous: existsSync(characterInstallDir(root, model) + '.previous'),
    }
  })
}
export function rememberImported(root, model) {
  const models = listImported(root).filter((m) => m.name !== model.name)
  models.push(model)
  return writeImported(root, models)
}
export function forgetImported(root, name) {
  return writeImported(root, listImported(root).filter((m) => m.name !== name))
}
export function reservedNames(payload) {
  return catalog(payload).models.map((m) => m.name)
}
