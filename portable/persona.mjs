import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { Soul, personaText } from '../plugin/soul.mjs'
import { createExpressionGuide } from '../plugin/expressions.mjs'

export const personaLimit = 12000
const invalid = /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u
function valid(text) {
  return (
    typeof text === 'string' && text.length <= personaLimit && !!text.trim() && !invalid.test(text)
  )
}
function readFile(path, max) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > max) throw Error('BAD_PROFILE')
    return readFileSync(fd, 'utf8')
  } finally {
    closeSync(fd)
  }
}
function profile(soul) {
  const dir = lstatSync(soul.dir, { throwIfNoEntry: false })
  if (!dir) return null
  if (!dir.isDirectory()) throw Error('BAD_PROFILE')
  const raw = readFile(soul.seed, 16 * 1024 * 1024)
  const seed = JSON.parse(raw)
  if (seed.version !== 1 || !valid(seed.persona) || !Array.isArray(seed.cards))
    throw Error('BAD_PROFILE')
  // Include the profile generation so a fresh import invalidates any open draft.
  const revision = createHash('sha256')
    .update(String(dir.ino) + ':' + raw)
    .digest('hex')
  return { seed, revision }
}
function versions(soul, create = false) {
  const dir = join(soul.dir, 'persona-history')
  if (create) mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stat = lstatSync(dir, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isDirectory()) throw Error('BAD_HISTORY')
  return dir
}
function history(soul) {
  const dir = versions(soul)
  if (!dir) return []
  const rows = []
  for (const file of readdirSync(dir)
    .filter((s) => /^\d{13}-[0-9a-f-]{36}\.txt$/.test(s))
    .sort()
    .reverse()) {
    if (rows.length >= 20) break
    try {
      const text = readFile(join(dir, file), personaLimit * 4)
      if (valid(text)) rows.push({ time: Number(file.slice(0, 13)), text })
    } catch {
      /* Skip unreadable or linked history entries. */
    }
  }
  return rows
}

// No archive access, memory records, session messages, tool policy or paths in the UI.
export function readPersona(root) {
  const soul = new Soul(root)
  const current = profile(soul)
  const full = personaText(soul, createExpressionGuide(root))
  if (!current || !soul.enabled()) return { full, paused: !!current }
  if (!full.startsWith(current.seed.persona)) throw Error('CONFLICT')
  return {
    full,
    body: current.seed.persona,
    revision: current.revision,
    history: history(soul),
    limit: personaLimit,
  }
}

export function savePersona(root, revision, draft) {
  const body = typeof draft === 'string' ? draft.replace(/\r\n?/g, '\n') : ''
  if (!valid(body) || /\{\{|\}\}/.test(body)) throw Error('INVALID_TEXT')
  const soul = new Soul(root)
  const current = profile(soul)
  if (!current || current.revision !== revision || !soul.enabled()) throw Error('CONFLICT')
  if (current.seed.persona === body) return
  // Only the previous editable text is saved. One atomic rename publishes the
  // new text, preserving seed metadata, cards, changes, hidden ids and pause state.
  const dir = versions(soul, true)
  const id = randomUUID()
  const temp = join(soul.dir, '.persona-' + id)
  const options = { mode: 0o600, flag: 'wx', flush: true }
  writeFileSync(temp, JSON.stringify({ ...current.seed, persona: body }), options)
  try {
    writeFileSync(join(dir, Date.now() + '-' + id + '.txt'), current.seed.persona, options)
    if (profile(soul)?.revision !== revision || !soul.enabled()) throw Error('CONFLICT')
    renameSync(temp, soul.seed)
  } finally {
    try {
      unlinkSync(temp)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }
}
