import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readPreference, writePreference } from './approval-mode.mjs'
import { material, extract } from './learning.mjs'
import { validEvent } from './soul.mjs'

const setting = (root) => join(root, 'run/auto-reflection.json')
export const automatic = (root) => readPreference(setting(root))?.enabled === true
export const setAutomatic = (root, enabled) =>
  writePreference(setting(root), { enabled: enabled === true })

export function interpret(text, rows, at) {
  const result = JSON.parse(
    text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  )
  if (!Array.isArray(result?.items) || !result.items.length || result.items.length > rows.length)
    throw Error('INVALID_REFLECTION')
  const mapped = new Map()
  for (const item of result.items) {
    if (!Number.isInteger(item?.i) || !rows[item.i] || mapped.has(item.i))
      throw Error('INVALID_REFLECTION')
    mapped.set(item.i, extract(rows[item.i], item, at))
  }
  return mapped
}

export class Reflection {
  constructor(soul, ask) {
    this.soul = soul
    this.ask = ask
    this.status = join(soul.dir, 'reflection.json')
    this.next = Date.now() + 45000
  }
  stop() {
    this.controller?.abort()
  }
  tick(ready, now = Date.now()) {
    if (!ready) {
      this.next = Math.max(this.next, now + 45000)
      return
    }
    if (this.controller || now < this.next) return
    this.next = now + 60000
    if (!this.soul.enabled() || !automatic(this.soul.root)) return
    return this.run(false, now).catch(() => {})
  }
  async run(manual = true, now = Date.now()) {
    const soul = this.soul
    if (this.controller) throw Error('BUSY')
    if (!soul.enabled() || (!manual && !automatic(soul.root))) throw Error('PAUSED')
    const last = readPreference(this.status) || {}
    if (!manual && now - last.attempt < (last.error ? 30 : 120) * 60000) return
    const state = soul.state()
    const rows = state.active
      .filter(
        (r) =>
          !r.insight &&
          r.time <= now &&
          now - r.time <= 90 * 86400000 &&
          r.kind !== 'topic' &&
          material(r, validEvent),
      )
      .slice(-8)
    if (!rows.length || (!manual && rows.length < 3 && now - rows[0].time < 6 * 3600000))
      return { count: 0 }
    const controller = (this.controller = new AbortController())
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(55000)])
    const generation = soul.generation()
    try {
      writePreference(this.status, { attempt: now, error: true })
      const data = { items: rows.map((r, i) => ({ i, date: r.date, ...material(r, validEvent) })) }
      const answer = await this.ask('reflection', data, signal)
      signal.throwIfAborted()
      const insights = interpret(answer, rows, now)
      if (
        !soul.enabled() ||
        (!manual && !automatic(soul.root)) ||
        generation !== soul.generation() ||
        soul.state().version !== state.version
      )
        throw Error('STALE')
      let count = 0
      for (const [i, insight] of insights) {
        const row = rows[i]
        const file = join(soul.folder, row.id + '.json')
        if (JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) !== JSON.stringify(row)) continue
        const tmp = join(soul.folder, '.' + randomUUID())
        writeFileSync(tmp, JSON.stringify({ ...row, insight }), { flag: 'wx', mode: 0o600 })
        renameSync(tmp, file)
        count++
      }
      soul.cache = undefined
      writePreference(this.status, { attempt: now, count })
      return { count }
    } finally {
      this.controller = undefined
    }
  }
}
