import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { guestSession } from './speakers.mjs'

function number(s) {
  if (/^\d+$/.test(s)) return Number(s)
  const digit = (v) => '零一二三四五六七八九'.indexOf(v.replace('两', '二'))
  if (s.length === 1 && s !== '十') return digit(s)
  const m = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(s)
  return m ? (m[1] ? digit(m[1]) : 1) * 10 + (m[2] ? digit(m[2]) : 0) : NaN
}

// Interpret local wall time once. Missing, ambiguous and elapsed times require a picker.
export function parseTime(value, now = Date.now()) {
  const s = value.replace(/\s/g, '')
  if (/^半个?小时后$/.test(s)) return now + 30 * 60000
  const relative = /^([0-9一二两三四五六七八九十]+)(分钟|小时)后$/.exec(s)
  if (relative) {
    const n = number(relative[1])
    return n > 0 && n <= 1440 ? now + n * (relative[2] === '分钟' ? 60000 : 3600000) : null
  }
  const match =
    /^(今天|明天|后天|周[一二三四五六日天])?(早上|上午|中午|下午|晚上)?([\d零一二两三四五六七八九十]+)(?:点(半|[\d一二三四五六七八九十]+分)?|[:：](\d\d))$/.exec(
      s,
    )
  if (!match) return null
  const [, day, period, raw, part, minutes] = match
  let h = number(raw)
  const m = minutes ? Number(minutes) : part === '半' ? 30 : part ? number(part.slice(0, -1)) : 0
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59)
    return null
  if (period && (h < 1 || h > 12)) return null
  if (!period && !minutes && h <= 12) return null
  if (period === '中午' && h !== 12) return null
  if (period && period !== '中午' && h === 12) return null
  if (period === '下午' || period === '晚上') h += 12
  const d = new Date(now)
  const offset = day?.startsWith('周')
    ? ('日一二三四五六天'.indexOf(day[1]) - d.getDay() + 7) % 7
    : day === '明天'
      ? 1
      : day === '后天'
        ? 2
        : 0
  d.setDate(d.getDate() + offset)
  d.setHours(h, m, 0, 0)
  const later = new Date(+d + 3600000)
  if (later.getHours() === h && later.getMinutes() === m) return null
  return d.getHours() === h && d.getMinutes() === m && +d > now ? +d : null
}

export function appointment(text, now = Date.now()) {
  const match =
    /^(?:请你|请|麻烦你|能不能)?(?:帮我)?(?:在)?((?:(?:今[天晚早]|明[天早晚]|后天|下周|周|星期|早上|上午|中午|下午|晚上|稍后|过会儿|下次|到时|每天|每周|半个?小时后|[\d一二两三四五六七八九十])[^，,。！？\n]{0,25}?)?)[，, ]*(?:请你|请)?(再问我|提醒我)[，, ]*(.*)$/u.exec(
      text.trim(),
    )
  if (!match || /[不没别勿]|取消|记得|有人|他|她|你说/.test(match[1])) return
  let [, time, verb, body] = match
  if (!time) {
    body = body.replace(
      /^在(?=今|明|后天|周|早上|上午|中午|下午|晚上|半个?小时后|[0-9一二两三四五六七八九十])/,
      '',
    )
    const prefix =
      /^(半个?小时后|(?:\d+|[一二两三四五六七八九十]+)\s*(?:分钟|小时)后|(?:今天|明天|后天|周[一二三四五六日天])?(?:早上|上午|中午|下午|晚上)?(?:[\d零一二两三四五六七八九十]+点(?:半|\d+分)?|\d{1,2}[:：]\d\d))[，, ]*(.*)$/.exec(
        body,
      )
    if (prefix) [, time, body] = prefix
  }
  const kind = verb === '再问我' ? 'followup' : 'reminder'
  body = body.trim().replace(/[。！？!?]+$/, '')
  return {
    kind,
    at: /每[天周月年]|重复/.test(text) ? null : parseTime(time, now),
    text: body && kind === 'followup' ? body + '？' : body,
  }
}

const path = (dir) => join(dir, '.followups-v1')
function read(dir) {
  if (!existsSync(path(dir))) return []
  return JSON.parse(readFileSync(path(dir), 'utf8'))
}
function write(dir, rows) {
  const temp = path(dir) + '.' + randomUUID()
  writeFileSync(temp, JSON.stringify(rows), { mode: 0o600, flag: 'wx' })
  renameSync(temp, path(dir))
}
function available(dir, uid) {
  return (
    /^session-[a-f0-9-]{36}$/.test(uid) &&
    !guestSession(uid) &&
    existsSync(join(dir, uid + '.json'))
  )
}
export function followups(dir, uid, action, now = Date.now()) {
  const saved = read(dir)
  let rows = saved.filter((row) => available(dir, row.source))
  if (action) {
    const { op, id, text, at } = action
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('INVALID_ID')
    const previous = rows.find((row) => row.id === id)
    if (op === 'remove') rows = rows.filter((row) => row.id !== id)
    else {
      if (
        !(op === 'create' ? !previous && rows.length < 100 : op === 'edit' && previous) ||
        !Number.isSafeInteger(at) ||
        at <= now ||
        at > 8640000000000000 ||
        typeof text !== 'string' ||
        !text.trim() ||
        text.length > 256
      )
        throw Error('INVALID_PLAN')
      const source = previous?.source ?? uid
      if (!available(dir, source)) throw Error('INVALID_SOURCE')
      rows = rows.filter((row) => row.id !== id)
      rows.push({ id, source, text: text.trim(), at })
    }
  }
  if (action || saved.length !== rows.length) write(dir, rows)
  return rows.sort((a, b) => a.at - b.at)
}
