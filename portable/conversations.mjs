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
      const at = time(msg.timestamp)
      if (row.output) {
        row.replies ??= [{ content: row.output, at: row.end }]
        row.replies.push({ content: msg.content, at })
      }
      row.end = at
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
    // Keep the original message ID private to the index, including during exports.
    Object.defineProperty(r, 'id', { enumerable: false })
  }
  return rows
}

const rolesText = { owner: '本人', member: '已登记成员', visitor: '访客' }
const methodsText = {
  voiceprint: '声纹识别',
  unmatched: '声纹未匹配',
  unenrolled: '未登记声纹',
  unavailable: '声纹服务不可用',
  auto: '自动跟随最近语音',
  'auto-empty': '自动 · 暂无语音',
  'auto-guest': '自动 · 最近语音未识别',
  default: '默认本人',
  fixed: '指定身份',
  expired: '指定身份已失效',
}
const kinds = { voice: '语音', text: '文字', proactive: '主动问候', '': '未记录' }
const timestamp = (r) => r.start || r.end
const pad = (v) => String(v).padStart(2, '0')
function day(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}

function dateTime(at) {
  return at ? day(at) + ' ' + new Date(at).toTimeString().slice(0, 8) : '时间未记录'
}

function deliveredGreetings({ log = [], recent = [] }) {
  // Schedule keeps confirmed personal deliveries and a separate rolling result log.
  // Only an exact delivery timestamp links the two. Never infer text from context.
  const entries = new Map()
  const valid = (at) => Number.isSafeInteger(at) && at > 0 && time(at)
  for (const event of log.slice(-12)) {
    if (valid(event?.at) && ['定时问候已送达', '空闲问候已送达'].includes(event.reason))
      entries.set(event.at, '')
  }
  for (const item of recent.slice(-10)) {
    if (valid(item?.time) && typeof item.text === 'string' && item.text.trim())
      entries.set(item.time, item.text)
  }
  return Array.from(entries, ([at, output]) => ({
    start: at,
    end: at,
    kind: 'proactive',
    greeting: true,
    input: '',
    output,
  }))
}

function describe(r) {
  const s = r.speaker
  const role = rolesText[s?.role] || (r.kind === 'proactive' ? '桌宠' : '身份未记录')
  const name = [...new Set([s?.name, s?.alias].filter(Boolean))].join(' / ')
  const method = methodsText[s?.method]
  return {
    who: [role, name].filter(Boolean).join(' · '),
    how:
      !r.kind && !method ? '输入方式未记录' : [kinds[r.kind], method].filter(Boolean).join(' · '),
    label: r.model ? [r.provider, r.model].filter(Boolean).join(' / ') : '模型未记录',
  }
}

function indexThread(id, rows, revision) {
  rows.sort((a, b) => timestamp(a) - timestamp(b))
  const first = timestamp(rows[0])
  if (id === 'greetings') rows.reverse()
  let latest = 0
  const names = new Set()
  const models = new Set()
  const fields = rows.map((r) => {
    const { who, how, label } = describe(r)
    latest = Math.max(latest, r.start, r.end)
    names.add(who)
    models.add(label)
    return {
      day: day(timestamp(r)),
      model: label,
      kind: r.kind,
      role: r.kind === 'proactive' ? 'pet' : r.speaker?.role || 'missing',
      text: [r.input, r.output, who, how].map((v) => v.toLowerCase()),
    }
  })
  const title =
    id === 'greetings' ? '已送达的主动问候' : rows.find((r) => r.input)?.input || '未记录输入'
  const summary = {
    id,
    revision,
    latest,
    first,
    total: rows.length,
    title: title.replace(/\s+/g, ' ').trim().slice(0, 110),
    names: id === 'greetings' ? '仅保留近期记录' : [...names].join('、').slice(0, 200),
  }
  return { summary, models, fields, rows }
}

