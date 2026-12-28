import { guestSession } from './speakers.mjs'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { greetingKey } from './soul.mjs'

const minute = 60000
const pad = (n) => String(n).padStart(2, '0')
const day = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
const hour = (v, d) => (Number.isInteger(v) && v >= 0 && v < 24 ? v : d)
const quiet = (h, a, b) => (a === b ? false : a < b ? h >= a && h < b : h >= a || h < b)
const bounded = (n, fallback, min, max) =>
  Math.max(min, Math.min(max, Math.round(Number(n)) || fallback))
const limit = (opts) => bounded(opts?.dailyLimit, 3, 1, 8)
const inQuietHours = (opts, date) =>
  quiet(date.getHours(), hour(opts.quietStart, 22), hour(opts.quietEnd, 8))
const timeLabel = (t) => pad(new Date(t).getHours()) + ':' + pad(new Date(t).getMinutes())

// A scheduled greeting has a short catch-up window on the same local date.
// Use wall-clock minutes so that a sleeping Mac never replays a previous day's alarms.
function evaluate(opts, state, idle, now) {
  const date = new Date(now),
    today = day(date)
  if (!opts.allowProactiveSpeak) return '已关闭'
  if (inQuietHours(opts, date)) return '免打扰时段'
  const count = state.day === today ? state.count || 0 : 0
  if (count >= limit(opts)) return '今日问候已达上限'
  if (state.pauseUntil > now) return '暂不打扰至 ' + timeLabel(state.pauseUntil)
  if (state.retryAt > now) return '稍后再评估 · ' + timeLabel(state.retryAt)
  const gap = bounded(opts.cooldownMinutes, 30, 10, 240) * minute
  if (state.last && now - state.last < gap) return '间隔至 ' + timeLabel(state.last + gap)
  if (idle < 5000) return '等待对话空闲'
  const [h, m] = String(opts.dailyTime).split(':').map(Number)
  const elapsed = date.getHours() * 60 + date.getMinutes() - h * 60 - m
  const daily =
    opts.daily === true &&
    h >= 0 &&
    h < 24 &&
    m >= 0 &&
    m < 60 &&
    elapsed >= 0 &&
    elapsed < 60 &&
    state.dailyDay !== today
  if (!daily) {
    if (opts.onIdle === false) return opts.daily ? '等待每日问候时段' : '未启用触发方式'
    if (state.awaiting && (!state.day || state.day === today)) return '等你回应，暂不追问'
    const after = bounded(opts.idleSecondsToSpeak, 1800, 30, 86400) * 1000
    // The configured idle time is a floor. Back off after a late reply or interruption.
    const wait = state.paceUntil > now ? Math.min(86400000, after * 2 + 5 * minute) : after
    if (idle < wait) return state.paceUntil > now ? '放慢问候节奏' : '等待对话空闲'
  }
  return {
    day: today,
    count: count + 1,
    last: now,
    dailyDay: daily ? today : state.dailyDay,
    awaiting: true,
    daily,
  }
}
export function decide(opts, state, idle, now) {
  const result = evaluate(opts, state, idle, now)
  return typeof result === 'string' ? undefined : result
}
const occupied = (p) => p.busy || p.ackTimer || p.checkingVoice || p.samples?.length
const guest = (p) => guestSession(p.dialogue?.record?.uid)
const revision = (p) => (!guest(p) && p.soul?.enabled() ? p.soul.state().version : 'off')
const available = (p, now) =>
  p.lease &&
  p.idleSince &&
  now <= p.lease.until &&
  p.ws.readyState === 1 &&
  (!guest(p) || p.lease.opts.allowOthers === true) &&
  p.lease.activity !== 'away'
const reasons = {
  MODEL_UNAVAILABLE: '所选模型不可用',
  MODEL_CHANGED: '模型已切换',
  HOST_UNAVAILABLE: 'DSH 暂不可用',
  INCOMPLETE_COMPLETION: '模型输出不完整',
  UNEXPECTED_COMPLETION: '模型返回工具请求',
  INVALID_COMPLETION: '模型输出无效',
  TRANSPORT: '模型连接失败',
  BAD_REQUEST: '问候材料无效',
}
const failureLabel = (err) =>
  Object.hasOwn(reasons, err?.message) ? reasons[err.message] : '生成失败'

