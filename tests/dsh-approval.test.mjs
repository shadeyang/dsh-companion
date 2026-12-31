import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { approvalBridge, requestDecision, clearApprovals } from '../plugin/approval-bridge.mjs'
import { progressTracker } from '../plugin/turn.mjs'
import { trackPetTurn } from '../plugin/computer-consent.mjs'
const require = createRequire(import.meta.url)
const ts = require('../desktop/node_modules/typescript')
const ui = {}
const compiled = ts.transpileModule(readFileSync('desktop/src/main/tool-approval.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText
Function(
  'require',
  'exports',
  compiled,
)((name) => (['electron', './prompt'].includes(name) ? {} : require(name)), ui)
const cwd = '/tmp/companion-approval-test/work'
function fixture(standalone = false, run = '/tmp/companion-approval-test') {
  const owner = new AbortController(),
    remote = Promise.withResolvers(),
    pet = Promise.withResolvers(),
    scope = {}
  const panels = [],
    native = []
  let listener
  const ctx = {
    on(key, f, opts) {
      assert.equal(key, 'approval/request')
      assert.equal(opts.prepend, true)
      listener = f
      return () => {
        listener = undefined
      }
    },
    waterfall(target, key, req, inner) {
      assert.equal(target, scope)
      function next() {
        native.push(req)
        if (standalone && inner) return inner()
        return remote.promise
      }
      return listener && key === 'approval/request' ? listener.call(target, req, next) : next()
    },
  }
  const agent = {
    ctx,
    session: { id: 'session-' + randomUUID(), header: { cwd: join(run, 'work') } },
  }
  const review = (run, op, signal) => {
    panels.push({ op, signal })
    return pet.promise
  }
  const bridge = approvalBridge(agent, run, owner.signal, () => true, review)
  const req = {
    agent,
    callId: 'call1',
    reason: 'escalate sandbox to danger-full-access: 验证',
    toolName: 'bash',
    signal: owner.signal,
  }
  const prepare = () => {
    bridge.observe({
      type: 'tool/call',
      data: {
        callId: req.callId,
        name: 'bash',
        arguments: JSON.stringify({ command: 'pwd', sandbox_permissions: 'danger-full-access' }),
      },
    })
    bridge.observe({ type: 'approval/asked', data: { ...req, id: randomUUID() } })
  }
  const dispatch = (q = {}) => ctx.waterfall(scope, 'approval/request', { ...req, ...q })
  return { owner, agent, remote, pet, panels, native, bridge, dispatch, prepare, scope, req }
}
test('without a DSH window the authenticated card can still answer a guest request', async () => {
  for (const choice of ['allowed-once', 'rejected', 'defer']) {
    const f = fixture(true)
    f.agent.session.id = 'session-d54ca11e-' + randomUUID().slice(9)
    f.prepare()
    const done = f.dispatch()
    await tick()
    assert.equal(f.panels[0].signal.aborted, false)
    assert.equal(f.panels[0].op.speakerScope, 'guest')
    f.pet.resolve(choice)
    assert.equal(await done, choice === 'defer' ? 'unavailable' : choice)
    f.bridge.stop()
  }
})
for (const choice of ['allowed-once', 'rejected'])
  test(
    'pet ' + choice + ' settles the exact DSH request and withdraws the native card only',
    async () => {
      const f = fixture()
      f.prepare()
      const decision = f.dispatch()
      await tick()
      assert.equal(f.panels.length, 1)
      assert.equal(f.native.length, 1)
      assert.equal(f.panels[0].op.args.command, 'pwd')
      const view = ui.reviewDSH({ ...f.panels[0].op, nonce: randomUUID() }, cwd)
      assert.match(view.disclosure.code, /pwd/)
      assert.ok(view.detail.includes(f.req.reason))
      assert.doesNotMatch(view.detail, /pwd|只需在一处选择/)
      assert.match(view.disclosure.note, /只需在一处选择/)
      assert.match(view.message, /完整权限/)
      assert.equal(view.cancelId, -1)
      f.pet.resolve(choice)
      assert.equal(await decision, choice)
      assert(f.native[0].signal.aborted)
      assert(!f.owner.signal.aborted)
      f.remote.resolve('rejected')
      assert.equal(await f.dispatch(), 'rejected')
      assert.equal(f.panels.length, 1)
      f.bridge.stop()
    },
  )
test('native DSH wins and a late response cannot change the audit outcome', async () => {
  const f = fixture()
  f.prepare()
  const done = f.dispatch()
  await tick()
  f.remote.resolve('rejected')
  assert.equal(await done, 'rejected')
  assert(f.panels[0].signal.aborted)
  f.pet.resolve('allowed-once')
  assert.equal(await done, 'rejected')
  f.bridge.stop()
})
test('closed or unreachable card defers to DSH, cancel tears down both waits', async () => {
  for (const action of ['closed', 'offline', 'cancelled']) {
    const f = fixture()
    f.prepare()
    const done = f.dispatch()
    await tick()
    if (action === 'cancelled') f.owner.abort()
    else {
      if (action === 'closed') f.pet.resolve('defer')
      else f.pet.reject(Error('socket offline'))
      await tick()
      assert(!f.native[0].signal.aborted)
      f.remote.resolve('allowed-once')
    }
    assert.equal(await done, action === 'cancelled' ? 'cancelled' : 'allowed-once')
    assert(f.panels[0].signal.aborted)
    f.bridge.stop()
  }
})
test('unmatched calls, other sessions, wrong workspaces and expired turns never prompt', async () => {
  const f = fixture()
  f.prepare()
  f.remote.resolve('rejected')
  for (const q of [
    { agent: {} },
    { callId: 'other' },
    { reason: 'other' },
    { toolName: 'read' },
    { signal: AbortSignal.abort() },
  ])
    assert.equal(await f.dispatch(q), 'rejected')
  assert.equal(
    approvalBridge(f.agent, '/elsewhere', f.owner.signal, () => true),
    undefined,
  )
  f.bridge.stop()
  assert.equal(await f.dispatch(), 'rejected')
  assert.equal(f.panels.length, 0)
  const turn = trackPetTurn(f.agent, 'pet-id', f.owner.signal, '/tmp/companion-approval-test')
  turn.observe({ type: 'user/message', data: { id: 'other', source: { kind: 'user' } } })
  turn.stop()
})
test('system input requests grant only the session option, never an always permission', async () => {
  const f = fixture()
  const q = {
    id: 'cua-system-input',
    question: 'keyboard',
    intent: { approve: 'Allow for this session', reject: 'Deny' },
  }
  const result = f.bridge.computer(
    f.scope,
    { agent: f.agent, questions: [q] },
    f.owner.signal,
    q,
    () => assert.fail(),
  )
  f.pet.resolve('allowed-once')
  assert.deepEqual(await result, { answers: [{ id: q.id, selected: ['Allow for this session'] }] })
  assert(f.native[0].signal.aborted)
  f.bridge.stop()
})
test('misleading or oversized command cannot be approved in the pet', () => {
  const op = {
    session: 'session-' + randomUUID(),
    approval: randomUUID(),
    nonce: randomUUID(),
    tool: 'bash',
    cwd,
    reason: 'test',
  }
  for (const command of ['a'.repeat(34000), 'dir\u202Efile']) {
    assert(!ui.reviewDSH({ ...op, args: { command } }, cwd).canGrant)
  }
  assert.equal(ui.reviewDSH({ ...op, args: { command: 'ok' } }, '/other'), null)
})
test('approval reminder survives parallel steps until every outstanding request is closed', () => {
  const stages = []
  const next = progressTracker((stage) => stages.push(stage))
  next('tool/call', { name: 'bash' })
  next('approval/asked', { id: 'a' })
  next('tool/ptc-dispatch')
  next('approval/asked', { id: 'b' })
  next('approval/decided', { id: 'b' })
  next('approval/decided', { id: 'a' })
  assert.deepEqual(stages, ['tool', 'approval', 'approval', 'approval', 'approval', 'tool'])
})

async function socketFixture(t, prompt) {
  const activity = []
  const root = realpathSync(mkdtempSync('/tmp/companion-test-'))
  const run = join(root, 'run')
  const work = join(run, 'work')
  mkdirSync(work, { recursive: true })
  const app = new EventEmitter(),
    cards = [],
    host = {}
  let choice = 2
  const modules = {
    electron: { app },
    './prompt': {
      showPrompt: async (options) => {
        cards.push(options)
        if (prompt) return prompt(options)
        return { response: choice }
      },
    },
  }
  Function('require', 'exports', compiled)((name) => modules[name] || require(name), host)
  host.serveApprovals(root, undefined, (speaker, uid) => {
    activity.push({ speaker, uid })
    return () => activity.push('clear')
  })
  t.after(() => {
    app.emit('before-quit')
    rmSync(root, { recursive: true, force: true })
  })
  for (let i = 0; i < 100 && !existsSync(join(run, 'approval.key')); i++) await tick()
  const op = {
    cwd: work,
    session: 'session-' + randomUUID(),
    preset: 'workspace-write',
    speakerScope: 'owner',
    speakerId: 'owner',
    tool: 'bash',
    args: { command: 'pwd' },
    approval: randomUUID(),
    reason: 'inspect the directory',
  }
  const submit = (extra = {}, native = true) =>
    requestDecision(run, { ...op, ...extra }, AbortSignal.timeout(4000), native)
  const check = (extra = {}) => submit({ ...extra, approval: randomUUID(), phase: 'check' })
  return {
    op,
    activity,
    run,
    host,
    cards,
    submit,
    check,
    select(i) {
      choice = i
    },
  }
}
test('a session choice is committed only after the matching DSH decision and covers different commands', async (t) => {
  const { submit, check, host, cards, op, select } = await socketFixture(t)
  assert.equal(await check(), 'defer')
  assert.equal(await submit(), 'session')
  assert.equal(host.sessionGrantCount(), 0)
  assert.deepEqual(cards[0].buttons, ['拒绝', '仅允许这一次', '当前会话允许'])
  assert.equal(cards[0].defaultId, 0)
  const queued = check({ args: { command: 'ls' } })
  await submit({ phase: 'settle', approval: randomUUID(), outcome: 'allowed-once' })
  assert.equal(host.sessionGrantCount(), 0)
  await submit({ phase: 'settle', outcome: 'allowed-once' })
  assert.equal(await queued, 'allowed-once')
  assert.equal(cards.length, 1)
  for (const change of [
    { tool: 'read', args: { path: 'file' } },
    { tool: 'cua_run_code', args: { code: 'example()' } },
    {
      args: { command: 'pwd', sandbox_permissions: 'danger-full-access' },
      reason: 'escalate sandbox to danger-full-access: test',
    },
    { args: { command: 'pwd', sandbox_permissions: 'future' } },
    { args: { command: 'pwd\u202E' } },
    { args: { command: 'x'.repeat(34000) } },
    { speakerId: randomUUID(), speakerScope: 'registered' },
    { speakerId: 'unknown', speakerScope: 'guest' },
    { preset: 'read-only' },
    { preset: undefined },
  ])
    assert.equal(await check(change), 'defer')
  assert.equal(await check({ cwd: op.cwd + '/other' }), false)
  host.revokeSessionGrants()
  assert.equal(await check(), 'defer')
  select(1)
  assert.equal(await submit({ approval: randomUUID() }), 'allowed-once')
  assert.equal(await check(), 'defer')
  select(0)
  assert.equal(await submit({ approval: randomUUID() }), 'rejected')
  assert.equal(host.sessionGrantCount(), 0)
})
test('revocation, rejection and cancellation never leave reusable grants', async (t) => {
  const { submit, check, host, op, run } = await socketFixture(t)
  for (const outcome of ['rejected', 'cancelled', 'unavailable', 'revoked']) {
    const approval = randomUUID()
    assert.equal(await submit({ approval }), 'session')
    if (outcome === 'revoked') await clearApprovals(run, op.session)
    await submit({
      phase: 'settle',
      approval,
      outcome: outcome === 'revoked' ? 'allowed-once' : outcome,
    })
    assert.equal(host.sessionGrantCount(), 0)
    assert.equal(await check(), 'defer')
  }
})
test('guest computer scripts can be approved together, never covering native app and input grants', async (t) => {
  const { op, submit, check, cards, run } = await socketFixture(t)
  const script = {
    tool: 'cua_run_code',
    speakerId: 'unknown',
    speakerScope: 'guest',
    preset: 'workspace-write',
    args: { code: 'example()' },
    reason: '访客请求操作电脑',
  }
  assert.equal(await submit(script), 'session')
  assert.match(cards[0].detail, /访客.*Workspace Write/)
  assert.match(cards[0].detail, /请求说明  访客请求操作电脑/)
  assert.doesNotMatch(cards[0].detail, /example/)
  assert.match(cards[0].disclosure.code, /example/)
  await submit({ phase: 'settle', outcome: 'allowed-once' })
  for (let i = 1; i <= 32; i++)
    assert.equal(await check({ ...script, args: { code: 'example(' + i + ')' } }), 'allowed-once')
  assert.equal(cards.length, 1)
  for (const tool of ['cua-app-access', 'cua-system-input', 'bash'])
    assert.equal(await check({ ...script, tool, args: { command: 'pwd' } }), 'defer')
  await clearApprovals(run, op.session)
  assert.equal(await check(script), 'defer')
})
test('Companion-only prompts do not authorize DSH or non-pet turns, switching sessions clears the choice', async (t) => {
  const { op, submit, check, select, cards, host } = await socketFixture(t)
  assert.equal(await submit({}, false), true)
  select(0)
  assert.equal(await submit({ args: { command: 'ls' } }, false), true)
  assert.equal(cards.length, 1)
  assert.equal(await check(), 'defer')
  assert.equal(await submit({ preset: undefined, speakerId: undefined }, false), false)
  assert.equal(await submit({ session: 'session-' + randomUUID() }, false), false)
  assert.equal(host.sessionGrantCount(), 0)
  assert.equal(await submit({ session: op.session }, false), false)
})
test('only the winning pet session decision is acknowledged, and DSH receives only allowed-once', async () => {
  for (const nativeWins of [false, true]) {
    const f = fixture()
    f.agent.ctx.get = () => ({ current: () => 'workspace-write' })
    const records = []
    const answer = Promise.withResolvers()
    const bridge = approvalBridge(
      f.agent,
      '/tmp/companion-approval-test',
      f.owner.signal,
      () => true,
      async (_run, op) => {
        records.push(op)
        if (op.phase === 'check') return 'defer'
        return answer.promise
      },
    )
    const id = randomUUID()
    bridge.observe({
      type: 'tool/call',
      data: { callId: f.req.callId, name: 'bash', arguments: { command: 'pwd' } },
    })
    bridge.observe({ type: 'approval/asked', data: { ...f.req, id } })
    const result = f.dispatch()
    await tick()
    if (nativeWins) f.remote.resolve('rejected')
    else answer.resolve('session')
    const outcome = await result
    answer.resolve('session')
    assert.equal(outcome, nativeWins ? 'rejected' : 'allowed-once')
    bridge.observe({ type: 'approval/decided', data: { id, outcome } })
    await tick()
    assert.deepEqual(
      records.filter((r) => r.phase === 'settle').map((r) => r.approval),
      nativeWins ? [] : [id],
    )
    bridge.stop()
  }
})

test('Read Only has no card, cache grant or session action at the UI boundary', async (t) => {
  const { submit, check, cards, host } = await socketFixture(t)
  for (const preset of [
    { preset: 'read-only' },
    { preset: 'read-only', speakerId: 'unknown', speakerScope: 'guest' },
  ]) {
    assert.equal(await submit(preset), 'rejected')
    assert.equal(await submit(preset, false), false)
    assert.equal(await check(preset), 'defer')
  }
  assert.equal(host.sessionGrantCount(), 0)
  assert.equal(cards.length, 0)
})

test('a late native DSH request under live Read Only opens neither review surface', async () => {
  for (const standalone of [true, false]) {
    const f = fixture(standalone, '/tmp/companion-approval-test/run')
    f.agent.ctx.get = (name) =>
      name === 'permissionPresets' ? { current: () => 'read-only' } : undefined
    f.prepare()
    assert.equal(await f.dispatch(), 'rejected')
    assert.deepEqual(f.panels, [])
    assert.deepEqual(f.native, [])
    f.bridge.stop()
  }
})

test('approval attention lasts only while a valid prompt is outstanding', async (t) => {
  const { op, run, activity, check } = await socketFixture(t, ({ signal }) =>
    new Promise(resolve => signal.addEventListener('abort', () => resolve({ response: 0 }))))
  await check()
  assert.deepEqual(activity, [])
  const ctl = new AbortController()
  const result = requestDecision(run, op, ctl.signal, true)
  for (let i = 0; i < 100 && !activity.length; i++) await tick()
  assert.deepEqual(activity, [{ speaker: 'owner', uid: op.session }])
  ctl.abort()
  await assert.rejects(result, { code: 'ABORT_ERR' })
  for (let i = 0; i < 100 && activity.length < 2; i++) await tick()
  assert.deepEqual(activity, [{ speaker: 'owner', uid: op.session }, 'clear'])
})
