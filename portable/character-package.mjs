import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { readFile, readdir, mkdir, writeFile, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

export const characterName = /^[A-Za-z0-9_-]{1,50}$/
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
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength)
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
  const files = await listFiles(dir)
  if (!files.length) throw Error('该角色没有可导出的资源')
  const entries = []
  const hashes = {}
  for (const rel of files.sort()) {
    const raw = await readFile(join(dir, rel))
    entries.push({ name: name + '/' + rel, data: raw })
    hashes[rel] = { size: raw.length, sha256: createHash('sha256').update(raw).digest('hex') }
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
export function validatePackage(entries) {
  const files = entries.filter((entry) => !junk(entry.name))
  if (!files.length) throw Error('角色包是空的')
  const tops = new Set(files.map((entry) => entry.name.split('/')[0]))
  if (tops.size !== 1) throw Error('角色包必须只包含一个角色目录')
  const name = [...tops][0]
  if (!characterName.test(name)) throw Error('角色目录名只能包含字母、数字、下划线和连字符')
  let total = 0
  const have = new Set()
  for (const entry of files) {
    const parts = entry.name.split('/')
    if (parts.length < 2 || !parts.every(safeSegment)) throw Error('角色包包含不安全的路径')
    if (!ALLOWED.has(extension(entry.name)))
      throw Error('角色包包含不支持的文件类型：' + extension(entry.name))
    if (entry.uncompressed > MAX_FILE) throw Error('角色包中的单个文件超出上限')
    total += entry.uncompressed
    have.add(parts.slice(1).join('/'))
  }
  if (total > MAX_TOTAL) throw Error('角色包解压后超出上限')
  if (!have.has(name + '.model3.json')) throw Error('缺少 ' + name + '.model3.json')
  return { name, have }
}

function freeName(name, reserved, root) {
  for (let index = 2; index < 100; index++) {
    const candidate = name + '-' + index
    if (
      characterName.test(candidate) &&
      !reserved.includes(candidate) &&
      !existsSync(join(root, 'assets/live2d-models', candidate))
    )
      return candidate
  }
  throw Error('无法为角色找到可用的名称')
}

export async function peekPackageName(zip) {
  const buffer = await readFile(zip)
  const entries = readZip(buffer)
  const files = entries.filter((entry) => !junk(entry.name))
  if (!files.length) throw Error('角色包是空的')
  const tops = new Set(files.map((entry) => entry.name.split('/')[0]))
  if (tops.size !== 1) throw Error('角色包必须只包含一个角色目录')
  const name = [...tops][0]
  if (!characterName.test(name)) throw Error('角色目录名只能包含字母、数字、下划线和连字符')
  return name
}

export async function importCharacter({ zip, root, reserved = [] }) {
  const buffer = await readFile(zip)
  const entries = readZip(buffer)
  const { name, have } = validatePackage(entries)
  const model3 = entries.find((entry) => entry.name === name + '/' + name + '.model3.json')
  let spec
  try {
    spec = JSON.parse(readEntry(model3).toString('utf8'))
  } catch {
    throw Error(name + '.model3.json 无法解析')
  }
  if (!spec.FileReferences?.Moc) throw Error('角色包缺少 moc3 模型文件')
  if (!Array.isArray(spec.FileReferences.Textures) || !spec.FileReferences.Textures.length)
    throw Error('角色包缺少纹理文件')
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
  const stage = join(root, 'assets/.import-' + randomUUID())
  await mkdir(stage, { recursive: true })
  try {
    for (const entry of entries) {
      if (junk(entry.name)) continue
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
    if (target !== name)
      await rename(join(stage, name + '.model3.json'), join(stage, target + '.model3.json'))
    const dir = join(root, 'assets/live2d-models')
    await mkdir(dir, { recursive: true })
    const live = join(dir, target)
    if (await stat(live).catch(() => null)) await rm(live, { recursive: true, force: true })
    await rename(stage, live)
  } catch (error) {
    await rm(stage, { recursive: true, force: true })
    throw error
  }
  const model = { ...defaultModel(target), ...(manifest?.model || {}) }
  model.name = target
  model.url = '/live2d-models/' + target + '/' + target + '.model3.json'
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
