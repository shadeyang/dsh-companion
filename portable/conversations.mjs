// Read only Companion's own history. DSH events can fill in missing metadata,
// but no extra DSH messages, tool arguments or system prompts enter this view.
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import * as zlib from 'node:zlib'

const unpack = zlib.zstdDecompress && promisify(zlib.zstdDecompress)
const session = /^(session-[a-f0-9-]{36})\.json(\.archived)?$/
const tag = (v) => (typeof v === 'string' && v.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(v) ? v : '')
const time = (v) =>
  Number.isFinite(new Date(v).getTime()) && v != null ? new Date(v).getTime() : 0
const limit = 32 * 1024 * 1024
async function localFile(path) {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.size > limit) throw Error('HISTORY_FILE')
  return readFile(path)
}

async function sessionIndex(dir) {
  const index = new Map()
  for (const ws of await readdir(dir, { withFileTypes: true })) {
    if (!ws.isDirectory()) continue
    const folder = join(dir, ws.name)
    for (const item of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (item.isDirectory() && session.test(item.name + '.json'))
        index.set(item.name, join(folder, item.name, 'session.v4.jsonl.zstd'))
    }
  }
  return index
}

async function metadata(path, id) {
  if (!path || !unpack) return []
  const rows = []
  let bytes = await localFile(path),
    budget = limit,
    tail = '',
    model,
    current,
    verified = false
  // DSH v4 appends multiple independent zstd frames. Limit expansion and
  // skip unsupported formats. Never persist a decompressed session.
  while (bytes.length && budget > 0) {
    const { buffer, engine } = await unpack(bytes, { info: true, maxOutputLength: budget })
    if (!engine.bytesWritten) break
    budget -= buffer.length
    bytes = bytes.subarray(engine.bytesWritten)
    const lines = (tail + buffer.toString('utf8')).split('\n')
    tail = bytes.length ? lines.pop() : ''
    for (const line of lines) {
      if (!line) continue
      const { type, data, time: at, id: uid } = JSON.parse(line)
      if (type === 'session') {
        if (uid !== id) return []
        verified = true
      } else if (type === 'user/message' && data.source?.kind === 'user') {
        current = {
          id: data.id,
          start: time(at),
          text: data.content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('')
            .trim(),
        }
        rows.push(current)
      } else if (type === 'request/header') model = data.header?.config
      else if (type === 'request/context') model = data
      else if (type === 'assistant/message' && current) {
        current.end = time(at)
        current.model = tag(model?.model)
        current.provider = tag(model?.provider)
      } else if (type === 'turn/end') current = undefined
    }
  }
  return verified ? rows : []
}

const roles = new Set(['owner', 'member', 'visitor'])
const methods = new Set([
  'voiceprint',
  'unmatched',
  'unenrolled',
  'unavailable',
  'auto',
  'auto-empty',
  'auto-guest',
  'default',
  'fixed',
  'expired',
])
function speakerFields(info) {
  if (!info || !roles.has(info.role) || !methods.has(info.method)) return null
  return { role: info.role, method: info.method, name: tag(info.name), alias: tag(info.alias) }
}

export function turns(messages, source = []) {
  const rows = []
  let row
  for (const msg of messages) {
    if (typeof msg?.content !== 'string' || !['human', 'ai'].includes(msg.role)) continue
    if (msg.role === 'human' || !row) {
      const human = msg.role === 'human'
      row = {
        id: human ? tag(msg.id) : '',
        start: human ? time(msg.timestamp) : 0,
        end: 0,
        input: human ? msg.content : '',
        output: '',
        kind: ['voice', 'text', 'proactive'].includes(msg.inputKind) ? msg.inputKind : '',
        speaker: human ? speakerFields(msg.speakerInfo) : null,
        model: tag(msg.model),
        provider: tag(msg.provider),
      }
      rows.push(row)
    }
    if (msg.role === 'ai') {
      row.end = time(msg.timestamp)
      row.output += (row.output ? '\n\n' : '') + msg.content
    }
  }
  for (const r of rows) {
    const exact = r.id && source.find((x) => x.id === r.id)
    const matches = exact
      ? [exact]
      : source.filter(
          (x) =>
            x.text === r.input.trim() &&
            (Math.abs(x.start - r.start) < 1000 || (x.end && Math.abs(x.end - r.end) < 5000)),
        )
    if (matches.length === 1) {
      const event = matches[0]
      if (!r.kind && event.start) r.start = event.start
      if (!r.model) {
        r.model = tag(event.model)
        r.provider = tag(event.provider)
      }
    } else if (!r.kind && r.end && Math.abs(r.end - r.start) < 10) {
      // Old builds stamped both messages at save time.
      r.start = 0
    }
    delete r.id
  }
  return rows
}

export async function conversations(root, sessions, archived = false) {
  const dir = join(root, 'run/history')
  const rows = []
  let skipped = 0,
    index
  for (const name of await readdir(dir)) {
    const match = session.exec(name)
    if (!match || !!match[2] !== archived) continue
    try {
      const data = JSON.parse((await localFile(join(dir, name))).toString())
      if (data.uid !== match[1] || !Array.isArray(data.messages)) throw Error('HISTORY_RECORD')
      let source = []
      if (data.messages.some((m) => m.role === 'human' && !m.model)) {
        index ??= await sessionIndex(sessions).catch(() => new Map())
        source = await metadata(index.get(data.uid), data.uid).catch(() => [])
      }
      for (const r of turns(data.messages, source)) rows.push({ ...r, session: data.uid.slice(8) })
    } catch {
      skipped++
    }
  }
  rows.sort((a, b) => (b.start || b.end) - (a.start || a.end))
  return { rows, skipped }
}
