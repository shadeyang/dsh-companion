import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { appointment, parseTime } from '../plugin/appointments.mjs'

const require = createRequire(import.meta.url)
const ts = require('../desktop/node_modules/typescript')
function load(file, mocks = {}) {
  const source = readFileSync('desktop/src/' + file + '.ts', 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  Function('exports', ...Object.keys(mocks), js)(exports, ...Object.values(mocks))
  return exports
}

test('explicit one-time requests use local future dates and ask about ambiguous times', () => {
  const now = +new Date(2026, 11, 31, 23, 50)
  assert.deepEqual(appointment('请帮我在20 分钟后提醒我取快递。', now), {
    kind: 'reminder',
    at: +new Date(2027, 0, 1, 0, 10),
    text: '取快递',
  })
  assert.deepEqual(appointment('提醒我明天下午三点取快递', now), {
    kind: 'reminder',
    at: +new Date(2027, 0, 1, 15),
    text: '取快递',
  })
  assert.deepEqual(appointment('周五晚上再问我练琴怎么样。', now), {
    kind: 'followup',
    at: null,
    text: '练琴怎么样？',
  })
  for (const text of ['能不能半个小时后提醒我取快递', '提醒我半小时后取快递'])
    assert.deepEqual(appointment(text, now), { kind: 'reminder', at: now + 1800000, text: '取快递' })
  assert.equal(parseTime('周五晚上八点半', now), +new Date(2027, 0, 1, 20, 30))
  for (const value of ['下午三点', '明天三点', '25:00', '明天11:63', '周五早上十七点', '0分钟后'])
    assert.equal(parseTime(value, now), null)
  for (const text of [
    '周五去练琴',
    '别提醒我',
    '明天不要再问我',
    '他提醒我吃饭',
    '你能解释“再问我”吗？',
  ])
    assert.equal(appointment(text, now), undefined)
  assert.equal(appointment('每天早上八点提醒我吃饭', now).at, null)
})

test('EventKit confirms a specific list once, forwards only confirmed fields and never retries saves', async () => {
  const { ReminderConfirmation } = load('main/reminder-confirmation')
  const calls = []
  const local = { id: 'local', sourceID: 'mac', account: 'Mac', name: '个人', local: true }
  const sync = { id: 'cloud', sourceID: 'a', account: 'iCloud', name: '同步', local: false }
  let allowed = true
  let status = 'saved'
  const handler = new ReminderConfirmation(
    async () => allowed,
    async (req) => {
      calls.push(req)
      if (req.op === 'authorize') return { status: 'ready', lists: [local, sync] }
      if (status === 'timeout') throw Error()
      return { status }
    },
  )
  let grant
  const authorize = async () => {
    const result = await handler.handle({ op: 'authorize', uid: 'owner' })
    assert.equal(result.status, 'ready')
    assert.deepEqual(result.lists[0], { account: 'Mac', name: '个人', local: true })
    grant = result.grant
  }
  const data = {
    op: 'save',
    at: Math.ceil(Date.now() / 60000) * 60000 + 60000,
    text: '取快递',
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
  const save = async (fields = {}) =>
    (await handler.handle({ uid: 'owner', history: 'private', grant, index: 0, ...data, ...fields })).status
  assert.equal(await save(), 'invalid')
  await authorize()
  assert.deepEqual(await Promise.all([save(), save()]), ['saved', 'invalid'])
  assert.deepEqual(calls.at(-1), { ...data, target: local })
  assert.equal(await save(), 'invalid')
  for (const fields of [{ zone: 'changed' }, { index: 3 }, { index: 1 }, { uid: 'other' },
    { grant: -1 }, { at: 0 }, { at: data.at + 1000 }, { text: '  ' }]) {
    await authorize()
    assert.equal(await save(fields), 'invalid')
  }
  await authorize()
  assert.equal(await save({ index: 1, privateList: true, target: local }), 'saved')
  assert.deepEqual(calls.at(-1), { ...data, target: sync })
  await authorize()
  handler.reset()
  assert.equal(await save(), 'invalid')
  await authorize()
  allowed = false
  assert.equal(await save(), 'owner')
  allowed = true
  for (status of ['timeout', 'unknown', 'denied', 'failed', 'missing']) {
    await authorize()
    assert.equal(await save(), status === 'timeout' ? 'unknown' : status)
    assert.equal(await save(), 'invalid')
  }
  assert.equal(calls.filter((c) => c.op === 'save').length, 7)
})

test('EventKit handles denial, missing lists and identity changes while checking authorization', async () => {
  const { ReminderConfirmation } = load('main/reminder-confirmation')
  for (const status of ['denied', 'missing', 'ready', 'unavailable']) {
    const handler = new ReminderConfirmation(async () => true, async () => {
      if (status === 'unavailable') throw Error()
      if (status === 'ready') handler.reset()
      return { status, lists: [{}] }
    })
    assert.deepEqual(await handler.handle({ op: 'authorize', uid: 'owner' }),
      { status: status === 'ready' ? 'owner' : status })
  }
})

function renderer() {
  const { createStore } = require('../desktop/node_modules/zustand/vanilla')
  const draft = createStore(() => ({ question: '' }))
  const events = {}
  const requests = []
  const reveals = []
  const timers = new Map()
  let clock = 100000
  const plans = load('renderer/src/services/plans', {
    window: {
      api: {
        onCompanionLocked: (fn) => {
          events.lock = fn
        },
        onRenderVisibility: (fn) => {
          events.visible = fn
        },
      },
      electron: { ipcRenderer: { on() {}, send() {} } },
      dispatchEvent: (event) => reveals.push(event.type),
    },
    document: { querySelector() {} },
    require: (id) =>
      ({
        zustand: { create: createStore },
        '@/components/ui/speaker-picker': {
          typedSpeaker: () => 'owner',
          onSpeakerChange: (fn) => {
            events.switch = fn
          },
        },
        '@/components/ui/bubble-toast': { showBubbleToast() {} },
        './composer': {
          useDraft: draft,
          clearDraft: () => draft.setState({ question: '', reply: undefined }),
        },
      })[id],
    Date: { now: () => clock },
    setTimeout(fn, ms) {
      timers.set(fn, clock + ms)
      return fn
    },
    clearTimeout(fn) {
      timers.delete(fn)
    },
  })
  plans.installPlans()
  const socket = { readyState: WebSocket.OPEN, send: (raw) => requests.push(JSON.parse(raw)) }
  const link = () => plans.scopePlans('session', socket)
  link()
  events.visible(true)
  const receive = (rows) => plans.receivePlans({ ...requests.at(-1), rows })
  receive([])
  const advance = (delta) => {
    clock += delta
    for (const [fn, deadline] of timers)
      if (deadline <= clock) {
        timers.delete(fn)
        fn()
      }
  }
  return {
    ...plans,
    events,
    draft,
    link,
    advance,
    receive,
    reveals,
    requests,
    state: plans.usePlans.getState,
  }
}

test('custom duration stays outside chat and closes when hidden', () => {
  const { focusAction, state, events, reveals } = renderer()
  focusAction('custom')
  assert.equal(state().custom, true)
  for (const n of [0, 1.5, 181]) focusAction('start', n)
  assert.equal(state().focus, undefined)
  events.visible(false)
  focusAction('custom')
  events.visible(true)
  assert.equal(state().custom, false)
  focusAction('custom')
  focusAction('start', 180)
  assert.equal(state().custom, false)
  assert.equal(state().focus.duration, 180)
  assert.deepEqual(reveals, [])
})

test('focus pauses on lock, needs manual resume, expires silently when hidden and ends on speaker change', () => {
  const { focusAction, state, events, advance, reveals, link } = renderer()
  focusAction('start', 25)
  advance(60000)
  events.lock(true)
  advance(1800000)
  events.lock(false)
  assert.equal(state().focus.remaining, 1440000)
  focusAction('resume')
  events.visible(false)
  advance(1440000)
  assert.equal(state().focus.remaining + state().focus.until, 0)
  assert.equal(reveals.length, 0)
  events.visible(true)
  assert.equal(reveals.length, 0)
  events.visible(false)
  events.visible(true)
  focusAction('start', 1)
  advance(60000)
  advance(60000)
  assert.equal(state().focus.until, 0)
  assert.equal(reveals.length, 0)
  focusAction('start', 1)
  events.switch({ choice: 'guest' }, { choice: 'owner' })
  link()
  assert.equal(state().focus, undefined)
  advance(60000)
  assert.equal(reveals.length, 0)
})

test('follow-up waits for identity, ignores stale results and quotes the selected question separately', () => {
  const {
    scopePlans,
    openPreview,
    link,
    state,
    receive,
    draft,
    events,
    requests,
    reveals,
    dismiss,
    receivePlans,
  } = renderer()
  const rows = ['练琴？', '读书？'].map((text, id) => ({ text, at: id + 10, id: String(id) }))
  scopePlans()
  openPreview({ history_uid: 'session', text: '检查', kind: 'followup' })
  assert.equal(state().preview, undefined)
  link()
  assert.equal(state().preview.text, '检查')
  assert.deepEqual(reveals.splice(0), ['show-companion-plans'])
  scopePlans()
  link()
  events.visible(false)
  receive(rows)
  assert.equal(state().due, undefined)
  events.visible(true)
  receive(rows)
  assert.equal(state().due, rows[0])
  dismiss(rows[0])
  receive(rows)
  assert.equal(state().due, rows[1])
  assert.deepEqual(reveals, [])
  dismiss(rows[1], true)
  assert.deepEqual(reveals, ['reply-to-plan'])
  assert.equal(draft.getState().question, '')
  assert.equal(draft.getState().reply.text, '读书？')
  assert.ok(requests.every((r) => r.type === 'followups' && !r.action))
  const stale = requests.at(-1)
  scopePlans()
  assert.equal(draft.getState().question, '')
  assert.equal(draft.getState().reply, undefined)
  receivePlans({ ...stale, rows })
  assert.deepEqual(state().rows, [])
})
