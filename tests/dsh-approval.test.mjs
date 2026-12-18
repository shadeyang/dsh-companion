import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { approvalBridge } from '../plugin/approval-bridge.mjs'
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
function fixture(standalone = false) {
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
  const agent = { ctx, session: { id: 'session-' + randomUUID(), header: { cwd } } }
  const review = (run, op, signal) => {
    panels.push({ op, signal })
    return pet.promise
  }
  const bridge = approvalBridge(
    agent,
    '/tmp/companion-approval-test',
    owner.signal,
    () => true,
    review,
  )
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
      assert.match(view.detail, /pwd/)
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
