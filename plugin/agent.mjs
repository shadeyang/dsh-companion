import { applyAccess } from './access.mjs'
import { workspace } from './workspace.mjs'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  readdirSync,
} from 'node:fs'
import { join, dirname } from 'node:path'
import { requireModel, selectForTurn, route } from './models.mjs'
import { desktop } from './desktop-client.mjs'

import { ask } from './turn.mjs'
export { ask, messageText } from './turn.mjs'
import { presentation } from './voice.mjs'
export { presentation }

const valid = /^session-[a-f0-9-]{36}$/
const inUse = new Set()

// Per-session view for the VTuber drawer. DSH alone owns the actual conversation context.
export class Dialogue {
  constructor(ctx, dir) {
    this.ctx = ctx
    this.dir = dir
    this.run = dirname(dir)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.fresh()
  }
  fresh(uid = 'session-' + randomUUID()) {
    this.record = { uid, messages: [] }
    inUse.add(this.record.uid)
  }
  path(id) {
    if (!valid.test(id)) throw new Error('BAD_SESSION')
    return join(this.dir, id + '.json')
  }
  hasHistory(id) {
    return existsSync(this.path(id))
  }
  history() {
    return readdirSync(this.dir)
      .filter((f) => f.endsWith('.json') && valid.test(f.slice(0, -5)))
      .map((f) => {
        const { uid, messages } = JSON.parse(readFileSync(join(this.dir, f)))
        const last = messages.at(-1)
        if (last?.role === 'ai') last.content = presentation(last.content).text
        return { uid, latest_message: last, timestamp: last.timestamp }
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
  }
  async select(id, newUid) {
    if (id === this.record.uid) {
      if (existsSync(this.path(id))) await this.refresh(this.record)
      return
    }
    if (id && inUse.has(id)) throw new Error('SESSION_BUSY')
    const next = id && JSON.parse(readFileSync(this.path(id)))
    if (next)
      for (const msg of next.messages)
        if (msg.role === 'ai') msg.content = presentation(msg.content).text
    if (id) inUse.add(id)
    try {
      if (next) await this.refresh(next)
      await this.close()
    } catch (e) {
      if (id) inUse.delete(id)
      throw e
    }
    if (next) this.record = next
    else this.fresh(newUid)
  }
  async archiveShared(id) {
    if (inUse.has(id) || !existsSync(this.path(id))) return false
    inUse.add(id)
    try {
      await desktop(this.run, { op: 'archive', id })
    } finally {
      inUse.delete(id)
    }
    return this.archive(id)
  }
  archive(id) {
    if (inUse.has(id)) return false
    const file = this.path(id)
    if (!existsSync(file)) return false
    renameSync(file, file + '.archived')
    return true
  }
  async refresh(record) {
    const result = await desktop(this.run, { op: 'read', id: record.uid })
    if (!result?.messages.length) return
    record.messages = result.messages.map((msg, i) => {
      if (msg.role === 'human') return msg
      const original = record.messages[i]
      const content = presentation(msg.content).text
      return { ...(original?.role === 'ai' ? original : {}), ...msg, content }
    })
  }
  async request(text, signal, onText, selected, character, options = {}) {
    this.lastAccess = null
    const selection = route(selected)
    const { uid: id } = this.record
    const resume = existsSync(this.path(id))
    const result = await desktop(
      this.run,
      {
        op: 'ask',
        id,
        text,
        resume,
        stream: !!onText || !!options.onProgress,
        selection,
        character,
        progress: !!options.onProgress,
        origin: options.fromPet ? 'companion-pet' : undefined,
      },
      signal,
      onText,
      options.onProgress,
    )
    if (result) {
      if (result.approvals) options.onConsent?.(result.approvals)
      return result.reply
    }
    // Desktop absent. Use the same DSH storage and release its writer lease after this turn.
    if (process.cwd() !== workspace(this.run)) throw new Error('WRONG_WORKSPACE')
    const agentOptions = await requireModel(this.ctx.llm, selection)
    signal.throwIfAborted()
    const handle = resume
      ? await this.ctx.agents.resume({ resumeSessionId: id, agentOptions })
      : await this.ctx.agents.create({ sessionId: id, meta: { cwd: process.cwd() }, agentOptions })
    try {
      signal.throwIfAborted()
      if (handle.agent.session.header.cwd !== process.cwd()) throw new Error('WRONG_WORKSPACE')
      selectForTurn(handle.agent, agentOptions)
      this.lastAccess = applyAccess(this.ctx, dirname(this.run), handle.agent)
      return await ask(this.ctx, handle.agent, text, signal, onText, character, {
        onProgress: options.onProgress,
        fromPet: options.fromPet,
        run: this.run,
        onConsent: options.onConsent,
      })
    } finally {
      await handle.dispose()
    }
  }
  remember(query, reply, speaker) {
    const line = (role, content, extra = {}) => ({
      id: randomUUID(),
      role,
      type: 'text',
      content,
      timestamp: new Date().toISOString(),
      ...extra,
    })
    this.record.messages.push(line('human', query), line('ai', reply, speaker))
    const file = this.path(this.record.uid)
    writeFileSync(file + '.part', JSON.stringify(this.record), { mode: 0o600 })
    renameSync(file + '.part', file)
  }
  async close() {
    inUse.delete(this.record.uid)
  }
}
