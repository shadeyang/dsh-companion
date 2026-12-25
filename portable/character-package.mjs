import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { readFile, readdir, mkdir, writeFile, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

// The directory name becomes part of a URL and a path segment, so separators,
// URL syntax and control characters stay forbidden while any script is fine.
const forbiddenName = /[/\\:*?"<>|?#%\x00-\x1f\x7f]/
export function validCharacterName(name) {
  if (typeof name !== 'string' || name.trim() !== name) return false
  if (!name || name === '.' || name === '..' || name.length > 50) return false
  if (name.startsWith('.') || name.endsWith('.')) return false
  return !forbiddenName.test(name)
}
export function motionGroupsOf(spec) {
  const refs = spec?.FileReferences?.Motions
  if (!refs || typeof refs !== 'object' || Array.isArray(refs)) return []
  return Object.entries(refs)
    .filter(([, items]) => Array.isArray(items) && items.length > 0)
    .map(([name]) => name)
    .filter((name) => name !== '' && groupName.test(name))
}
export const expressionNameOf = (item, index = 0) => {
  const given = typeof item?.Name === 'string' ? item.Name.trim() : ''
  const file = String(item?.File ?? '')
  const base = file.slice(file.lastIndexOf('/') + 1)
  const stem = base.replace(/\.exp3\.json$/i, '')
  return given || stem || 'expression_' + (index + 1)
}
export function expressionsOf(spec) {
  const list = Array.isArray(spec?.FileReferences?.Expressions)
    ? spec.FileReferences.Expressions
    : []
  return list.map((item, index) => ({
    name: expressionNameOf(item, index),
    file: String(item?.File ?? ''),
  }))
}
const cp437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'
const udecode = new TextDecoder('utf-8', { fatal: true })
// Some exporters decode UTF-8 file names as CP437 and store that text again.
function repairName(name) {
  const bytes = Buffer.alloc(name.length)
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i)
    if (code < 0x80) bytes[i] = code
    else {
      const index = cp437.indexOf(name[i])
      if (index < 0) return name
      bytes[i] = 0x80 + index
    }
  }
  try {
    return udecode.decode(bytes)
  } catch {
    return name
  }
}
export const manifestName = 'companion.json'
const MAX_ENTRIES = 2000
const MAX_TOTAL = 256 * 1024 * 1024
const MAX_FILE = 128 * 1024 * 1024
const ALLOWED = new Set(['.json', '.moc3', '.png', '.jpg', '.jpeg', '.webp', '.wav'])

const crcTable = (() => {
  const table = new Int32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c
  }
  return table
})()
function crc32(buffer) {
  let c = -1
  for (let i = 0; i < buffer.length; i++) c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
const dosTime = 0
const dosDate = 0x21

export function createZip(entries) {
  const chunks = []
  const central = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const raw = entry.data
    const deflated = deflateRawSync(raw, { level: 6 })
    const useDeflate = deflated.length < raw.length
    const body = useDeflate ? deflated : raw
    const method = useDeflate ? 8 : 0
    const crc = crc32(raw)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, name, body)
    const head = Buffer.alloc(46)
    head.writeUInt32LE(0x02014b50, 0)
    head.writeUInt16LE(0x031e, 4)
    head.writeUInt16LE(20, 6)
    head.writeUInt16LE(0x0800, 8)
    head.writeUInt16LE(method, 10)
    head.writeUInt16LE(dosTime, 12)
    head.writeUInt16LE(dosDate, 14)
    head.writeUInt32LE(crc, 16)
    head.writeUInt32LE(body.length, 20)
    head.writeUInt32LE(raw.length, 24)
    head.writeUInt16LE(name.length, 28)
    head.writeUInt16LE(0, 30)
    head.writeUInt16LE(0, 32)
    head.writeUInt16LE(0, 34)
    head.writeUInt16LE(0, 36)
    head.writeUInt32LE((0o100644 << 16) >>> 0, 38)
    head.writeUInt32LE(offset, 42)
    central.push(Buffer.concat([head, name]))
    offset += local.length + name.length + body.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, directory, end])
}

