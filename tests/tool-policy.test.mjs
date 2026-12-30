import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readToolMode, saveToolMode } from '../plugin/approval-mode.mjs'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { installPolicy, statusName } from '../plugin/system-tools.mjs'
import { guestUid } from '../plugin/speakers.mjs'
import { choose } from '../plugin/access.mjs'

const root = mkdtempSync(join(tmpdir(), 'companion-policy-'))
const cwd = join(root, 'run/work')
mkdirSync(cwd, { recursive: true, mode: 0o700 })
after(() => rmSync(root, { recursive: true, force: true }))
const session = { id: 'session-' + randomUUID(), header: { cwd } }
const op = (name, args = {}) => ({
  name,
  agent: { session },
  token: Symbol(),
  arguments: args,
  signal: new AbortController().signal,
})
const allow = async () => ({ kind: 'allow' })
function policy(approve, services = {}) {
  const bridge = {}
  installPolicy(
    {
      get: (name) => services[name],
      systemPrompt: {
        variable(key, fn) {
          if (key === 'companion_computer_use') return
          assert.equal(key, 'companion_tool_policy')
          bridge.prompt = fn
        },
      },
      tools: {
        guard: (fn) => {
          bridge.guard = fn
        },
        register: (t) => {
          bridge.summary = t
        },
      },
      on: (name, fn) => {
        if (name === 'tools/execute') return (bridge.execute = fn)
        if (name === 'system-prompt/assemble') return (bridge.assemble = fn)
        assert.equal(name, 'tools/pre-execute')
        bridge.pre = fn
      },
    },
    root,
    approve,
  )
  return bridge
}

test('in ask mode, only the parameterless local overview is exempt', async () => {
  const p = policy(async () => {
    throw Error('unexpected')
  })
  const exec = op(statusName)
  assert.equal(p.guard(exec), undefined)
  const s = JSON.parse(await p.summary.execute({}, exec))
  assert.ok(
    s.cpu.busyPercent >= 0 &&
      s.cpu.busyPercent <= 100 &&
      s.memoryGiB.physical > 0 &&
      s.diskGiB.capacity > 0,
  )
  assert.ok(p.guard(op(statusName, { file: 'anything' })))
  assert.ok(p.guard({ ...exec, host: { id: 'remote' } }))
  assert.ok(p.guard(op('load_workspace_dependencies')))
  assert.ok(p.guard({ ...exec, agent: { session: { header: { cwd: '/elsewhere' } } } }))
})
test('in ask mode, even Full access cannot bypass a one-use confirmation per command, read, write or edit', async () => {
  const requests = []
  const p = policy(async (run, req) => {
    requests.push(req)
    return true
  })
  for (const name of ['bash', 'read', 'write', 'edit']) {
    const exec = op(name, name === 'bash' ? { command: 'pwd' } : { path: 'example.txt' })
    assert.ok(p.guard(exec))
    assert.equal((await p.pre(exec, allow)).kind, 'allow')
    assert.ok(p.guard({ ...exec, token: Symbol() }))
    assert.equal(p.guard(exec), undefined)
    assert.ok(p.guard(exec))
    assert.equal(requests.at(-1).args, exec.arguments)
    assert.equal(requests.at(-1).session, session.id)
  }
  assert.equal(requests.length, 4)
})
test('decline, cancellation, unreachable UI and DSH denial never dispatch', async () => {
  for (const approve of [
    async () => false,
    async () => {
      throw Error('offline')
    },
  ]) {
    const p = policy(approve)
    const exec = op('read', { path: 'example' })
    assert.equal((await p.pre(exec, allow)).kind, 'deny')
    assert.ok(p.guard(exec))
  }
  const p = policy(async () => true)
  const exec = op('bash', { command: 'pwd' })
  assert.equal((await p.pre(exec, async () => ({ kind: 'deny', reason: 'policy' }))).kind, 'deny')
  assert.ok(p.guard(exec))
  assert.equal((await p.pre({ ...exec, signal: AbortSignal.abort() }, allow)).kind, 'cancel')
  assert.ok(p.guard(exec))
  assert.equal((await p.pre(op('bash', { run_in_background: true }), allow)).kind, 'deny')
})

