import { guestSession } from './speakers.mjs'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { familiar } from './growth.mjs'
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
export function greeting(soul, state) {
  const hour = new Date(state.last).getHours()
  const hi =
    hour < 6
      ? '夜深了'
      : hour < 11
        ? '早上好'
        : hour < 14
          ? '中午好'
          : hour < 18
            ? '下午好'
            : '晚上好'
  const options = [
    '忙了一阵，要不要一起放松一下？',
    '今天有没有一件想和我分享的小事？',
    '我在这儿呢。要不要听一个小故事？',
  ]
  if (soul?.enabled()) {
    const topics = familiar(soul.state().active, state.last)
    const topic = topics[(state.count - 1) % topics.length]
    if (topic) return hi + '，上次聊到过' + topic + '，今天还想接着聊吗？'
  }
  return hi + '，' + options[(state.count - 1 + new Date(state.last).getDate()) % options.length]
}
// A live renderer lease is required. No user turn, remote model or tool is
// dispatched by a timer. Only our DSH bridge can deliver a local voice push.
export class Schedule {
  constructor(root) {
    this.path = join(root, 'run/proactive-state.json')
    this.state = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : {}
  }
  save(state) {
    writeFileSync(this.path + '.part', JSON.stringify(state), { mode: 0o600 })
    renameSync(this.path + '.part', this.path)
    this.state = state
  }
  touch(peer) {
    peer.idleSince = 0
    if (this.state.awaiting) this.save({ ...this.state, awaiting: false })
  }
  presence(peer, opts, now = Date.now()) {
    if (!peer.streaming || opts?.allowProactiveSpeak !== true || opts.ready !== true) {
      peer.lease = undefined
      peer.idleSince = 0
      return
    }
    if (!peer.idleSince || now > peer.lease?.until) peer.idleSince = now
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
  tick(peers, now = Date.now()) {
    for (const p of peers) if (p.busy || p.ackTimer || p.checkingVoice || p.samples.length) return
    for (const p of peers) {
      if (!p.lease || !p.idleSince || now > p.lease.until || p.ws.readyState !== 1) continue
      const next = decide(p.lease.opts, this.state, now - p.idleSince, now)
      if (!next) continue
      if (guestSession(p.dialogue?.record?.uid)) continue
      const text = greeting(p.soul, next)
      this.save(next)
      p.idleSince = 0
      return p.turn({ push: true, proactive: true, text })
    }
  }
}
