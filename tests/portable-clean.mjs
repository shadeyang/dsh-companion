import { checkImageAdmission } from './image-admission.mjs'
// Run the packaged DSH plugin in an isolated profile. No user credentials or real conversations.
import { service } from '../portable/host.mjs'
import {
  prepareCharacters,
  ensureBackground,
  installCharacter,
  syncModelDict,
  catalog,
} from '../portable/characters.mjs'
import {
  symlinkSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import WebSocket from 'ws'

const app = resolve(
  process.env.COMPANION_TEST_APP || 'run/build.noindex/mac-arm64/DSH Companion.app',
)
const payload = join(app, 'Contents/Resources/companion')
assert(existsSync(join(payload, 'characters.json')), 'Run npm run build first')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-clean-')))
const root = join(home, '.dsh-companion')
const profile = join(home, '.dsh/profiles/desktop')
const cli = ['/Applications', join(homedir(), 'Applications')]
  .map((p) => join(p, 'DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'))
  .find(existsSync)
const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((ok) => probe.close(ok))
const base = 'http://127.0.0.1:' + port
const svc = service({ home, root, payload, cli, port })
const options = { root, payload, offline: process.env.COMPANION_TEST_ASSETS }
try {
  assert(cli, 'Install DeepSeek Harness before testing the service')
  const schedule = join(home, 'test-schedule')
  execFileSync('/usr/bin/swiftc', ['media/ReminderSchedule.swift', 'tests/reminder-schedule.swift', '-o', schedule])
  execFileSync(schedule, { stdio: 'inherit' })
  const result = execFileSync(join(payload, 'voice/reminders'), { input: '{"op":"invalid"}' })
  assert.equal(JSON.parse(result).status, 'invalid')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'package.json'), '{}')
  await prepareCharacters(options)
  assert(!existsSync(join(root, 'assets/live2d-models/Haru')))
  if (process.env.COMPANION_TEST_NATURAL) {
    const { naturalPath, ready } = await import('../plugin/natural-settings.mjs')
    const dir = naturalPath(process.env.COMPANION_TEST_NATURAL, payload)
    assert(ready(dir))
    mkdirSync(join(root, 'voice'), { recursive: true })
    symlinkSync(dir, naturalPath(root, payload), 'dir')
  }
  if (process.env.COMPANION_TEST_MELO) {
    const dir = join(process.env.COMPANION_TEST_MELO, 'voice/tts')
    assert(existsSync(join(dir, 'model.onnx')))
    mkdirSync(join(root, 'voice'), { recursive: true })
    symlinkSync(dir, join(root, 'voice/tts'), 'dir')
    writeFileSync(join(root, 'voice/output.json'), JSON.stringify({ voice: 'melo' }))
  }
  const token = await svc.command('server')
  const headers = { authorization: 'Bearer ' + token }
  const health = async () => (await fetch(base + '/health', { headers })).json()
  const state = await health()
  assert.equal(state.cwd, join(root, 'run/work'))
  assert.equal(state.toolApproval, 'ask')
  assert.equal(svc.alive(), true)
  for (const action of ['/restart-asr', '/restart-tts']) {
    assert.equal((await fetch(base + action, { method: 'POST' })).status, 401)
    assert.equal((await fetch(base + action, { method: 'POST', headers })).status, 200)
    assert.equal((await health()).pid, state.pid)
  }
  assert.equal((await health()).asrWorker, 'standby')
  console.log('PASS authenticated worker reset without restarting the conversation service')
  assert.equal(state.persona, 'DSH Companion')
  assert(!existsSync(join(root, 'run/nuannuan/seed.json')))
  console.log('PASS isolated service, workspace and confirmation defaults')
  // Give the installed Mao model a second, imported-style name in this disposable catalog.
  const alias = '演示·小猫 01'
  const dict = join(root, 'assets/model_dict.json')
  const active = join(root, 'run/active-pet.json')
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/client-ws?pet=Mao', 'dsh.' + token)
  try {
    const [data] = await once(ws, 'message', { signal: AbortSignal.timeout(8000) })
    assert.equal(JSON.parse(data).conf_name, 'Mao')
    await checkImageAdmission(ws, payload)
    await ensureBackground(options)
    assert(JSON.parse(data).model_info.interaction.actions.NodYes)
    await installCharacter(options, 'Haru')
    await syncModelDict(root, payload)
    const events = once(ws, 'message', { signal: AbortSignal.timeout(8000) })
    ws.send(JSON.stringify({ type: 'fetch-configs' }))
    let [raw] = await events
    while (JSON.parse(raw).type !== 'config-files')
      [raw] = await once(ws, 'message', { signal: AbortSignal.timeout(4000) })
    assert.deepEqual(
      JSON.parse(raw).configs.map((c) => c.name),
      ['Mao', 'Haru'],
    )
    for (const { model, files } of catalog(payload).models) {
      const url = new URL(model.url, base)
      for (const file of Object.keys(files)) {
        const res = await fetch(new URL(file, url))
        assert.equal(res.status, 200, file)
        assert.equal((await res.arrayBuffer()).byteLength, files[file].size)
      }
      console.log('PASS', model.name, 'files', Object.keys(files).length)
    }
    const entries = JSON.parse(readFileSync(dict, 'utf8'))
    entries.push({ ...entries.find((model) => model.name === 'Mao'), name: alias })
    writeFileSync(dict, JSON.stringify(entries))
    const switched = new Promise((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw)
        if (msg.type === 'set-model-and-conf') resolve(msg.conf_name)
      })
    })
    const timeout = AbortSignal.timeout(8000)
    ws.send(JSON.stringify({ type: 'switch-config', file: alias + '.yaml' }))
    assert.equal(await Promise.race([switched, once(timeout, 'abort')]), alias)
    assert.equal(JSON.parse(readFileSync(active)).name, alias)
  } finally {
    ws.terminate()
  }
  await svc.command('restart-server')
  assert.notEqual((await health()).pid, state.pid)
  for (let attempt = 0; attempt < 2; attempt++) {
    const client = new WebSocket('ws://127.0.0.1:' + port + '/client-ws?resume=1', 'dsh.' + token)
    try {
      const [data] = await once(client, 'message', { signal: AbortSignal.timeout(8000) })
      assert.equal(JSON.parse(data).conf_name, alias)
      assert.equal(JSON.parse(readFileSync(active)).name, alias)
    } finally {
      client.terminate()
    }
  }
  console.log('PASS isolated restart and reconnect with a Unicode character name')
  if (process.env.COMPANION_RENDER_TEST) {
    const child = spawn(
      'desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',
      ['tests/renderer.cjs', app, home, String(port)],
      { stdio: 'inherit', env: { ...process.env, COMPANION_KEY: token } },
    )
    const [code] = await once(child, 'exit')
    assert.equal(code, 0)
  }
} finally {
  await svc.close()
  rmSync(home, { recursive: true, force: true })
}