test('the native review defaults to deny and never hides oversized content', () => {
  const require = createRequire(import.meta.url)
  const ts = require('../desktop/node_modules/typescript')
  const src = readFileSync('desktop/src/main/tool-approval.ts', 'utf8')
  const compiled = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const out = {}
  Function(
    'require',
    'exports',
    compiled,
  )((name) => (['electron', './prompt'].includes(name) ? {} : require(name)), out)
  const op = {
    tool: 'read',
    args: { path: 'example.txt' },
    cwd,
    session: session.id,
    nonce: randomUUID(),
  }
  const view = out.review(op, cwd)
  assert.equal(view.defaultId, view.cancelId)
  assert.deepEqual(view.buttons, ['拒绝', '仅允许这一次'])
  assert.match(view.disclosure.code, /example.txt/)
  assert.equal(out.review({ ...op, args: { content: 'a'.repeat(2400) } }, cwd), null)
  assert.equal(out.review({ ...op, args: { path: 'a\u202eb' } }, cwd), null)
  assert.equal(out.review({ ...op, tool: 'other' }, cwd), null)
})

test('automatic grants cover every enabled local tool and are rechecked on dispatch', async (t) => {
  t.after(() => saveToolMode(root, 'ask'))
  let requests = 0
  const p = policy(async () => {
    requests++
    return false
  })
  assert.match(p.prompt({ session }), /单次或当前会话授权/)
  saveToolMode(root, 'auto')
  assert.equal(readToolMode(root), 'auto')
  assert.match(p.prompt({ session }), /自动批准/)
  assert.match(policy().prompt({ session }), /自动批准/)
  assert.equal(p.prompt({ session: { header: { cwd: '/elsewhere' } } }), '')
  assert.equal(p.guard(op(statusName)), undefined)
  for (const name of ['read', 'write', 'edit', 'bash']) {
    const exec = op(name, name === 'write' ? { content: 'x'.repeat(2500) } : {})
    assert.ok(p.guard(exec))
    assert.equal((await p.pre(exec, allow)).kind, 'allow')
    assert.ok(p.guard({ ...exec, token: Symbol() }))
    assert.equal(p.guard(exec), undefined)
    assert.ok(p.guard(exec))
  }
  const pending = op('read')
  await p.pre(pending, allow)
  assert.equal(requests, 0)
  saveToolMode(root, 'ask')
  assert.ok(p.guard(pending))
  assert.match(p.prompt({ session }), /单次或当前会话授权/)
  assert.equal((await p.pre(op('write'), allow)).kind, 'deny')
  assert.equal(requests, 1)
})

test('automatic mode keeps DSH policy, cancellation and workspace limits intact', async (t) => {
  t.after(() => saveToolMode(root, 'ask'))
  saveToolMode(root, 'auto')
  const p = policy()
  for (const kind of ['deny', 'cancel', 'ask']) {
    const exec = op('bash')
    const decision = { kind, reason: 'native' }
    assert.equal(await p.pre(exec, async () => decision), decision)
    if (kind !== 'ask') assert.ok(p.guard(exec))
  }
  for (const exec of [
    op('unknown'),
    op('bash', { run_in_background: true }),
    { ...op('edit'), host: { id: 'remote' } },
    { ...op('read'), agent: { session: { header: { cwd: '/elsewhere' } } } },
    { ...op('write'), agent: { session: { header: { cwd, origin: 'subagent' } } } },
  ]) {
    assert.equal((await p.pre(exec, allow)).kind, 'deny')
    assert.ok(p.guard(exec))
  }
  const aborted = { ...op('read'), signal: AbortSignal.abort() }
  assert.equal((await p.pre(aborted, allow)).kind, 'cancel')
  assert.ok(p.guard(aborted))
})