function matches(thread, filter) {
  const { query = '', kind = 'all', role, day, model } = filter
  if (!query && kind === 'all' && !role && !day && !model) return null
  const key = JSON.stringify([query, kind, role, day, model])
  if (thread.key === key) return thread.hits
  const needle = query.toLowerCase()
  const hits = []
  thread.fields.forEach((r, i) => {
    if (
      (kind === 'all' || r.kind === kind) &&
      (!role || r.role === role) &&
      (!day || r.day === day) &&
      (!model || r.model === model) &&
      (!needle || r.text.some((x) => x.includes(needle)))
    )
      hits.push(i)
  })
  thread.key = key
  thread.hits = hits
  return hits
}

const formatTurn = (r) =>
  r.greeting
    ? [dateTime(r.start), r.output].filter(Boolean).join('\n')
    : '输入\n' + r.input + '\n\n回复\n' + r.output
const listSize = 30
const bodySize = 20
const pageOf = (index, size) => Math.floor(index / size)

// One window, one scope. Keep the search index in memory only. No raw DSH events,
// unrelated fields or unrequested pages are sent to the history renderer.
export class HistoryIndex {
  constructor(root, sessions) {
    this.dir = join(root, 'run/history')
    this.greetingsPath = join(root, 'run/proactive-state.json')
    this.sessions = sessions
    this.revision = 0
    this.threads = new Map()
    this.skipped = new Set()
  }

  async updateGreetings() {
    const id = 'greetings'
    const previous = this.threads.get(id)
    const skipped = this.skipped.has(id)
    try {
      const rows = deliveredGreetings(JSON.parse((await localFile(this.greetingsPath)).toString()))
      this.skipped.delete(id)
      if (rows.length) {
        const next = indexThread(id, rows, this.revision + 1)
        if (JSON.stringify(previous?.rows) === JSON.stringify(next.rows)) return false
        this.threads.set(id, next)
        this.revision++
        return true
      }
    } catch (error) {
      if (error.code === 'ENOENT') this.skipped.delete(id)
      else this.skipped.add(id)
    }
    this.threads.delete(id)
    return !!previous || skipped !== this.skipped.has(id)
  }

  async update(name) {
    const [, uid] = session.exec(name)
    const id = uid.slice(8)
    try {
      const data = JSON.parse((await localFile(join(this.dir, name))).toString())
      if (data.uid !== uid || !Array.isArray(data.messages)) throw Error('HISTORY_RECORD')
      let source = []
      if (data.messages.some((m) => m?.role === 'human' && !m.model)) {
        this.paths ??= sessionIndex(this.sessions).catch(() => new Map())
        source = await metadata((await this.paths).get(uid), uid).catch(() => [])
      }
      const rows = turns(data.messages, source)
      if (rows.length) this.threads.set(id, indexThread(id, rows, ++this.revision))
      else this.threads.delete(id)
      this.skipped.delete(id)
    } catch (error) {
      this.threads.delete(id)
      if (error.code !== 'ENOENT') this.skipped.add(id)
    }
  }