function findEnd(buffer) {
  const min = Math.max(0, buffer.length - 65557)
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) !== 0x06054b50) continue
    if (i + 22 + buffer.readUInt16LE(i + 20) === buffer.length) return i
  }
  return -1
}
function readZip(buffer) {
  const end = findEnd(buffer)
  if (end < 0) throw Error('不是有效的 ZIP 文件')
  const count = buffer.readUInt16LE(end + 10)
  const size = buffer.readUInt32LE(end + 12)
  const offset = buffer.readUInt32LE(end + 16)
  if (count === 0xffff || offset === 0xffffffff || size === 0xffffffff)
    throw Error('暂不支持 ZIP64 格式的角色包')
  if (count > MAX_ENTRIES) throw Error('角色包文件数量超出上限')
  const entries = []
  let at = offset
  for (let i = 0; i < count; i++) {
    if (at + 46 > buffer.length || buffer.readUInt32LE(at) !== 0x02014b50)
      throw Error('角色包目录已损坏')
    const method = buffer.readUInt16LE(at + 10)
    const crc = buffer.readUInt32LE(at + 16)
    const compressed = buffer.readUInt32LE(at + 20)
    const uncompressed = buffer.readUInt32LE(at + 24)
    const nameLength = buffer.readUInt16LE(at + 28)
    const extraLength = buffer.readUInt16LE(at + 30)
    const commentLength = buffer.readUInt16LE(at + 32)
    const external = buffer.readUInt32LE(at + 38)
    const local = buffer.readUInt32LE(at + 42)
    const name = repairName(buffer.toString('utf8', at + 46, at + 46 + nameLength))
    if (((external >>> 16) & 0xf000) === 0xa000) throw Error('角色包包含不支持的链接条目')
    if (buffer.readUInt16LE(at + 8) & 1) throw Error('角色包已加密，无法读取')
    if (method !== 0 && method !== 8) throw Error('角色包使用了不支持的压缩方式')
    if (uncompressed > MAX_FILE) throw Error('角色包中的单个文件超出上限')
    if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50)
      throw Error('角色包目录已损坏')
    const localName = buffer.readUInt16LE(local + 26)
    const localExtra = buffer.readUInt16LE(local + 28)
    const start = local + 30 + localName + localExtra
    if (start + compressed > buffer.length) throw Error('角色包内容已损坏')
    entries.push({
      name,
      method,
      crc,
      compressed,
      uncompressed,
      data: buffer.subarray(start, start + compressed),
    })
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}
function readEntry(entry) {
  const raw = entry.method === 8 ? inflateRawSync(entry.data) : Buffer.from(entry.data)
  if (raw.length !== entry.uncompressed || crc32(raw) !== entry.crc)
    throw Error('角色包内容校验失败：' + entry.name)
  return raw
}
const junk = (name) =>
  name.endsWith('/') ||
  name.startsWith('__MACOSX/') ||
  name.split('/').some((part) => part === '.DS_Store' || part.startsWith('._'))
const safeSegment = (part) => part && part !== '.' && part !== '..' && !part.includes('\\')
const extension = (name) => {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot).toLowerCase()
}
async function listFiles(dir, base = dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await listFiles(path, base, out)
    else if (entry.isFile()) out.push(relative(base, path).split(sep).join('/'))
  }
  return out
}
export function defaultModel(name) {
  return {
    name,
    description: name,
    url: '/live2d-models/' + name + '/' + name + '.model3.json',
    kScale: 0.3,
    initialXshift: 0,
    initialYshift: 0,
    kXOffset: 1150,
    idleMotionGroupName: 'Idle',
    emotionMap: {},
    tapMotions: {},
  }
}