test('invalid, shared, missing or linked approval preferences always require confirmation', () => {
  const file = join(root, 'run/tool-approval.json')
  rmSync(file, { force: true })
  assert.equal(readToolMode(root), 'ask')
  assert.throws(() => saveToolMode(root, 'other'))
  for (const content of [
    '{',
    'null',
    '{"version":0,"mode":"auto"}',
    '{"version":1,"mode":"yes"}',
  ]) {
    writeFileSync(file, content, { mode: 0o600 })
    assert.equal(readToolMode(root), 'ask')
  }
  saveToolMode(root, 'auto')
  chmodSync(file, 0o644)
  assert.equal(readToolMode(root), 'ask')
  rmSync(file)
  writeFileSync(file + '.other', '{"version":1,"mode":"auto"}', { mode: 0o600 })
  symlinkSync(file + '.other', file)
  assert.equal(readToolMode(root), 'ask')
  saveToolMode(root, 'ask')
})

test('menu choices persist without an extra approval and returning to ask takes effect now', async () => {
  const require = createRequire(import.meta.url)
  const ts = require('../desktop/node_modules/typescript')
  const src = readFileSync('desktop/src/main/management.ts', 'utf8')
  const compiled = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const out = {}
  let prompts = 0
  const modules = {
    electron: { app: { isPackaged: true } },
    './permissions': {},
    './tool-approval': { revokeSessionGrants() {}, sessionGrantCount: () => 0 },
    './prompt': {
      showPrompt: async () => {
        prompts++
        return { response: 0 }
      },
    },
    '../../../portable/diagnostics.mjs': await import('../portable/diagnostics.mjs'),
    '../../../plugin/access.mjs': await import('../plugin/access.mjs'),
    '../../../plugin/desktop-client.mjs': await import('../plugin/desktop-client.mjs'),
    '../../../plugin/approval-mode.mjs': { readToolMode, saveToolMode },
  }
  Function(
    'require',
    'exports',
    'process',
    compiled,
  )((name) => modules[name] || require(name), out, { env: { COMPANION_ROOT: root } })
  const createMenu = () => new out.Management(() => {})
  const m = createMenu()
  const item = () => m.items().find((item) => item.id === 'companion-tool-approval')
  assert.ok(item().submenu[1].checked)
  item().submenu[0].click()
  assert.equal(readToolMode(root), 'auto')
  assert.ok(createMenu().approvalItem().submenu[0].checked)
  item().submenu[1].click()
  assert.equal(readToolMode(root), 'ask')
  assert.ok(createMenu().approvalItem().submenu[1].checked)
  const computer = () => item().submenu.find((entry) => entry.label === '电脑操作静默授权')
  for (const expected of ['auto', 'ask']) {
    computer().click()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(readToolMode(root, 'computer'), expected)
    assert.equal(computer().checked, expected === 'auto')
    assert.equal(readToolMode(root), 'ask')
  }
  assert.equal(prompts, 0)
})

