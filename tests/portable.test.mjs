import test from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  realpathSync,
} from 'node:fs'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { readToolMode, saveToolMode } from '../plugin/approval-mode.mjs'
import { overlay, prepare } from '../portable/host.mjs'
import { revision, syncResources } from '../portable/resources.mjs'
import { workspace } from '../plugin/workspace.mjs'
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('managed DSH profile is idempotent, movable and leaves other rows untouched', async (t) => {
  const home = fixture(t),
    profile = join(home, 'profile'),
    root = join(home, 'a b')
  mkdirSync(profile)
  const patch = join(profile, 'cordis.patch.yml')
  const original = '- id: keep\n  disabled: false\n'
  writeFileSync(patch, original)
  writeFileSync(join(profile, 'package.json'), '{}')
  assert.equal(overlay(profile, resolve('.'), root), true)
  const first = readFileSync(patch, 'utf8')
  assert.ok(first.startsWith(original) && first.includes(JSON.stringify(root)))
  const entry = first.match(/dsh-companion\/[0-9a-f]+\/desktop\.mjs/)[0]
  const host = await import(pathToFileURL(join(profile, entry)).href)
  assert.equal(typeof host.apply, 'function')
  assert.equal(overlay(profile, resolve('.'), root), false)
  assert.equal(overlay(profile, resolve('.'), home), true)
  const moved = readFileSync(patch, 'utf8')
  assert.ok(!moved.includes(JSON.stringify(root)))
  assert.equal(moved.split('# BEGIN local.dsh-companion').length, 2)
  writeFileSync(patch, first.split('# END')[0])
  assert.throws(() => overlay(profile, resolve('.'), root))
  assert.equal(readFileSync(patch, 'utf8'), first.split('# END')[0])
})
test('a fresh workspace is independent, legacy workspace preserves native DSH path', (t) => {
  const run = fixture(t)
  assert.equal(workspace(run), join(run, 'work'))
  mkdirSync(join(run, 'legacy'))
  symlinkSync(join(run, 'legacy'), join(run, 'work'))
  assert.equal(workspace(run), realpathSync(join(run, 'legacy')))
})
const spec = {
  id: 'tts',
  label: '语音',
  name: 'same-voice',
  updated: '2024-01-01T00:00:00Z',
  size: 3,
  files: { 'model.onnx': createHash('sha256').update('abc').digest('hex') },
}
test('a new public release requires the same asset, size bound and a digest', () => {
  const asset = {
    id: 123,
    size: 3,
    name: spec.name + '.tar.bz2',
    updated_at: '2026-01-01T00:00:00Z',
    digest: 'sha256:' + 'a'.repeat(64),
  }
  assert.equal(revision(spec, { assets: [asset] }).asset, 123)
  for (const change of [{ digest: null }, { name: 'wrong' }, { size: 1e10 }])
    assert.throws(() => revision(spec, { assets: [{ ...asset, ...change }] }))
  assert.equal(revision(spec, { assets: [{ ...asset, updated_at: spec.updated }] }), spec)
})
test('offline, broken update and missing file do not silently install unverified models', async (t) => {
  const root = fixture(t)
  writeFileSync(join(root, 'voice.json'), JSON.stringify([spec]))
  const file = join(root, 'voice/tts/model.onnx')
  mkdirSync(join(root, 'voice/tts'), { recursive: true })
  writeFileSync(file, 'abc')
  const opts = {
    root,
    payload: root,
    manual: true,
    check: async () => {
      throw Error('offline')
    },
  }
  const offline = await syncResources(opts)
  assert.deepEqual(offline.warnings, ['语音'])
  assert.equal(offline.failed.length, 0)
  const target = { ...spec, updated: '2026-01-01T00:00:00Z', sha256: 'a'.repeat(64) }
  const bad = await syncResources({
    ...opts,
    check: async () => target,
    fetchArchive: async () => {
      const path = join(root, 'download')
      writeFileSync(path, 'bad')
      return path
    },
  })
  assert.equal(bad.failed[0].retained, true)
  assert.equal(readFileSync(file, 'utf8'), 'abc')
  rmSync(file)
  const missing = await syncResources({
    ...opts,
    fetchArchive: async () => {
      throw Error('offline')
    },
  })
  assert.equal(missing.failed[0].retained, false)
  assert.equal(existsSync(file), false)
})

test('fresh Companion installations ask before running tools, preserve explicit choices and keep native consent separate', (t) => {
  const home = fixture(t),
    root = join(home, 'companion'),
    desktop = join(home, '.dsh/profiles/desktop')
  mkdirSync(desktop, { recursive: true })
  writeFileSync(join(desktop, 'package.json'), '{}')
  writeFileSync(join(desktop, 'cordis.patch.yml'), '')
  const payload = join(home, 'payload')
  mkdirSync(payload)
  mkdirSync(join(root, 'assets'), { recursive: true })
  writeFileSync(join(root, 'assets/model_dict.json'), '[]')
  for (const dir of ['integration', 'plugin', 'profile'])
    symlinkSync(resolve(dir), join(payload, dir))
  prepare(home, root, payload)
  assert.equal(readToolMode(root), 'ask')
  assert.equal(readToolMode(root, 'computer'), 'ask')
  saveToolMode(root, 'auto')
  prepare(home, root, payload)
  assert.equal(readToolMode(root), 'auto')
})