export class Schedule {
  constructor(root, initiative, clock = Date.now) {
    this.initiative = initiative
    this.clock = clock
    this.path = join(root, 'run/proactive-state.json')
    this.state = existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : {}
    this.status = '等待桌宠连接'
    // Earlier versions spent attempts before a model answered. Keep only deliveries.
    delete this.state.attemptDay
    delete this.state.attempts
  }
  save(state) {
    writeFileSync(this.path + '.part', JSON.stringify(state), { mode: 0o600 })
    renameSync(this.path + '.part', this.path)
    this.state = state
  }
  record(reason, now, patch = {}) {
    const log = [...(this.state.log || []), { at: now, reason }].slice(-12)
    try {
      this.save({ ...this.state, ...patch, log })
    } catch {
      this.state = { ...this.state, ...patch, log }
      this.status = '问候记录保存失败，本次仅保存在内存'
      return
    }
    this.status = reason
  }
  summary(peer, now = this.clock()) {
    return {
      status: this.status,
      count: this.state.day === day(new Date(now)) ? this.state.count : 0,
      limit: peer?.greetingLimit ?? limit(peer?.lease?.opts),
      log: (this.state.log || [])
        .slice(-6)
        .reverse()
        .map((e) => day(new Date(e.at)).slice(5) + ' ' + timeLabel(e.at) + ' · ' + e.reason),
    }
  }
  cancel(peer) {
    if (!peer || this.pending?.peer === peer) this.pending?.controller.abort()
  }
  touch(peer, text = '', now = this.clock()) {
    this.cancel(peer)
    peer.idleSince = 0
    const s = this.state
    const owner = !guest(peer)
    const pause =
      owner &&
      /(?:别|不要|不用|不想|先不)(?:再|主动|来)?(?:打扰|问候|聊天|说话|找我|聊了)|让我静静|我在忙|等会儿?再聊/.test(
        text,
      )
    const resume =
      owner && /可以(?:继续|主动)?(?:聊|说话|问候)|我忙完了|我回来啦|我回来了/.test(text)
    const late = s.awaiting && now - s.last > 10 * minute
    if (!s.awaiting && !pause && !resume) return
    const responded = !s.waitingFor || (owner ? s.waitingFor === 'owner' : s.waitingFor === 'other')
    if (!responded && !pause && !resume) return
    const patch = {
      ...(responded && { awaiting: false }),
      ...(owner && { paceUntil: late || pause ? now + 3 * 3600000 : 0 }),
      ...(pause ? { pauseUntil: now + 2 * 3600000 } : resume ? { pauseUntil: 0 } : {}),
    }
    if (pause || resume) this.record(pause ? '已暂停问候两小时' : '已恢复问候', now, patch)
    else {
      try {
        this.save({ ...s, ...patch })
      } catch {
        this.state = { ...s, ...patch }
      }
    }
  }
  presence(peer, opts, now = Date.now()) {
    peer.greetingLimit = limit(opts)
    peer.availableUntil = peer.streaming && opts?.ready === true ? now + 13000 : 0
    if (
      !peer.streaming ||
      opts?.allowProactiveSpeak !== true ||
      opts.ready !== true ||
      opts.activity === 'locked'
    ) {
      this.cancel(peer)
      peer.lease = undefined
      peer.idleSince = 0
      this.status = !opts?.allowProactiveSpeak
        ? '已关闭'
        : opts.activity === 'locked'
          ? '屏幕已锁定'
          : '窗口隐藏、正在输入或忙碌'
      return
    }
    if (opts.activity === 'away') this.cancel(peer)
    if (!peer.idleSince || now > peer.lease?.until) {
      this.cancel(peer)
      peer.idleSince = now
    }
    if (peer.lease?.activity === 'away' && opts.activity !== 'away') peer.returnedAt = now
    if (guest(peer) && !opts.allowOthers) this.cancel(peer)
    const {
      allowProactiveSpeak,
      onIdle,
      idleSecondsToSpeak,
      daily,
      dailyTime,
      quietStart,
      quietEnd,
      dailyLimit,
      cooldownMinutes,
      allowOthers,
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
        dailyLimit,
        cooldownMinutes,
        allowOthers,
      },
    }
  }
  tick(peers, now = this.clock()) {
    if (this.pending || !this.initiative) return
    if ([...peers].some(occupied)) {
      this.status = '对话或播报进行中'
      return
    }
    for (const p of peers) {
      if (!available(p, now)) {
        if (p.lease)
          this.status =
            now > p.lease.until
              ? '等待重新连接'
              : p.lease.activity === 'away'
                ? '长时间无操作，等待回来'
                : '仅向本人问候'
        continue
      }
      if (now - p.returnedAt < 15000) {
        this.status = '刚回来，稍后再问候'
        continue
      }
      const next = evaluate(p.lease.opts, this.state, now - p.idleSince, now)
      if (typeof next === 'string') {
        this.status = next
        continue
      }
      return this.generate(peers, p, next, now)
    }
  }
  async generate(peers, p, next, now) {
    const controller = new AbortController()
    this.pending = { peer: p, controller }
    this.status = '正在判断是否适合开口'
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(32000)])
    const start = this.clock(),
      time = () => now + Math.max(0, this.clock() - start)
    const id = p.dialogue?.record?.uid,
      generation = p.generation,
      model = p.choice?.selected
    const settings = JSON.stringify(p.lease.opts)
    const other = guest(p)
    const defer = (label, minutes) =>
      this.record(label, time(), { retryAt: time() + minutes * minute, failures: 0 })
    try {
      const version = revision(p)
      // No private history, learned personality or weather crosses to a non-owner session.
      const history = other ? this.publicRecent : this.state.recent
      const recent = Array.isArray(history) ? history.slice(-10) : []
      const result = await this.initiative.compose(
        p,
        { ...next, slow: !other && this.state.paceUntil > now },
        recent,
        signal,
      )
      const at = time()
      if (
        controller.signal.aborted ||
        ![...peers].includes(p) ||
        [...peers].some(occupied) ||
        !available(p, at) ||
        p.generation !== generation ||
        model !== p.choice?.selected ||
        id !== p.dialogue?.record?.uid ||
        version !== revision(p) ||
        settings !== JSON.stringify(p.lease.opts) ||
        inQuietHours(p.lease.opts, new Date(at)) ||
        day(new Date(at)) !== next.day
      )
        return defer('状态变化，已取消', 2)
      signal.throwIfAborted()
      if (!result) return defer('内容重复或未通过筛选', 30)
      if (result.silent) return defer('当前更适合安静陪伴', 45)
      const { text, raw, topic, subjects, followUp, tone } = result
      p.idleSince = 0
      this.status = '等待送达确认'
      // Commit only on the matching renderer receipt, never on a generated draft.
      let settled = false
      const acknowledge = (outcome) => {
        if (settled) return
        settled = true
        const delivered = time()
        if (outcome !== 'played' && outcome !== 'displayed')
          return defer(outcome === 'interrupted' ? '播报被打断' : '未收到送达确认', 15)
        const { daily, ...counts } = next
        if (other)
          this.publicRecent = [...recent, { text, topic, subjects, time: delivered }].slice(-5)
        const details = other
          ? {}
          : {
              recent: [...recent, { text, topic, time: delivered, subjects, followUp, tone }].slice(
                -10,
              ),
              context: { session: greetingKey(id), version, time: delivered, text },
            }
        this.record((daily ? '定时' : '空闲') + '问候已送达', delivered, {
          ...counts,
          ...details,
          waitingFor: other ? 'other' : 'owner',
          last: delivered,
          retryAt: 0,
          failures: 0,
        })
      }
      await p.turn({ push: true, proactive: true, text: raw, acknowledge })
      if (!settled && !p.ackTimer) acknowledge('unconfirmed')
    } catch (err) {
      if (controller.signal.aborted) return defer('状态变化，已取消', 2)
      const failures = Math.min(5, (this.state.failures || 0) + 1)
      const wait = [5, 15, 30, 60, 120][failures - 1]
      this.record(signal.aborted ? '生成超时' : failureLabel(err), time(), {
        failures,
        retryAt: time() + wait * minute,
      })
    } finally {
      this.pending = undefined
    }
  }
}