export async function exportCharacter({ dir, name, out, model }) {
  const files = (await listFiles(dir)).filter((rel) => ALLOWED.has(extension(rel)))
  if (!files.length) throw Error('该角色没有可导出的资源')
  const fromUrl = String(model?.url || '').split('/').pop() || ''
  const modelFile =
    fromUrl.endsWith('.model3.json') && files.includes(fromUrl) ? fromUrl : name + '.model3.json'
  const raw = await readFile(join(dir, modelFile)).catch(() => {
    throw Error('该角色缺少 ' + modelFile)
  })
  let model3
  try {
    model3 = correctedModelSpec(raw)
  } catch {
    throw Error('该角色的 ' + modelFile + ' 无法解析')
  }
  const { spec, data } = model3
  const have = new Set(files)
  const buffers = new Map()
  for (const file of Array.isArray(spec?.FileReferences?.Textures) ? spec.FileReferences.Textures : [])
    buffers.set(file, await readFile(join(dir, file)).catch(() => null))
  validateModelSpec(spec, { have, buffers })
  const entries = []
  const hashes = {}
  for (const rel of files.sort()) {
    const bytes = rel === modelFile ? data : await readFile(join(dir, rel))
    entries.push({ name: name + '/' + rel, data: bytes })
    hashes[rel] = { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  }
  const manifest = {
    format: 'dsh-companion-character',
    version: 1,
    name,
    model: model || defaultModel(name),
    files: hashes,
  }
  entries.push({
    name: name + '/' + manifestName,
    data: Buffer.from(JSON.stringify(manifest, null, 2) + '\n'),
  })
  await writeFile(out, createZip(entries))
  return { name, files: files.length, bytes: (await stat(out)).size }
}

function referencedFiles(spec) {
  const refs = spec.FileReferences || {}
  return [
    refs.Moc,
    ...(Array.isArray(refs.Textures) ? refs.Textures : []),
    refs.Physics,
    refs.Pose,
    ...(Array.isArray(refs.Expressions) ? refs.Expressions.map((x) => x.File) : []),
    ...Object.values(refs.Motions || {})
      .flat()
      .flatMap((x) => [x.File, x.Sound]),
  ].filter(Boolean)
}

const MAX_TEXTURES = 16
const MAX_EXPRESSIONS = 128
const MAX_MOTIONS = 512
const MAX_DIMENSION = 8192
const MAX_PIXELS = 8192 * 8192
const groupName = /^[\p{L}\p{N}_ .-]{1,64}$/u
// Expression names are labels the renderer shows and maps, not paths, so
// models may use any script for them.
const expressionName = /^[\p{L}\p{N}_. -]{1,64}$/u

const clamp = (value, min, max, fallback) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

// Cubism 3 keeps the expression weight in the expression file, and hand-made
// models carry motion values the renderer never reads. A package therefore
// carries the corrected configuration instead of refusing the character.
export function normalizeModelSpec(spec) {
  const normalized = { ...spec }
  if (normalized.Version === undefined || normalized.Version === null) normalized.Version = 3
  const refs = { ...(spec?.FileReferences || {}) }
  if (Array.isArray(refs.Expressions))
    refs.Expressions = refs.Expressions.map((item, index) => ({
      ...item,
      Name: expressionNameOf(item, index),
      ...(item?.Value === undefined || item?.Value === null
        ? {}
        : { Value: clamp(item.Value, 0, 1, 1) }),
    }))
  if (refs.Motions && typeof refs.Motions === 'object')
    refs.Motions = Object.fromEntries(
      Object.entries(refs.Motions).map(([group, items]) => [
        group,
        (Array.isArray(items) ? items : []).map((item) => {
          const motion = { ...item }
          if (motion.Speed !== undefined && motion.Speed !== null)
            motion.Speed = clamp(motion.Speed, 0.01, 10, 1)
          for (const key of ['FadeInTime', 'FadeOutTime'])
            if (motion[key] !== undefined && motion[key] !== null)
              motion[key] = clamp(motion[key], 0, 60, 0)
          if (
            motion.Target !== undefined &&
            motion.Target !== null &&
            motion.Target !== '' &&
            motion.Target !== 'Any' &&
            motion.Target !== 'Part'
          )
            motion.Target = 'Any'
          return motion
        }),
      ]),
    )
  normalized.FileReferences = refs
  return normalized
}

// A model that needs no repair keeps its own bytes, so a package round trip
// leaves the file untouched.
export function correctedModelSpec(raw) {
  const parsed = JSON.parse(raw.toString('utf8'))
  const spec = normalizeModelSpec(parsed)
  const changed = JSON.stringify(spec) !== JSON.stringify(parsed)
  return { spec, changed, data: changed ? Buffer.from(JSON.stringify(spec, null, 2) + '\n') : raw }
}

// Read the pixel size from the file header. The renderer needs no image
// library for this, and the check must run before anything reaches disk.
export function imageSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null
  if (
    buffer.readUInt32BE(0) === 0x89504e47 &&
    buffer.readUInt32BE(4) === 0x0d0a1a0a &&
    buffer.toString('ascii', 12, 16) === 'IHDR'
  )
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let at = 2
    while (at + 9 < buffer.length) {
      if (buffer[at] !== 0xff) {
        at++
        continue
      }
      const marker = buffer[at + 1]
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
        at += 2
        continue
      }
      const length = buffer.readUInt16BE(at + 2)
      const frame =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
      if (frame) return { width: buffer.readUInt16BE(at + 7), height: buffer.readUInt16BE(at + 5) }
      at += 2 + length
    }
    return null
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const format = buffer.toString('ascii', 12, 16)
    if (format === 'VP8 ') {
      return {
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      }
    }
    if (format === 'VP8L') {
      const bits = buffer.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
    if (format === 'VP8X')
      return {
        width: 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16)),
        height: 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16)),
      }
  }
  return null
}

