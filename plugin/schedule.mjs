import { guestSession } from './speakers.mjs'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { greetingKey } from './soul.mjs'
const pad = (n) => String(n).padStart(2, '0')
const hour = (v, d) => (Number.isInteger(v) && v >= 0 && v < 24 ? v : d)
const quiet = (h, a, b) => (a === b ? false : a < b ? h >= a && h < b : h >= a || h < b)
export function decide(opts, state, idle, now) {
  const date = new Date(now)
  const today = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
  const h = date.getHours(),
    hhmm = pad(h) + ':' + pad(date.getMinutes())
  if (
    opts.allowProactiveSpeak !== true ||
    idle < 5000 ||
    quiet(h, hour(opts.quietStart, 22), hour(opts.quietEnd, 8))
  )
    return
  const count = state.day === today ? state.count : 0
  if (count >= 3 || (state.last && now - state.last < 30 * 60000)) return
  const daily = opts.daily === true && opts.dailyTime === hhmm && state.dailyDay !== today
  const after = Math.max(30, Math.min(86400, Number(opts.idleSecondsToSpeak) || 1800))
  if (!daily && (opts.onIdle === false || idle < after * 1000 || state.awaiting)) return
  return {
    day: today,
    count: count + 1,
    last: now,
    dailyDay: daily ? today : state.dailyDay,
    awaiting: true,
  }
}
const occupied = (p) => p.busy || p.ackTimer || p.checkingVoice || p.samples.length
const revision = (p) => (p.soul?.enabled() ? p.soul.state().version : 'off')
const activePeer = (p, now) =>
  p.lease &&
  p.idleSince &&
  now <= p.lease.until &&
  p.ws.readyState === 1 &&
  !guestSession(p.dialogue?.record?.uid)
export class Schedule {
  constructor(root, initiative, clock = Date.now) {
    this.initiative = initiative
    this.clock = clock
    this.path = join(root, 'run/proactive-state.json')
    this.state = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : {}
  }
  save(state) {
    writeFileSync(this.path + '.part', JSON.stringify(state), { mode: 0o600 })
    renameSync(this.path + '.part', this.path)
    this.state = state
  }
  cancel(peer) {
    if (!peer || this.pending?.peer === peer) this.pending?.controller.abort()
  }
  touch(peer) {
    this.cancel(peer)
    peer.idleSince = 0
    if (this.state.awaiting) this.save({ ...this.state, awaiting: false })
  }
  presence(peer, opts, now = Date.now()) {
    peer.availableUntil = peer.streaming && opts?.ready === true ? now + 13000 : 0
    if (!peer.streaming || opts?.allowProactiveSpeak !== true || opts.ready !== true) {
      this.cancel(peer)
      peer.lease = undefined
      peer.idleSince = 0
      return
    }
    if (!peer.idleSince || now > peer.lease?.until) {
      this.cancel(peer)
      peer.idleSince = now
    }
    const {
      allowProactiveSpeak,
      onIdle,
      idleSecondsToSpeak,
      daily,
      dailyTime,
      quietStart,
      quietEnd,
    } = opts
    peer.lease = {
      until: now + 13000,
      activity: opts.activity,
      opts: {
        allowProactiveSpeak,
        onIdle,
        idleSecondsToSpeak,
        daily,
        dailyTime,
        quietStart,
        quietEnd,
      },
    }
  }
  tick(peers, now = this.clock()) {
    if (this.pending || !this.initiative || now < this.retry || [...peers].some(occupied)) return
    for (const p of peers) {
      if (!activePeer(p, now)) continue
      const next = decide(p.lease.opts, this.state, now - p.idleSince, now)
      if (!next || (this.state.attemptDay === next.day && this.state.attempts >= 6)) continue
      return this.generate(peers, p, next, now)
    }
  }
  async generate(peers, p, next, now) {
    const controller = new AbortController()
    this.pending = { peer: p, controller }
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(32000)])
    const start = this.clock()
    const id = p.dialogue?.record?.uid
    const generation = p.generation,
      model = p.choice?.selected
    this.retry = now + 300000
    try {
      const version = revision(p)
      this.save({
        ...this.state,
        attemptDay: next.day,
        attempts: this.state.attemptDay === next.day ? this.state.attempts + 1 : 1,
      })
      const recent = Array.isArray(this.state.recent) ? this.state.recent.slice(-10) : []
      const result = await this.initiative.compose(p, next, recent, signal)
      const at = now + Math.max(0, this.clock() - start)
      if (
        !result ||
        signal.aborted ||
        ![...peers].includes(p) ||
        [...peers].some(occupied) ||
        !activePeer(p, at) ||
        p.generation !== generation ||
        model !== p.choice?.selected ||
        id !== p.dialogue?.record?.uid ||
        version !== revision(p) ||
        quiet(
          new Date(at).getHours(),
          hour(p.lease.opts.quietStart, 22),
          hour(p.lease.opts.quietEnd, 8),
        )
      )
        return
      const { text, raw, topic, subjects } = result
      const context = { session: greetingKey(id), version, time: at, text }
      this.save({
        ...this.state,
        ...next,
        last: at,
        recent: [...recent, { text, topic, time: at, subjects }].slice(-10),
        context,
      })
      p.idleSince = 0
      return await p.turn({ push: true, proactive: true, text: raw })
    } catch {
      if (!controller.signal.aborted) console.warn('[companion] skipped unavailable greeting')
    } finally {
      this.pending = undefined
    }
  }
}
