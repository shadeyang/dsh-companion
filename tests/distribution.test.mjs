import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import {
  endpoints,
  saveSettings,
  settings,
  releaseInfo,
  repositoryName,
} from '../portable/channel.mjs'
import { prepareCharacters, installCharacter, catalog } from '../portable/characters.mjs'

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-dist-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('mirrors cover resource files only, with an upstream fallback', (t) => {
  const root = temp(t)
  for (const mirror of [
    'http://non-tls.test',
    'file:///tmp',
    'https://user:pass@host.test',
    'https://host.test/?key=example',
  ])
    assert.throws(() => saveSettings(root, { repository: '', mirror }))
  saveSettings(root, {
    repository: 'https://github.com/example/companion.git',
    mirror: 'https://mirror.test/assets/',
  })
  assert.equal(settings(root).repository, 'example/companion')
  assert.deepEqual(endpoints(root, 'https://github.com/project/file'), [
    'https://mirror.test/assets/github.com/project/file',
    'https://github.com/project/file',
  ])
})
test('stable update tags cannot direct the user to other domains', () => {
  assert(releaseInfo('example/companion', '3.6.0', 'v3.10.0').newer)
  assert(!releaseInfo('example/companion', '3.6.0', '3.5.9').newer)
  assert.throws(() => releaseInfo('example/companion', '3.6.0', 'v3.7.0/../../file'))
  for (const value of ['../x', 'https://github.com/other/repo', 'x/../foo', 'name/repo?token=abc'])
    assert(!repositoryName(value))
})
test('visual files are verified before activation, invalid updates preserve the working copy', async (t) => {
  const root = temp(t),
    payload = join(root, 'payload'),
    offline = join(root, 'offline')
  mkdirSync(join(payload, 'assets/avatars'), { recursive: true })
  writeFileSync(join(payload, 'assets/avatars/companion.png'), 'avatar')
  const dict = join(payload, 'characters.json')
  const make = (revision, modelData) => {
    const names = {
      'Mao.model3.json': JSON.stringify({ FileReferences: { Moc: 'x.moc3', Textures: ['x.png'] } }),
      'x.moc3': modelData,
      'x.png': 'ok',
    }
    const files = {}
    for (const [file, data] of Object.entries(names)) {
      const path = join(offline, 'Mao', file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, data)
      files[file] = { size: data.length, sha256: createHash('sha256').update(data).digest('hex') }
    }
    writeFileSync(
      dict,
      JSON.stringify({
        revision: revision.repeat(40),
        models: [
          { name: 'Mao', model: { name: 'Mao', url: '/live2d-models/Mao/Mao.model3.json' }, files },
        ],
      }),
    )
  }
  const bad = async () => {
    throw Error('unexpected network')
  }
  make('a', 'abc')
  const opts = { root, payload, offline }
  await prepareCharacters(opts)
  assert.equal(await installCharacter({ ...opts, fetchFile: bad }, 'Mao'), false)
  const live = join(root, 'assets/live2d-models/Mao')
  make('b', 'def')
  await assert.rejects(installCharacter({ ...opts, fetchFile: bad }, 'Mao'))
  assert.equal(readFileSync(join(live, 'x.moc3'), 'utf8'), 'abc')
  assert(await installCharacter(opts, 'Mao'))
  assert.equal(readFileSync(join(live + '.previous', 'x.moc3'), 'utf8'), 'abc')
  assert.equal(readFileSync(join(live, 'x.moc3'), 'utf8'), 'def')
  make('a', 'abc')
  assert(await installCharacter({ ...opts, fetchFile: bad }, 'Mao'))
  assert(existsSync(join(live, 'x.png')))
  await assert.rejects(installCharacter(opts, '../bad'))
})
test('both remote character manifests pin every file', () => {
  const entries = catalog('portable').models
  assert.equal(entries.length, 2)
  for (const { name, files } of entries) {
    assert(files[name + '.model3.json'])
    for (const spec of Object.values(files)) {
      assert.match(spec.sha256, /^[0-9a-f]{64}$/)
      assert(spec.size > 0 && spec.size < 10e6)
    }
  }
})