export function validateModelSpec(spec, { have, buffers }) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec))
    throw Error('角色包缺少模型定义')
  if (spec.Version !== 3) throw Error('只支持 Live2D Cubism 3 格式的模型')
  const refs = spec.FileReferences
  if (!refs || typeof refs !== 'object') throw Error('角色包缺少模型文件引用')
  const textures = refs.Textures
  if (!Array.isArray(textures) || !textures.length) throw Error('角色包缺少纹理文件')
  if (textures.length > MAX_TEXTURES) throw Error('角色包的纹理数量超出上限')
  for (const file of textures) {
    if (typeof file !== 'string' || !file) throw Error('角色包的纹理引用无效')
    if (!have.has(file)) throw Error('角色包缺少资源：' + file)
    const raw = buffers.get(file)
    if (!raw) continue
    const size = imageSize(raw)
    if (!size) throw Error('无法读取纹理尺寸：' + file)
    if (size.width > MAX_DIMENSION || size.height > MAX_DIMENSION)
      throw Error('纹理尺寸过大：' + file + '（' + size.width + '×' + size.height + '）')
    if (size.width * size.height > MAX_PIXELS) throw Error('纹理像素过多：' + file)
  }
  const expressions = Array.isArray(refs.Expressions) ? refs.Expressions : []
  if (expressions.length > MAX_EXPRESSIONS) throw Error('角色包的表情数量超出上限')
  expressions.forEach((item) => {
    if (!item || typeof item !== 'object') throw Error('角色包的表情条目无效')
    if (typeof item.Name !== 'string' || !expressionName.test(item.Name))
      throw Error('角色包的表情名称无效：' + item.Name)
    if (item.Value !== undefined && item.Value !== null) {
      if (
        typeof item.Value !== 'number' ||
        !Number.isFinite(item.Value) ||
        item.Value < 0 ||
        item.Value > 1
      )
        throw Error('角色包的表情权重越界：' + item.Name)
    }
    if (typeof item.File !== 'string' || !have.has(item.File))
      throw Error('角色包缺少资源：' + item.File)
  })
  let motions = 0
  for (const [name, items] of Object.entries(refs.Motions || {})) {
    // An empty group name is how tap motions are referenced by the renderer.
    if (name !== '' && !groupName.test(name)) throw Error('角色包的动作组名称无效：' + name)
    if (!Array.isArray(items)) throw Error('角色包的动作组无效：' + name)
    for (const item of items) {
      motions++
      if (motions > MAX_MOTIONS) throw Error('角色包的动作数量超出上限')
      if (!item || typeof item !== 'object') throw Error('角色包的动作条目无效')
      if (typeof item.File !== 'string' || !have.has(item.File))
        throw Error('角色包缺少资源：' + item.File)
      if (item.Target !== undefined && item.Target !== null && item.Target !== '' &&
        item.Target !== 'Any' && item.Target !== 'Part')
        throw Error('角色包的动作目标无效：' + item.File)
      for (const key of ['FadeInTime', 'FadeOutTime']) {
        const value = item[key]
        if (value === undefined) continue
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 60)
          throw Error('角色包的动作淡入淡出时间越界：' + item.File)
      }
      if (item.Speed !== undefined) {
        const speed = item.Speed
        if (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0 || speed > 10)
          throw Error('角色包的动作速度越界：' + item.File)
      }
      if (item.Sound !== undefined) {
        if (typeof item.Sound !== 'string' || !have.has(item.Sound))
          throw Error('角色包缺少资源：' + item.Sound)
      }
    }
  }
  return { expressions: expressions.length, motions }
}

const emotionWords = [
  ['joy', ['happy', 'joy', 'smile', 'laugh', 'cheer', 'delight', 'love']],
  ['anger', ['angry', 'anger', 'furious', 'rage', 'pout']],
  ['sadness', ['sad', 'sadness', 'cry', 'sorrow', 'grief', 'tear']],
  ['surprise', ['surprise', 'shock', 'amazed', 'astonish']],
  ['fear', ['fear', 'scared', 'nervous', 'afraid', 'panic', 'worried']],
  ['disgust', ['disgust', 'dislike', 'annoy']],
  ['smirk', ['smirk', 'smug', 'sly']],
  ['neutral', ['neutral', 'normal', 'blink', 'calm', 'idle']],
]
const words = (text) =>
  String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9一-鿿]+/)
    .filter(Boolean)