const nativeServices = () => ({
  computerUse: { providerName: 'dsh-cua' },
  cuaAccess: {},
  cuaPrograms: {},
})
test('other speakers on Workspace Write ask DSH once for tools, never inherit local automatic approval', async (t) => {
  choose(root, 'visitor', 'workspace-write')
  t.after(() => choose(root, 'visitor', 'read-only'))
  t.after(() => saveToolMode(root, 'ask'))
  let local = 0
  const p = policy(async () => {
    local++
    return false
  }, nativeServices())
  for (const mode of ['auto', 'ask']) {
    saveToolMode(root, mode)
    for (const person of ['unknown', randomUUID()]) {
      const agent = { session: { id: guestUid(root, person), header: { cwd } } }
      const call = (name, args) => ({ ...op(name, args), agent })
      assert.match(p.prompt(agent), /DSH 按当前会话的授权处理，不继承本人的自动批准/)
      const explain = call('cua_run_code', { code: 'example()', description: '查看应用窗口' })
      assert.match(
        (await p.pre(explain, allow)).reason,
        /访客请求操作电脑。模型说明「查看应用窗口」/,
      )
      assert.equal(p.guard(call(statusName)), undefined)
      assert.equal((await p.pre(call(statusName), allow)).kind, 'allow')
      for (const name of ['bash', 'read', 'write', 'edit', 'cua_run_code']) {
        const exec = call(name)
        assert.ok(p.guard(exec))
        assert.equal((await p.pre(exec, allow)).kind, 'ask')
        assert.ok(p.guard({ ...exec, agent: { session: agent.session } }))
        assert.ok(p.guard({ ...exec, name: name === 'bash' ? 'edit' : 'bash' }))
        assert.equal(p.guard(exec), undefined)
        assert.ok(p.guard(exec))
        for (const kind of ['ask', 'deny', 'cancel']) {
          const attempt = call(name)
          const native = { kind, reason: 'native', displayReason: 'danger-full-access' }
          assert.equal(await p.pre(attempt, async () => native), native)
          if (kind !== 'ask') assert.ok(p.guard(attempt))
        }
      }
      for (const attempt of [
        call(statusName, { file: 'x' }),
        call('bash', { run_in_background: true }),
        call('cua'),
        { ...call('read'), host: {} },
        {
          ...call('write'),
          agent: { session: { id: agent.session.id, header: { cwd, origin: 'subagent' } } },
        },
      ]) {
        assert.equal((await p.pre(attempt, allow)).kind, 'deny')
        assert.ok(p.guard(attempt))
      }
      const abort = { ...call('bash'), signal: AbortSignal.abort() }
      assert.equal((await p.pre(abort, allow)).kind, 'cancel')
      assert.ok(p.guard(abort))
      const program = call('cua_run_code')
      assert.equal((await p.pre(program, allow)).kind, 'ask')
      assert.equal(p.guard(program), undefined)
      const nested = { ...call('cua'), parent: { token: program.token } }
      await p.execute(program, async () => {
        assert.equal((await p.pre(nested, allow)).kind, 'allow')
        assert.equal(p.guard(nested), undefined)
      })
      assert.ok(p.guard(nested))
    }
  }
  assert.equal(local, 0)
})
test('only the official local program can reach native CUA while dispatched, with DSH consent intact', async () => {
  const services = nativeServices()
  const p = policy(async () => assert.fail('Companion cannot answer DSH consent'), services)
  const outer = op('cua_run_code', { code: 'inspect(await cua.getCapabilities())' })
  const child = { ...op('cua'), parent: { token: outer.token }, agent: outer.agent }
  for (const kind of ['ask', 'deny', 'cancel', 'allow']) {
    const decision = { kind }
    assert.equal(await p.pre(outer, async () => decision), decision)
  }
  assert.equal(p.guard(outer), undefined)
  assert.ok(p.guard(child))
  await p.execute(outer, async () => {
    assert.equal(p.guard(child), undefined)
    assert.equal((await p.pre(child, async () => ({ kind: 'ask' }))).kind, 'ask')
    assert.ok(p.guard({ ...child, agent: { session } }))
    assert.ok(p.guard({ ...child, parent: { token: Symbol() } }))
    assert.ok(p.guard({ ...child, host: { id: 'remote' } }))
    assert.ok(p.guard({ ...child, signal: AbortSignal.abort() }))
    assert.ok(p.guard({ ...child, name: 'bash' }))
  })
  assert.ok(p.guard(child))
  await assert.rejects(
    p.execute(outer, async () => {
      throw Error('abort')
    }),
  )
  assert.ok(p.guard(child))
  for (const attempted of [
    op('cua'),
    op('run_code'),
    { ...outer, parent: { token: Symbol() } },
    { ...outer, host: { id: 'remote' } },
    { ...outer, agent: { session: { header: { cwd: '/other' } } } },
    { ...outer, agent: { session: { header: { cwd, origin: 'subagent' } } } },
  ]) {
    assert.ok(p.guard(attempted))
    assert.equal((await p.pre(attempted, allow)).kind, 'deny')
  }
  services.computerUse.providerName = 'other'
  assert.ok(p.guard(outer))
  assert.ok(policy().guard(outer))
})
test('Companion uses the active DSH computer guide only for the fixed workspace', async () => {
  const services = nativeServices(),
    p = policy(null, services)
  const run = (s, retire = false) =>
    p
      .assemble({}, { session: s }, async () => ({
        sections: [
          { name: 'computer-use:dsh-cua', text: 'CURRENT-API', retire },
          { name: 'other', text: 'IGNORE-ME' },
        ],
        variables: { companion_computer_use: '' },
      }))
      .then((view) => view.variables.companion_computer_use)
  assert.match(await run(session), /CURRENT-API/)
  assert.doesNotMatch(await run(session), /IGNORE-ME/)
  assert.equal(await run({ header: { cwd: '/other' } }), '')
  assert.equal(await run(session, true), '')
  delete services.cuaAccess
  assert.equal(await run(session), '')
})

