// Exercise the installed DSH attachment plugin with a disposable profile.
// The desktop bridge, actual user data and model providers are absent.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { service } from '../portable/host.mjs'

const cli = ['/Applications', join(homedir(), 'Applications')]
  .map((path) => join(path, 'DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'))
  .find(existsSync)
assert(cli, 'Install DeepSeek Harness first')
const app = process.env.COMPANION_TEST_APP || 'run/build.noindex/mac-arm64/DSH Companion.app'
const src = resolve(app, 'Contents/Resources/companion')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'companion-attachments-')))
const root = join(home, '.dsh-companion'),
  payload = join(home, 'payload')
const desktop = join(home, '.dsh/profiles/desktop')
const profile = join(root, 'run/dsh/profiles/companion')
const probe = createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const { port } = probe.address()
await new Promise((done) => probe.close(done))
const svc = service({ home, root, payload, cli, port })
try {
  for (const dir of [desktop, profile, join(root, 'assets'), payload])
    mkdirSync(dir, { recursive: true })
  writeFileSync(join(desktop, 'package.json'), '{}')
  writeFileSync(join(root, 'assets/model_dict.json'), '[]')
  for (const sub of ['integration', 'plugin', 'voice', 'natural.json'])
    symlinkSync(join(src, sub), join(payload, sub))
  cpSync(join(src, 'profile'), join(payload, 'profile'), { recursive: true })
  cpSync(join(src, 'assets/avatars/companion.png'), join(home, 'fixture.png'))
  const patch = join(payload, 'profile/cordis.patch.yml')
  const template = readFileSync(patch, 'utf8')
  const report = join(home, 'result.json')
  writeFileSync(
    join(profile, 'attachment-probe.mjs'),
    `
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
export const name='companion-attachment-test'
export const inject=['attachments']
export function apply(ctx) {
  setImmediate(async () => {
    const home=process.env.HOME, path=join(home,'ref.json')
    const a=ctx.attachments
    const state={root:a.root}
    try{
      if(!existsSync(path)){
        const ref=await a.saveImage({data:readFileSync(join(home,'fixture.png')),mediaType:'image/png',name:'fixture.png'})
        writeFileSync(path,JSON.stringify(ref))
      }
      const ref=JSON.parse(readFileSync(path))
      const stored=await a.readImage(ref)
      state.ok=stored.data.byteLength===ref.bytes
    }catch(e){state.error=e.code || e.name}
    writeFileSync(join(home,'result.json'),JSON.stringify(state))
  })
}`,
  )
  async function check(source) {
    rmSync(report, { force: true })
    writeFileSync(
      patch,
      source + '\n- insert:\n    - id: attachment-probe\n      name: ./attachment-probe.mjs\n',
    )
    const token = await svc.command('server')
    for (let i = 0; i < 70 && !existsSync(report); i++) await pause(100)
    const status = await (
      await fetch('http://127.0.0.1:' + port + '/health', {
        headers: { authorization: 'Bearer ' + token },
      })
    ).json()
    assert.equal(status.desktop, 'offline')
    const result = JSON.parse(readFileSync(report))
    await svc.command('stop-server')
    return result
  }
  const legacy = template.replace(/- id: attachment-local\n  config:\n    dshHome: [^\n]+\n/, '')
  assert.notEqual(legacy, template)
  const desktopHome = join(home, '.dsh')
  const seed = await check(
    template.replace('!!js process.env.COMPANION_ATTACHMENT_HOME', JSON.stringify(desktopHome)),
  )
  assert.equal(seed.ok, true, JSON.stringify(seed))
  const missing = await check(legacy)
  assert.equal(missing.error, 'ATTACHMENT_NOT_FOUND', JSON.stringify(missing))
  const restored = await check(template)
  assert.equal(restored.root, join(desktopHome, 'attachments/v1'))
  assert.equal(restored.ok, true)
  assert(!existsSync(join(root, 'run/dsh/attachments')))
  console.log(
    'PASS desktop absent, legacy ATTACHMENT_NOT_FOUND reproduced, same image read with shared attachment home',
  )
} finally {
  await svc.close()
  rmSync(home, { recursive: true, force: true })
}