// Guess an emotion only when the expression names exactly one emotion.
// A name that fits two emotions stays unmapped instead of being guessed.
export function inferEmotionMap(spec) {
  const expressions = Array.isArray(spec?.FileReferences?.Expressions)
    ? spec.FileReferences.Expressions
    : []
  const map = {}
  const taken = new Set()
  expressions.forEach((item, index) => {
    const tokens = words(item?.Name).concat(words(item?.File))
    const hits = emotionWords
      .filter(([, list]) =>
        list.some((word) =>
          tokens.some((token) => token === word || (/[一-鿿]/.test(word) && token.includes(word))),
        ),
      )
      .map(([tag]) => tag)
    if (hits.length !== 1 || taken.has(hits[0])) return
    taken.add(hits[0])
    map[hits[0]] = index
  })
  return map
}

export function validEmotionMap(map, expressions) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return {}
  const out = {}
  for (const [key, value] of Object.entries(map)) {
    if (!/^[a-zA-Z_0-9-]{1,28}$/.test(key)) continue
    if (!Number.isInteger(value) || value < 0 || value >= expressions.length) continue
    out[key] = value
  }
  return out
}
function modelPath(name, have) {
  if (have.has(name + '.model3.json')) return name + '.model3.json'
  const models = [...have].filter((rel) => /^[^/]+\.model3\.json$/i.test(rel))
  if (models.length === 1) return models[0]
  if (!models.length) throw Error('缺少 ' + name + '.model3.json')
  throw Error('角色包包含多个 model3.json，无法确定要使用的模型')
}

function packageName(entries) {
  const files = entries.filter((entry) => !junk(entry.name))
  if (!files.length) throw Error('角色包是空的')
  const tops = new Set(files.map((entry) => entry.name.split('/')[0]))
  if (tops.size !== 1) throw Error('角色包必须只包含一个角色目录')
  const name = [...tops][0]
  if (!validCharacterName(name)) throw Error('角色目录名包含不可用的字符')
  return { name, files }
}

export function validatePackage(entries) {
  const { name, files } = packageName(entries)
  for (const entry of files) {
    const parts = entry.name.split('/')
    if (parts.length < 2 || !parts.every(safeSegment)) throw Error('角色包包含不安全的路径')
  }
  let total = 0
  const have = new Set()
  for (const entry of files) {
    // Readmes, shortcut files and editor leftovers are common in exported
    // models; unsupported files are left out instead of blocking the pack.
    if (!ALLOWED.has(extension(entry.name))) continue
    if (entry.uncompressed > MAX_FILE) throw Error('角色包中的单个文件超出上限')
    total += entry.uncompressed
    have.add(entry.name.split('/').slice(1).join('/'))
  }
  if (total > MAX_TOTAL) throw Error('角色包解压后超出上限')
  const model = modelPath(name, have)
  return { name, have, model }
}

function freeName(name, reserved, root) {
  for (let index = 2; index < 100; index++) {
    const candidate = name + '-' + index
    if (
      validCharacterName(candidate) &&
      !reserved.includes(candidate) &&
      !existsSync(join(root, 'assets/live2d-models', candidate))
    )
      return candidate
  }
  throw Error('无法为角色找到可用的名称')
}

export async function peekPackageName(zip) {
  const buffer = await readFile(zip)
  return packageName(readZip(buffer)).name
}

// VTube Studio exports keep expression files next to the model without
// listing them in model3.json. Adding them makes the character's expressions
// visible to the SDK and the chat.
function withOrphanExpressions(spec, have) {
  const refs = spec?.FileReferences
  if (!refs || typeof refs !== 'object' || Array.isArray(refs)) return spec
  const list = Array.isArray(refs.Expressions) ? refs.Expressions : []
  const listed = new Set(list.map((item) => String(item?.File ?? '')))
  const extra = [...have]
    .filter((rel) => /\.exp3\.json$/i.test(rel) && !listed.has(rel))
    .sort()
  if (!extra.length) return spec
  return {
    ...spec,
    FileReferences: {
      ...refs,
      Expressions: [
        ...list,
        ...extra.map((file) => ({ Name: expressionNameOf({ File: file }), File: file })),
      ],
    },
  }
}