test('Full Access never manufactures a DSH ask for a visitor or locally prompts an owner', async (t) => {
  const full = 'danger-full-access'
  let actual = full
  let prompts = 0
  const p = policy(
    async () => {
      prompts++
      return false
    },
    {
      ...nativeServices(),
      permissionPresets: { current: () => actual },
    },
  )
  t.after(() => rmSync(join(root, 'run/access.json'), { force: true }))
  for (const role of ['visitor', 'owner']) {
    const agent = {
      session: { id: role === 'owner' ? session.id : guestUid(root, 'unknown'), header: { cwd } },
    }
    choose(root, role, full)
    assert.match(p.prompt(agent), /Full Access/)
    for (const name of ['bash', 'read', 'write', 'edit', 'cua_run_code']) {
      const exec = { ...op(name), agent }
      assert.equal((await p.pre(exec, allow)).kind, 'allow')
      assert.equal(p.guard(exec), undefined)
      // Owner Computer Use goes straight to DSH's native consent handler.
      if (role !== 'owner' || name !== 'cua_run_code') assert.ok(p.guard(exec))
      for (const kind of ['ask', 'cancel', 'deny']) {
        const decision = { kind }
        assert.equal(await p.pre({ ...op(name), agent }, async () => decision), decision)
      }
    }
    const changed = { ...op('read'), agent }
    await p.pre(changed, allow)
    actual = 'read-only'
    assert.ok(p.guard(changed))
    assert.equal((await p.pre({ ...op('bash'), agent }, allow)).kind, 'deny')
    actual = full
  }
  assert.equal(prompts, 0)
})

test('live Read Only denies elevated work conversationally, before either approval service or CUA', async (t) => {
  let asked = 0,
    calls = 0
  const p = policy(
    async () => {
      asked++
      return true
    },
    { ...nativeServices(), permissionPresets: { current: () => 'read-only' } },
  )
  const ask = async () => {
    calls++
    return { kind: 'ask' }
  }
  t.after(() => saveToolMode(root, 'ask'))
  for (const agent of [
    { session },
    { session: { id: guestUid(root, 'unknown'), header: { cwd } } },
  ]) {
    assert.match(p.prompt(agent), /只读.*不能授权/)
    for (const mode of ['ask', 'auto']) {
      saveToolMode(root, mode)
      for (const name of ['write', 'edit', 'bash', 'cua_run_code', 'cua', 'read']) {
        const exec = { ...op(name), agent }
        const d = await p.pre(exec, ask)
        assert.equal(d.kind, 'deny')
        assert.match(d.reason, /只读权限/)
        assert.ok(p.guard(exec))
      }
      const overview = { ...op(statusName), agent }
      assert.equal((await p.pre(overview, allow)).kind, 'allow')
      assert.equal(p.guard(overview), undefined)
    }
  }
  const read = op('read', { path: 'notes.txt' })
  assert.equal((await p.pre(read, allow)).kind, 'allow')
  assert.equal(p.guard(read), undefined)
  assert.equal(calls, 1)
  assert.equal(asked, 0)
})
