// The transfer file is data, never a tarball or code. No user-supplied paths
// from the file are used for extraction. Keys and grants belong to this Mac.
import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  scrypt,
} from 'node:crypto'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  rmSync,
  lstatSync,
  unlinkSync,
  openSync,
  fstatSync,
  closeSync,
  constants,
} from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { Soul, evolve, validEvent } from '../plugin/soul.mjs'
import { checkInsight, development, lessonFor, moods } from '../plugin/learning.mjs'
import { familiar } from '../plugin/growth.mjs'
import { questionMemory } from '../plugin/moments.mjs'
const derive = promisify(scrypt)
const magic = Buffer.from('DSHSOUL1', 'ascii')
const limit = 16 * 1024 * 1024
const hex = /^[0-9a-f]{20}$/
const date = /^20\d\d-\d\d-\d\d$/
const check = (ok) => {
  if (!ok) throw Error('INVALID_PROFILE')
}
const string = (v, n) =>
  typeof v === 'string' &&
  v.length <= n &&
  !/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v)
function shape(v, fields) {
  check(
    v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.keys(v).every((k) => fields.includes(k)),
  )
}
function portableTopic(item) {
  return (
    item.text === '聊到过' + item.topics.join('、') + '。' &&
    item.topics.every((t) => questionMemory(t)?.topics.includes(t))
  )
}
function validate(data, { localView = false } = {}) {
  shape(data, ['version', 'seed', 'updates', 'paused', 'important'])
  const { seed, updates, paused } = data
  check(data.version === 1 && typeof paused === 'boolean')
  shape(seed, ['version', 'asOf', 'persona', 'cards'])
  check(
    seed.version === 1 &&
      date.test(seed.asOf) &&
      string(seed.persona, 12000) &&
      seed.persona.trim(),
  )
  check(
    Array.isArray(seed.cards) &&
      seed.cards.length <= 10000 &&
      Array.isArray(updates) &&
      updates.length <= 20000,
  )
  const seen = new Set()
  const row = (item) => {
    check(
      typeof item.id === 'string' &&
        hex.test(item.id) &&
        !seen.has(item.id) &&
        date.test(item.date),
    )
    seen.add(item.id)
    check(string(item.text, 300))
  }
  const tags = (t) =>
    Array.isArray(t) && t.length <= 30 && t.every((x) => string(x, 42) && x.length)
  for (const card of seed.cards) {
    shape(card, ['id', 'date', 'topics', 'text'])
    row(card)
    check(tags(card.topics) && card.text.trim())
  }
  for (const item of updates) {
    shape(item, [
      'id',
      'origin',
      'date',
      'time',
      'text',
      'traits',
      'kind',
      'topics',
      'lesson',
      'insight',
    ])
    row(item)
    check(
      typeof item.origin === 'string' &&
        hex.test(item.origin) &&
        Number.isSafeInteger(item.time) &&
        item.time > 0 &&
        item.time < 4102444800000,
    )
    check(Array.isArray(item.traits) && item.traits.length <= 24)
    if (item.insight !== undefined) check(checkInsight(item, validEvent))
    if (item.kind !== 'knowledge') check(item.lesson === undefined)
    if (item.kind === 'knowledge') {
      check(item.topics === undefined && item.traits.length === 0 && string(item.lesson, 106))
      check(lessonFor(item.text.split(' · ')[0], item.lesson, validEvent)?.text === item.text)
    } else if (item.kind === 'topic') {
      check(tags(item.topics) && item.topics.length <= 6 && item.traits.length === 0)
      // Existing local topics can predate the transfer vocabulary and summary format.
      if (!localView) check(portableTopic(item))
    } else {
      check(
        item.kind === undefined && item.topics === undefined && (item.text || item.traits.length),
      )
      if (item.text) check(validEvent(item.text))
    }
    for (const trait of item.traits) {
      shape(trait, ['key', 'value', 'certain'])
      check(string(trait.value, 32) && typeof trait.certain === 'boolean')
      check(evolve([{ ...item, traits: [{ ...trait, certain: true }] }]).active.length === 1)
    }
  }
  if (data.important !== undefined) {
    const ids = data.important
    check(
      Array.isArray(ids) &&
        ids.length <= seen.size &&
        new Set(ids).size === ids.length &&
        ids.every((id) => seen.has(id)),
    )
  }
  return data
}
export function manifest(data) {
  return {
    asOf: data.seed.asOf,
    persona: data.seed.persona,
    paused: data.paused,
    cards: data.seed.cards.length,
    topics: data.updates.filter((r) => r.kind === 'topic').length,
    events: data.updates.filter((r) => r.kind !== 'topic' && r.text).length,
    preferences: evolve(data.updates).active.length,
  }
}
function marks(db) {
  const file = join(db.dir, 'important.json')
  return new Set(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [])
}
export function collect(root) {
  const soul = new Soul(root)
  if (!existsSync(soul.seed)) throw Error('NO_PROFILE')
  return validate(profile(soul, soul.state(), marks(soul)))
}
function profile(soul, { seed, cards, active }, starred) {
  const important = [...cards, ...active].filter((r) => starred.has(r.id)).map((r) => r.id)
  return {
    ...(important.length ? { important } : {}),
    version: 1,
    seed: { version: 1, asOf: seed.asOf, persona: seed.persona, cards },
    updates: active,
    paused: !soul.enabled(),
  }
}
export function describe(root) {
  const db = new Soul(root)
  if (!existsSync(db.seed)) return null
  const state = db.state()
  const { hidden, seed, updates } = state
  const starred = marks(db)
  const data = validate(profile(db, state, starred), { localView: true })
  const generation = db.generation()
  const list = [...updates]
    .reverse()
    .concat(seed.cards)
    .map((r) => ({
      id: r.id,
      date: r.date,
      type: !r.time
        ? '导入'
        : r.kind === 'topic'
          ? '话题'
          : r.kind === 'knowledge'
            ? '共同学习 · 待核实'
            : r.text
              ? '事件'
              : '偏好',
      hidden: hidden.has(r.id),
      important: starred.has(r.id),
      source: !r.time ? '分身卡片' : '对话提取',
      localOnly: r.kind === 'topic' && !portableTopic(r),
      editable: r.time && !r.kind && !r.traits.length && r.text ? r.text : undefined,
      revision: createHash('sha256')
        .update(JSON.stringify([generation, r, hidden.has(r.id), starred.has(r.id)]))
        .digest('hex'),
      text: [
        r.text,
        r.insight?.mood && '当时可能' + moods[r.insight.mood],
        r.insight?.interest && '喜欢' + r.insight.interest,
        r.insight?.focus && '回顾「' + r.insight.focus + '」',
        ...development([r]).pending.map((v) => '相处线索「' + v + '」'),
        ...(r.traits || []).map(
          (t) => evolve([{ ...r, traits: [{ ...t, certain: true }] }]).active[0]?.text,
        ),
      ]
        .filter(Boolean)
        .join(' · '),
    }))
  const style = evolve(data.updates)
  const learned = development(data.updates)
  const growth = {
    active: [...style.active.map((x) => x.text), ...learned.active],
    pending: [...style.pending.map((x) => x.text), ...learned.pending],
    interests: learned.interests,
    feelings: learned.feelings.map((f) => f.date + ' ' + moods[f.mood]),
    reviewed: data.updates.filter((r) => r.insight).length,
    knowledge: data.updates.filter((r) => r.lesson).length,
    familiar: familiar(data.updates),
  }
  return { ...manifest(data), growth, list }
}
function atomic(path, data) {
  const temp = path + '.' + randomUUID() + '.part'
  try {
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
  } finally {
    if (existsSync(temp)) unlinkSync(temp)
  }
}
export function toggle(root, id) {
  const soul = new Soul(root)
  if (!existsSync(soul.seed)) throw Error('NO_PROFILE')
  if (id === 'pause') {
    if (soul.enabled()) atomic(soul.pause, 'paused\n')
    else unlinkSync(soul.pause)
  } else {
    const { seed, updates, hidden } = soul.state()
    check([...seed.cards, ...updates].some((x) => x.id === id))
    if (hidden.has(id)) hidden.delete(id)
    else hidden.add(id)
    atomic(soul.hidden, JSON.stringify([...hidden]))
  }
}
// Only accept a target from the current preview. The UI never supplies a path.
export function changeMemory(root, target, op, value) {
  const db = new Soul(root)
  const current = describe(root)?.list.find((r) => r.id === target.id)
  if (!current || current.revision !== target.revision) throw Error('STALE_MEMORY')
  const { id } = current
  check(hex.test(id))
  const { seed, updates, hidden } = db.state()
  const row = updates.find((r) => r.id === id)
  const file = join(db.folder, id + '.json')
  const starred = marks(db)
  let verify
  if (op === 'star' || op === 'unstar') {
    if (op === 'star') starred.add(id)
    else starred.delete(id)
    atomic(join(db.dir, 'important.json'), JSON.stringify([...starred]))
    verify = (r) => r?.important === (op === 'star')
  } else if (op === 'correct') {
    const text = typeof value === 'string' && value.trim()
    if (
      !current.editable ||
      !text ||
      !string(text, 150) ||
      !validEvent(text) ||
      /[\r\n]/.test(text)
    )
      throw Error('INVALID_MEMORY')
    // A reflection describes the previous wording and needs to be recomputed.
    const corrected = { ...row, text }
    delete corrected.insight
    atomic(file, JSON.stringify(corrected))
    verify = (r) => r?.editable === text
  } else {
    check(['hide', 'restore', 'delete'].includes(op))
    if (op === 'restore') hidden.delete(id)
    else hidden.add(id)
    atomic(db.hidden, JSON.stringify([...hidden]))
    verify = (r) => r?.hidden === (op === 'hide')
    if (op === 'delete') {
      if (starred.delete(id)) atomic(join(db.dir, 'important.json'), JSON.stringify([...starred]))
      if (row) unlinkSync(file)
      else
        atomic(db.seed, JSON.stringify({ ...seed, cards: seed.cards.filter((c) => c.id !== id) }))
      verify = (r) => !r && new Soul(root).state().hidden.has(id)
    }
  }
  const result = describe(root)
  if (!verify(result.list.find((r) => r.id === id))) throw Error('MEMORY_VERIFY')
  return result
}
async function key(password, salt) {
  if (typeof password !== 'string' || password.trim().length < 8 || password.length > 256)
    throw Error('PASSWORD')
  return derive(password.normalize('NFC'), salt, 32, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })
}
export async function encode(data, password) {
  const clear = Buffer.from(JSON.stringify(validate(data)))
  check(clear.length < limit - 52)
  const salt = randomBytes(16),
    iv = randomBytes(12),
    secret = await key(password, salt)
  try {
    const cipher = createCipheriv('aes-256-gcm', secret, iv)
    cipher.setAAD(magic)
    const encrypted = Buffer.concat([cipher.update(clear), cipher.final()])
    return Buffer.concat([magic, salt, iv, cipher.getAuthTag(), encrypted])
  } finally {
    secret.fill(0)
    clear.fill(0)
  }
}
export async function decode(file, password) {
  check(
    Buffer.isBuffer(file) &&
      file.length > 52 &&
      file.length <= limit &&
      file.subarray(0, 8).equals(magic),
  )
  const secret = await key(password, file.subarray(8, 24))
  let clear
  try {
    const cipher = createDecipheriv('aes-256-gcm', secret, file.subarray(24, 36))
    cipher.setAAD(magic)
    cipher.setAuthTag(file.subarray(36, 52))
    clear = Buffer.concat([cipher.update(file.subarray(52)), cipher.final()])
    return validate(JSON.parse(clear.toString()))
  } catch {
    throw Error('INVALID_PROFILE')
  } finally {
    secret.fill(0)
    clear?.fill(0)
  }
}
export async function saveIdentity(root, path, password, authorize) {
  const data = collect(root)
  if (!path.toLowerCase().endsWith('.dshsoul')) throw Error('EXTENSION')
  const file = await encode(data, password)
  if (authorize && !(await authorize())) throw Error('NOT_OWNER')
  atomic(path, file)
  return manifest(data)
}
export async function readIdentity(path, password) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  let file
  try {
    const stat = fstatSync(fd)
    check(stat.isFile() && stat.size <= limit)
    file = readFileSync(fd)
  } finally {
    closeSync(fd)
  }
  return decode(file, password)
}
const journal = (root) => join(root, 'run', '.restore-soul')
export function recover(root) {
  const file = journal(root)
  if (!existsSync(file)) return
  const name = readFileSync(file, 'utf8')
  check(/^soul-\d{13}-[a-f0-9-]{36}$/.test(name))
  const live = join(root, 'run/nuannuan'),
    backup = join(root, 'backups', name)
  if (!existsSync(live) && existsSync(backup)) renameSync(backup, live)
  unlinkSync(file)
}
export function replaceIdentity(root, data) {
  validate(data)
  recover(root)
  const uuid = randomUUID()
  const pending = join(root, 'run', '.soul-' + uuid)
  const live = join(root, 'run/nuannuan')
  const name = 'soul-' + Date.now() + '-' + uuid
  const previous = join(root, 'backups', name)
  const write = (file, object) =>
    writeFileSync(join(pending, file), JSON.stringify(object), { mode: 0o600, flag: 'wx' })
  const stat = lstatSync(live, { throwIfNoEntry: false })
  check(!stat || stat.isDirectory())
  mkdirSync(join(root, 'backups'), { recursive: true, mode: 0o700 })
  mkdirSync(pending, { mode: 0o700 })
  try {
    mkdirSync(join(pending, 'changes'), { mode: 0o700 })
    write('seed.json', data.seed)
    write('hidden.json', [])
    if (data.important?.length) write('important.json', data.important)
    write('history-index.v1.json', { version: 1, imported: true })
    write('history-index.v2.json', { version: 2, imported: true })
    if (data.paused) write('paused', true)
    for (const row of data.updates) write('changes/' + row.id + '.json', row)
    if (stat) {
      atomic(journal(root), name)
      renameSync(live, previous)
    }
    try {
      renameSync(pending, live)
    } catch (err) {
      recover(root)
      throw err
    }
    if (stat) unlinkSync(journal(root))
    return stat ? previous : null
  } finally {
    if (existsSync(pending)) rmSync(pending, { recursive: true, force: true })
  }
}
