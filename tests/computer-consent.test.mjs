import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { saveToolMode } from '../plugin/approval-mode.mjs'
import { guestUid } from '../plugin/speakers.mjs'
import { choose } from '../plugin/access.mjs'
import { consentForProgram, trackPetTurn } from '../plugin/computer-consent.mjs'
import { watchTurn } from '../plugin/turn-timeout.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'companion-cua-'))
  mkdirSync(join(root, 'run'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ctl = new AbortController()
  const agent = {}
  let handler
  const ctx = {
    on(name, fn, options) {
      assert.equal(name, 'user-questions/request')
      assert.ok(options.prepend)
      handler = fn
      return () => {
        handler = null
      }
    },
  }
  const exec = { agent, signal: ctl.signal, name: 'cua_run_code' }
  const submit = () => consentForProgram(ctx, root, exec)
  const turn = trackPetTurn(agent, 'pet-message', ctl.signal)
  const observe = (id = 'pet-message', kind = 'user') =>
    turn.observe({ type: 'user/message', data: { id, source: { kind } } })
  const question = (app = false) => ({
    agent,
    signal: ctl.signal,
    questions: [
      {
        id: app ? 'cua-app-access' : 'cua-system-input',
        question: app
          ? 'Allow computer use to launch if needed, read, capture, and control Screen Test?'
          : 'Allow the agent to directly control your keyboard and mouse?',
        intent: {
          kind: 'approval',
          approve: 'Allow for this session',
          reject: 'Deny',
          ...(app ? { subject: { name: 'Screen Test' } } : {}),
        },
        options: [
          'Allow for this session',
          'Deny',
          ...(app ? ['Always allow', 'Always deny'] : []),
        ].map((label) => ({ label })),
      },
    ],
  })
  const ask = (req) => handler?.(req, () => Promise.resolve('native'))
  return { root, agent, exec, turn, ctl, submit, observe, question, ask, ctx }
}
test('unconfirmed and other voices leave app and input access to DSH even in silent mode', async (t) => {
  const f = fixture(t)
  saveToolMode(f.root, 'auto', 'computer')
  f.observe()
  const release = f.submit()
  f.agent.session = { id: guestUid(f.root, 'unknown') }
  for (const app of [true, false]) assert.equal(await f.ask(f.question(app)), 'native')
  release()
  assert.equal(f.submit(), undefined)
  assert.deepEqual(f.turn.counts, { application: 0, input: 0 })
  f.turn.stop()
})
test('silent mode requires opt-in, exact pet submission and active native dispatch', async (t) => {
  const f = fixture(t)
  saveToolMode(f.root, 'auto')
  assert.equal(f.submit(), undefined)
  f.observe()
  assert.equal(f.submit(), undefined)
  saveToolMode(f.root, 'auto', 'computer')
  f.observe('unrelated', 'runtime-context')
  const release = f.submit()
  for (const app of [true, false]) {
    const req = f.question(app)
    assert.deepEqual(await f.ask(req), {
      answers: [{ id: req.questions[0].id, selected: ['Allow for this session'] }],
    })
  }
  assert.deepEqual(f.turn.counts, { application: 1, input: 1 })
  release()
  assert.equal(f.ask(f.question()), undefined)
  f.turn.stop()
  assert.equal(f.submit(), undefined)
})
test('native prompts survive unrelated questions, cross-session access, cancellation and changes of mode', async (t) => {
  const f = fixture(t)
  saveToolMode(f.root, 'auto', 'computer')
  assert.equal(f.submit(), undefined)
  f.observe()
  f.submit()
  for (const change of [
    (r) => (r.agent = {}),
    (r) => (r.signal = AbortSignal.abort()),
    (r) => (r.wait = {}),
    (r) => r.questions.push(r.questions[0]),
    (r) => (r.questions[0].id = 'something-else'),
    (r) => (r.questions[0].question = 'other'),
    (r) => (r.questions[0].intent.kind = 'message'),
    (r) => (r.questions[0].intent.approve = 'Always allow'),
    (r) => (r.questions[0].options = []),
  ]) {
    const r = f.question(true)
    change(r)
    assert.equal(await f.ask(r), 'native')
  }
  saveToolMode(f.root, 'ask', 'computer')
  assert.equal(await f.ask(f.question()), 'native')
  saveToolMode(f.root, 'auto', 'computer')
  f.observe('desktop-other')
  assert.equal(await f.ask(f.question()), 'native')
  f.observe()
  f.ctl.abort()
  assert.equal(await f.ask(f.question()), 'native')
  assert.deepEqual(f.turn.counts, { application: 0, input: 0 })
})
test('native answers are unavailable outside the call and after turn end', (t) => {
  const f = fixture(t)
  saveToolMode(f.root, 'auto', 'computer')
  f.observe()
  for (const extra of [{ parent: {} }, { host: {} }, { name: 'bash' }]) {
    assert.equal(consentForProgram(null, f.root, { ...f.exec, ...extra }), undefined)
  }
  f.turn.observe({ type: 'turn/end' })
  assert.equal(f.submit(), undefined)
})
function clock() {
  let now = 0
  const events = new Map()
  return {
    setTimeout(fn, ms) {
      const id = Symbol()
      events.set(id, { fn, time: now + ms })
      return id
    },
    clearTimeout(id) {
      events.delete(id)
    },
    size: () => events.size,
    tick(ms) {
      const end = now + ms
      while (events.size) {
        const [id, e] = [...events].sort((a, b) => a[1].time - b[1].time)[0]
        if (e.time > end) break
        now = e.time
        events.delete(id)
        e.fn()
      }
      now = end
    },
  }
}
test('live DSH turns continue beyond the previous 90-second deadline, then end on tool inactivity', () => {
  const time = clock(),
    ctl = new AbortController()
  const w = watchTurn(ctl, time)
  time.tick(100000)
  assert(!ctl.signal.aborted)
  w.progress('tool')
  time.tick(300000)
  w.progress('approval')
  time.tick(359999)
  assert(!ctl.signal.aborted)
  time.tick(1)
  assert.equal(ctl.signal.reason.message, 'TOOL_IDLE')
  assert.equal(time.size(), 0)
})
test('model inactivity, total deadline, normal completion and interruption clean up all timers', () => {
  for (const end of ['timeout', 'stop', 'abort', 'cap']) {
    const time = clock(),
      ctl = new AbortController(),
      w = watchTurn(ctl, time)
    if (end === 'cap')
      for (let i = 0; i < 18; i++) {
        time.tick(100000)
        w.progress()
      }
    if (end === 'stop') w.stop()
    if (end === 'abort') ctl.abort()
    time.tick(200000)
    if (end === 'stop') assert(!ctl.signal.aborted)
    if (end === 'timeout') assert.equal(ctl.signal.reason.message, 'MODEL_IDLE')
    if (end === 'cap') assert.equal(ctl.signal.reason.message, 'TURN_LIMIT')
    assert.equal(time.size(), 0)
  }
})

test('only confirmed running handles in the current pet turn suppress duplicate app launches', async (t) => {
  const { dispatchPetApp } = await import('../plugin/computer-consent.mjs')
  for (const [text, extra] of [
    ['打开计算器算一下', false],
    ['打开计算器，不要再开一个新实例', false],
    ['新开一个窗口', false],
    ['请另开一个独立实例', true],
  ]) {
    const f = fixture(t)
    f.turn.observe({
      type: 'user/message',
      data: { id: 'pet-message', source: { kind: 'user' }, content: [{ type: 'text', text }] },
    })
    const run = (method, handle, value, agent = f.agent) =>
      dispatchPetApp(
        { ...f.exec, name: 'cua', agent, arguments: { method, params: { appHandle: handle } } },
        async () => ({ isError: false, value }),
      )
    const launch = (handle, agent) => run('launchApp', handle, { dispatched: true }, agent)
    await run('getApp', null, { running: true, appHandle: 'A' })
    assert.equal((await launch('A')).value.dispatched, extra)
    assert.equal((await launch('A', {})).value.dispatched, true)
    assert.equal((await run('activate', 'A', { dispatched: true })).value.dispatched, true)
    await run('getApp', null, { running: false, appHandle: 'B' })
    assert.equal((await launch('B')).value.dispatched, true)
    assert.equal((await launch('B')).value.dispatched, extra)
    f.turn.stop()
    assert.equal((await launch('A')).value.dispatched, true)
  }
})

test('visitor Full Access answers application and input only for the active pet and live preset', async (t) => {
  const f = fixture(t)
  const full = 'danger-full-access'
  f.agent.session = { id: guestUid(f.root, 'unknown'), header: { cwd: join(f.root, 'run/work') } }
  let current = full
  f.ctx.get = (key) => (key === 'permissionPresets' ? { current: () => current } : undefined)
  f.observe()
  assert.equal(f.submit(), undefined)
  choose(f.root, 'visitor', full)
  const release = f.submit()
  for (const app of [true, false]) {
    const request = f.question(app)
    assert.deepEqual((await f.ask(request)).answers[0].selected, ['Allow for this session'])
  }
  current = 'workspace-write'
  assert.equal(await f.ask(f.question()), 'native')
  current = full
  choose(f.root, 'visitor', 'read-only')
  assert.equal(await f.ask(f.question()), 'native')
  release()
  f.turn.stop()
})