  async load(archived = false) {
    this.archived = undefined
    this.threads.clear()
    this.skipped.clear()
    this.paths = null
    const names = await readdir(this.dir).catch((error) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const files = names.filter((name) => {
      const match = session.exec(name)
      return match && !!match[2] === archived
    })
    // Bound concurrent reads and zstd expansion even for large archives.
    const read = async () => {
      while (files.length) await this.update(files.pop())
    }
    await Promise.all(Array.from({ length: 4 }, read))
    if (!archived) await this.updateGreetings()
    this.archived = archived
  }

  async saved(uid) {
    if (uid === 'greetings' && this.archived === false) return this.updateGreetings()
    if (this.archived !== false || typeof uid !== 'string' || !session.test(uid + '.json'))
      return false
    await this.update(uid + '.json')
    return true
  }

  list({ filter = {}, page = 0, preferred } = {}) {
    const items = []
    const models = new Set()
    let count = 0
    for (const thread of this.threads.values()) {
      for (const model of thread.models) models.add(model)
      const hits = matches(thread, filter)
      const n = hits?.length ?? thread.summary.total
      if (!n) continue
      count += n
      items.push({ ...thread.summary, matched: hits?.length })
    }
    items.sort((a, b) => b.latest - a.latest || a.id.localeCompare(b.id))
    const selected = items.findIndex((t) => t.id === preferred)
    const pages = Math.ceil(items.length / listSize)
    page = selected < 0 ? Math.max(0, Math.min(page, pages - 1)) : pageOf(selected, listSize)
    return {
      items: items.slice(page * listSize, (page + 1) * listSize),
      page,
      pages,
      count,
      total: items.length,
      available: this.threads.size,
      models: [...models].sort(),
      skipped: this.skipped.size,
    }
  }

  thread({ id, revision }) {
    const thread = this.threads.get(id)
    if (!thread || thread.summary.revision !== revision) throw Error('HISTORY_CHANGED')
    return thread
  }

  body(request) {
    const thread = this.thread(request)
    const hits = matches(thread, request.filter || {})
    const { rows } = thread
    let turn = request.turn
    if (request.inputId !== undefined) {
      const id = request.inputId
      turn = rows.findIndex((r) => r.id === id)
      if (!id || turn < 0 || rows.findIndex((r, i) => i > turn && r.id === id) >= 0)
        throw Error('HISTORY_TURN')
    }
    const target = Math.max(0, Math.min(turn ?? hits?.[0] ?? 0, rows.length - 1))
    const offset = pageOf(target, bodySize) * bodySize
    return {
      ...(request.inputId === undefined ? {} : { turn }),
      offset,
      hits,
      rows: rows.slice(offset, offset + bodySize).map((r) => ({
        start: r.start,
        input: r.input,
        replies: r.replies || [{ content: r.output, at: r.end }],
        ...describe(r),
      })),
    }
  }

  copy(request) {
    const thread = this.thread(request)
    const { rows } = thread
    if (request.turn !== undefined) {
      const row = Number.isInteger(request.turn) && rows[request.turn]
      if (!row) throw Error('HISTORY_TURN')
      if (request.part === 'input') return row.input
      if (request.part === 'reply') {
        const replies = row.replies || [{ content: row.output }]
        const reply = Number.isInteger(request.reply) && replies[request.reply]
        if (!reply) throw Error('HISTORY_REPLY')
        return reply.content
      }
      return formatTurn(row)
    }
    const hits = request.onlyMatches ? matches(thread, request.filter || {}) : null
    if (request.onlyMatches && !hits?.length) throw Error('HISTORY_NO_MATCHES')
    const selected = hits ? hits.map((i) => rows[i]) : rows
    return selected.map(formatTurn).join('\n\n')
  }

  markdown(request) {
    const { rows, summary } = this.thread(request)
    // Literal blocks keep untrusted chat content (including image links) inert.
    const block = (text) => '    ' + text.replace(/\r\n?|\n/g, '\n    ')
    const parts =
      summary.id === 'greetings' ? ['# ' + summary.title] : ['# 对话历史', '会话 ' + summary.id]
    rows.forEach((r, i) => {
      const date = dateTime(timestamp(r))
      if (r.greeting) {
        parts.push('## ' + date)
        if (r.output) parts.push(block(r.output))
        return
      }
      const { who, how, label } = describe(r)
      parts.push(
        '## 第 ' + (i + 1) + ' 轮 · ' + date,
        block([who, how, label].join(' · ')),
        '### 输入',
        block(r.input || '未记录'),
        '### 回复',
        block(r.output || '未记录'),
      )
    })
    return parts.join('\n\n') + '\n'
  }
}

export async function conversations(root, sessions, archived = false) {
  const index = new HistoryIndex(root, sessions)
  await index.load(archived)
  const rows = []
  for (const [session, thread] of index.threads)
    for (const r of thread.rows) rows.push({ ...r, session })
  rows.sort((a, b) => timestamp(b) - timestamp(a))
  return { rows, skipped: index.skipped.size }
}
