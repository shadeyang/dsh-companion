import { feedback, greetingRequest } from './greeting-rules.mjs'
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
const budget = (opts) => bounded(opts?.dailyCallLimit, 6, 1, 24)
const calls = (state, today) => (state.callDay === today ? state.calls || 0 : 0)
const inQuietHours = (opts, date) =>
  quiet(date.getHours(), hour(opts.quietStart, 22), hour(opts.quietEnd, 8))
const deadline = (at, now) =>
  (day(new Date(at)) === day(new Date(now)) ? '' : '明天 ') + timeLabel(at)
const timeLabel = (t) => pad(new Date(t).getHours()) + ':' + pad(new Date(t).getMinutes())

// A scheduled greeting has a short catch-up window on the same local date.
// Use wall-clock minutes so that a sleeping Mac never replays a previous day's alarms.
function evaluate(opts, state, idle, now) {
  const date = new Date(now),
    today = day(date)
  if (!opts.allowProactiveSpeak) return '已关闭'
  if (state.pauseUntil > now) return '暂不打扰至 ' + deadline(state.pauseUntil, now)
  if (inQuietHours(opts, date))
    return '免打扰时段 · ' + pad(hour(opts.quietEnd, 8)) + ':00 后再判断'
  const count = state.day === today ? state.count || 0 : 0
  if (count >= limit(opts)) return '今日问候已达上限 · 明天重置'
  if (calls(state, today) >= budget(opts)) return '今日调用预算已用完 · 明天重置'
  if (state.retryAt > now) return '稍后再评估 · ' + deadline(state.retryAt, now)
  const gap = bounded(opts.cooldownMinutes, 30, 10, 240) * minute
  if (state.last && now - state.last < gap) return '间隔至 ' + deadline(state.last + gap, now)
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
    opts.skippedDay !== today &&
    state.dailyDay !== today
  if (!daily) {
    if (opts.onIdle === false)
      return opts.daily ? '等待每日问候时段 · ' + opts.dailyTime : '未启用触发方式'
    if (state.awaiting && (!state.day || state.day === today)) return '等你回应，暂不追问'
    const after = bounded(opts.idleSecondsToSpeak, 1800, 30, 86400) * 1000
    // The configured idle time is a floor. Back off after a late reply or interruption.
    const slow = opts.adaptive !== false && (state.paceUntil > now || state.briefUntil > now)
    const wait = slow ? Math.min(86400000, after * 2 + 5 * minute) : after
    if (idle < wait)
      return (
        (slow ? '放慢问候节奏' : '等待对话空闲') +
        ' · ' +
        deadline(now + wait - idle, now) +
        ' 后再判断'
      )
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
function blocked(p, state, now) {
  if (now > p.lease.until) return '等待重新连接'
  if (guest(p) && p.lease.opts.allowOthers !== true) return '仅向本人问候'
  if (p.lease.activity === 'away') return '长时间无操作，等待回来'
  if (p.lease.activity === 'fullscreen') return '全屏中，退出后再判断'
  if (p.lease.activity === 'active') {
    if (state.focus && !guest(p)) return '工作时少打扰，等待键鼠空闲'
    if (now - p.activeSince >= 45000) return '持续操作中，等待键鼠空闲'
  }
}
const available = (p, state, now) =>
  p.lease && p.idleSince && p.ws.readyState === 1 && !blocked(p, state, now)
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
    return true
  }
  summary(peer, now = this.clock()) {
    const today = day(new Date(now))
    const used = calls(this.state, today)
    const maximum = peer?.greetingBudget ?? budget(peer?.lease?.opts)
    const delivered = this.state.day === today ? this.state.count : 0
    const cap = peer?.greetingLimit ?? limit(peer?.lease?.opts)
    return {
      status: this.status,
      calls: used,
      budget: maximum,
      pause: this.state.pauseUntil > now ? deadline(this.state.pauseUntil, now) : undefined,
      focus: this.state.focus === true,
      retry:
        used < maximum && delivered < cap && this.state.retryAt > now
          ? deadline(this.state.retryAt, now)
          : undefined,
      brief: peer?.adaptive !== false && this.state.briefUntil > now,
      count: delivered,
      limit: cap,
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
    const command = greetingRequest(text, now)
    if (command?.reminder) return command.reply
    if (
      command &&
      owner &&
      (command.patch.pauseUntil !== 0 || s.pauseUntil > now || text.includes('恢复'))
    ) {
      const patch = { ...command.patch, ...(s.waitingFor !== 'other' && { awaiting: false }) }
      const saved = this.record(command.reply.split(/[。，]/)[0], now, patch)
      return saved ? command.reply : '设置只在本次运行中生效，未能保存到本机。'
    }
    const responded = !s.waitingFor || (owner ? s.waitingFor === 'owner' : s.waitingFor === 'other')
    if (!s.awaiting || !responded) return
    const late = now - s.last > 10 * minute
    const patch = { awaiting: false }
    if (owner && !s.ignoreRecorded && peer.adaptive !== false)
      Object.assign(patch, feedback(s, late ? 'ignored' : 'reply', now))
    try {
      this.save({ ...s, ...patch })
    } catch {
      this.state = { ...s, ...patch }
    }
  }
  presence(peer, opts, now = this.clock()) {
    if (opts?.companionQuiet || peer.companionQuiet) {
      const d = new Date(now)
      const [h, m] = String(opts?.dailyTime).split(':').map(Number)
      const delta = d.getHours() * 60 + d.getMinutes() - h * 60 - m
      if (delta >= 0 && delta < 60) peer.skippedDay = day(d)
    }
    peer.companionQuiet = opts?.companionQuiet === true
    peer.greetingLimit = limit(opts)
    peer.greetingBudget = budget(opts)
    peer.adaptive = opts?.adaptive !== false
    peer.availableUntil = peer.streaming && opts?.ready === true ? now + 13000 : 0
    if (
      !peer.streaming ||
      peer.companionQuiet ||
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
    if (opts.activity !== 'active' || peer.lease?.activity !== 'active' || now > peer.lease.until)
      peer.activeSince = now
    if (!peer.idleSince || now > peer.lease?.until) {
      this.cancel(peer)
      peer.idleSince = now
    }
    if (peer.lease?.activity === 'away' && opts.activity !== 'away') peer.returnedAt = now
    const {
      allowProactiveSpeak,
      onIdle,
      idleSecondsToSpeak,
      daily,
      dailyTime,
      quietStart,
      quietEnd,
      dailyLimit,
      dailyCallLimit,
      adaptive,
      cooldownMinutes,
      allowOthers,
    } = opts
    peer.lease = {
      until: now + 13000,
      activity: opts.activity,
      opts: {
        skippedDay: peer.skippedDay,
        allowProactiveSpeak,
        onIdle,
        idleSecondsToSpeak,
        daily,
        dailyTime,
        quietStart,
        quietEnd,
        dailyLimit,
        dailyCallLimit,
        adaptive,
        cooldownMinutes,
        allowOthers,
      },
    }
    if (blocked(peer, this.state, now)) this.cancel(peer)
  }
  tick(peers, now = this.clock()) {
    if (this.pending || !this.initiative) return
    if ([...peers].some(occupied)) {
      this.status = '对话或播报进行中'
      return
    }
    for (const p of peers) {
      if (!available(p, this.state, now)) {
        if (p.lease) this.status = blocked(p, this.state, now) || '等待桌宠就绪'
        continue
      }
      const s = this.state
      if (
        !guest(p) &&
        s.awaiting &&
        s.waitingFor === 'owner' &&
        !s.ignoreRecorded &&
        now - s.last > 10 * minute &&
        p.adaptive
      ) {
        this.record('上次未回应，放慢问候节奏', now, {
          ...feedback(s, 'ignored', s.last + 10 * minute),
          ignoreRecorded: true,
        })
      }
      if (now - p.returnedAt < 15000) {
        this.status = '刚回来，稍后再问候'
        continue
      }
      const opts = p.lease.opts
      const next = evaluate(
        guest(p) ? { ...opts, adaptive: false } : opts,
        this.state,
        now - p.idleSince,
        now,
      )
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
      // Charge each submitted attempt (including replacement drafts) before dispatch.
      // Recheck after weather lookup or an earlier completion, not just on the timer tick.
      const valid = (at) =>
        !signal.aborted &&
        version === revision(p) &&
        [...peers].includes(p) &&
        ![...peers].some(occupied) &&
        available(p, this.state, at) &&
        p.generation === generation &&
        model === p.choice?.selected &&
        id === p.dialogue?.record?.uid &&
        settings === JSON.stringify(p.lease.opts) &&
        !inQuietHours(p.lease.opts, new Date(at)) &&
        day(new Date(at)) === next.day
      const charge = () => {
        if (!valid(time())) {
          controller.abort()
          return false
        }
        const used = calls(this.state, next.day)
        if (used >= budget(p.lease.opts)) return false
        if (p.choice && !model) throw Error('MODEL_UNAVAILABLE')
        this.save({ ...this.state, callDay: next.day, calls: used + 1 })
        return true
      }
      const adaptive = !other && p.adaptive
      const result = await this.initiative.compose(
        p,
        {
          ...next,
          slow: adaptive && this.state.paceUntil > now,
          brief: adaptive && this.state.briefUntil > now,
        },
        recent,
        signal,
        charge,
      )
      const at = time()
      signal.throwIfAborted()
      if (!valid(at)) return defer('状态变化，已取消', 2)
      if (result?.exhausted) return this.record('今日调用预算已用完 · 明天重置', at)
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
        if (outcome === 'stopped' && adaptive) {
          const patch = feedback(this.state, 'stopped', delivered)
          return this.record(
            patch.streak >= 2 ? '连续停止朗读，后续问候将简短' : '已停止问候朗读',
            delivered,
            {
              ...patch,
              retryAt: delivered + 15 * minute,
              failures: 0,
            },
          )
        }
        if (outcome !== 'played' && outcome !== 'displayed')
          return defer(
            outcome === 'interrupted' || outcome === 'stopped' ? '播报被打断' : '未收到送达确认',
            15,
          )
        const { daily, ...counts } = next
        const receivedDay = day(new Date(delivered))
        if (receivedDay !== counts.day) {
          counts.day = receivedDay
          counts.count = 1
        }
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
          ignoreRecorded: false,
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