export async function importCharacter({ zip, root, reserved = [] }) {
  const buffer = await readFile(zip)
  const entries = readZip(buffer)
  const { name, have, model: modelFile } = validatePackage(entries)
  const model3 = entries.find((entry) => entry.name === name + '/' + modelFile)
  let spec
  let corrected
  try {
    const raw = readEntry(model3)
    const original = JSON.parse(raw.toString('utf8'))
    const prepared = withOrphanExpressions(original, have)
    spec = normalizeModelSpec(prepared)
    const changed = JSON.stringify(spec) !== JSON.stringify(original)
    corrected = changed ? Buffer.from(JSON.stringify(spec, null, 2) + '\n') : raw
  } catch {
    throw Error(modelFile + ' 无法解析')
  }
  if (!spec.FileReferences?.Moc) throw Error('角色包缺少 moc3 模型文件')
  const buffers = new Map()
  for (const file of Array.isArray(spec.FileReferences.Textures) ? spec.FileReferences.Textures : [])
    for (const entry of entries)
      if (entry.name === name + '/' + file) {
        buffers.set(file, readEntry(entry))
        break
      }
  validateModelSpec(spec, { have, buffers })
  for (const ref of referencedFiles(spec))
    if (!have.has(ref)) throw Error('角色包缺少资源：' + ref)
  const manifestEntry = entries.find((entry) => entry.name === name + '/' + manifestName)
  let manifest = null
  if (manifestEntry) {
    try {
      manifest = JSON.parse(readEntry(manifestEntry).toString('utf8'))
    } catch {
      throw Error('角色包的 ' + manifestName + ' 无法解析')
    }
    if (manifest.format !== 'dsh-companion-character')
      throw Error('角色包的 ' + manifestName + ' 格式无法识别')
  }
  // A public character name belongs to the shared catalog. Import it as a copy instead of refusing it.
  const target = reserved.includes(name) ? freeName(name, reserved, root) : name
  const renamed = target !== name && modelFile === name + '.model3.json'
  const installedModel = renamed ? target + '.model3.json' : modelFile
  const stage = join(root, 'assets/.import-' + randomUUID())
  await mkdir(stage, { recursive: true })
  try {
    for (const entry of entries) {
      if (junk(entry.name)) continue
      if (!ALLOWED.has(extension(entry.name))) continue
      const rel = entry.name.split('/').slice(1).join('/')
      if (!rel) continue
      const dest = join(stage, rel)
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, readEntry(entry))
    }
    if (manifest?.files) {
      for (const [rel, expected] of Object.entries(manifest.files)) {
        const raw = await readFile(join(stage, rel)).catch(() => null)
        if (!raw) throw Error('角色包缺少资源：' + rel)
        if (
          raw.length !== expected.size ||
          createHash('sha256').update(raw).digest('hex') !== expected.sha256
        )
          throw Error('角色包资源校验失败：' + rel)
      }
    }
    // The package keeps the model's own configuration; the installed copy is
    // the corrected one.
    await writeFile(join(stage, modelFile), corrected)
    if (renamed) await rename(join(stage, modelFile), join(stage, installedModel))
    const dir = join(root, 'assets/live2d-models')
    await mkdir(dir, { recursive: true })
    const live = join(dir, target)
    if (await stat(live).catch(() => null)) await rm(live, { recursive: true, force: true })
    await rename(stage, live)
  } catch (error) {
    await rm(stage, { recursive: true, force: true })
    throw error
  }
  const expressions = Array.isArray(spec.FileReferences?.Expressions) ? spec.FileReferences.Expressions : []
  const model = { ...defaultModel(target), ...(manifest?.model || {}) }
  model.emotionMap = validEmotionMap(model.emotionMap, expressions)
  if (!Object.keys(model.emotionMap).length) {
    const inferred = inferEmotionMap(spec)
    if (Object.keys(inferred).length) model.emotionMap = inferred
  }
  model.name = target
  model.url = '/live2d-models/' + target + '/' + installedModel
  return { name: target, model, files: have.size, copied: target !== name }
}

export function importedFile(root) {
  return join(root, 'assets/imported-models.json')
}
export function listImported(root) {
  try {
    const parsed = JSON.parse(readFileSync(importedFile(root), 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}
export function writeImported(root, models) {
  return writeFile(importedFile(root), JSON.stringify(models, null, 2) + '\n', { mode: 0o600 })
}
