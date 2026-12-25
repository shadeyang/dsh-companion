import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createZip,
  exportCharacter,
  importCharacter,
  listImported,
  peekPackageName,
  writeImported,
} from '../portable/character-package.mjs'
import { listCharacters, reservedNames, writeModelDict } from '../portable/characters.mjs'
import { assets } from '../plugin/assets.mjs'

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-character-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function character(root, name = 'Nova') {
  const dir = join(root, 'assets/live2d-models', name)
  mkdirSync(join(dir, name + '.2048'), { recursive: true })
  writeFileSync(
    join(dir, name + '.model3.json'),
    JSON.stringify({
      FileReferences: { Moc: name + '.moc3', Textures: [name + '.2048/texture_00.png'] },
    }),
  )
  writeFileSync(join(dir, name + '.moc3'), 'moc')
  writeFileSync(join(dir, name + '.2048/texture_00.png'), 'png')
  return dir
}
const spec = (name = 'Nova') =>
  Buffer.from(
    JSON.stringify({
      FileReferences: { Moc: name + '.moc3', Textures: [name + '.2048/texture_00.png'] },
    }),
  )

test('a character package round trips through export and import', async (t) => {
  const root = temp(t)
  const dir = character(root)
  const out = join(root, 'Nova.zip')
  const exported = await exportCharacter({ dir, name: 'Nova', out })
  assert.equal(exported.files, 3)
  const target = temp(t)
  const imported = await importCharacter({ zip: out, root: target })
  assert.equal(imported.name, 'Nova')
  assert.equal(imported.model.url, '/live2d-models/Nova/Nova.model3.json')
  assert.equal(readFileSync(join(target, 'assets/live2d-models/Nova/Nova.moc3'), 'utf8'), 'moc')
  assert.equal(
    readFileSync(join(target, 'assets/live2d-models/Nova/Nova.2048/texture_00.png'), 'utf8'),
    'png',
  )
})
test('the exported package is a standard zip archive', async (t) => {
  const root = temp(t)
  const out = join(root, 'Nova.zip')
  await exportCharacter({ dir: character(root), name: 'Nova', out })
  if (!existsSync('/usr/bin/unzip')) return
  const listing = execFileSync('/usr/bin/unzip', ['-l', out], { encoding: 'utf8' })
  assert.match(listing, /Nova\/Nova\.model3\.json/)
  assert.match(listing, /Nova\/Nova\.2048\/texture_00\.png/)
  execFileSync('/usr/bin/unzip', ['-t', out])
})
test('an unsafe path is rejected before anything is written', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Nova/Nova.model3.json', data: spec() },
      { name: 'Nova/../escape.png', data: Buffer.from('x') },
    ]),
  )
  const target = temp(t)
  await assert.rejects(() => importCharacter({ zip, root: target }), /不安全的路径/)
  assert(!existsSync(join(target, 'assets/live2d-models/Nova')))
})
test('an incomplete package is rejected', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Nova/Nova.model3.json', data: spec() },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
    ]),
  )
  await assert.rejects(() => importCharacter({ zip, root: temp(t) }), /缺少资源/)
})
test('a package without the model definition is rejected', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: Buffer.from('png') },
    ]),
  )
  await assert.rejects(() => importCharacter({ zip, root: temp(t) }), /model3\.json/)
})
test('unsupported file types are rejected', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Nova/Nova.model3.json', data: spec() },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: Buffer.from('png') },
      { name: 'Nova/run.sh', data: Buffer.from('#!/bin/sh\n') },
    ]),
  )
  await assert.rejects(() => importCharacter({ zip, root: temp(t) }), /不支持的文件类型/)
})
test('a package that uses a public character name is imported as a copy', async (t) => {
  const root = temp(t)
  const zip = join(root, 'Mao.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Mao/Mao.model3.json', data: spec('Mao') },
      { name: 'Mao/Mao.moc3', data: Buffer.from('moc') },
      { name: 'Mao/Mao.2048/texture_00.png', data: Buffer.from('png') },
    ]),
  )
  const target = temp(t)
  const imported = await importCharacter({ zip, root: target, reserved: ['Mao'] })
  assert.equal(imported.name, 'Mao-2')
  assert.equal(imported.copied, true)
  assert.equal(imported.model.url, '/live2d-models/Mao-2/Mao-2.model3.json')
  assert(existsSync(join(target, 'assets/live2d-models/Mao-2/Mao-2.model3.json')))
  assert(existsSync(join(target, 'assets/live2d-models/Mao-2/Mao.moc3')))
})
test('imported characters stay in the model dictionary after a restart', async (t) => {
  const root = temp(t)
  const out = join(root, 'Nova.zip')
  await exportCharacter({ dir: character(root), name: 'Nova', out })
  const imported = await importCharacter({ zip: out, root })
  await writeImported(root, [imported.model])
  await writeModelDict(root, 'portable')
  const dict = JSON.parse(readFileSync(join(root, 'assets/model_dict.json'), 'utf8'))
  assert(dict.some((model) => model.name === 'Nova'))
  assert(dict.some((model) => model.name === 'Mao'))
  assert.equal(listImported(root).length, 1)
  const rows = listCharacters(root, 'portable')
  assert.equal(rows.find((row) => row.name === 'Nova').installed, true)
  assert.equal(rows.find((row) => row.name === 'Nova').source, 'imported')
  assert.equal(rows.find((row) => row.name === 'Mao').installed, false)
})
test('an imported character is offered to the desktop pet', async (t) => {
  const root = temp(t)
  const out = join(root, 'Nova.zip')
  await exportCharacter({ dir: character(root), name: 'Nova', out })
  const imported = await importCharacter({ zip: out, root })
  await writeImported(root, [imported.model])
  await writeModelDict(root, 'portable')
  const fixture = temp(t)
  mkdirSync(join(fixture, 'live2d-models', 'Nova'), { recursive: true })
  writeFileSync(join(fixture, 'live2d-models', 'Nova', 'Nova.model3.json'), spec().toString())
  writeFileSync(join(fixture, 'model_dict.json'), readFileSync(join(root, 'assets/model_dict.json')))
  const characters = assets(fixture).characters
  const nova = characters.find((item) => item.name === 'Nova')
  assert(nova)
  assert.equal(nova.filename, 'Nova.yaml')
  assert.equal(nova.speaker.avatar, 'companion.png')
  assert(!characters.some((item) => item.name === 'Mao'))
})
test('the package name can be read before the package is installed', async (t) => {
  const root = temp(t)
  const out = join(root, 'Nova.zip')
  await exportCharacter({ dir: character(root), name: 'Nova', out })
  assert.equal(await peekPackageName(out), 'Nova')
  const bad = join(root, 'bad.zip')
  writeFileSync(bad, createZip([{ name: 'a/one.txt', data: Buffer.from('x') }]))
  assert.equal(await peekPackageName(bad), 'a')
  await assert.rejects(() => peekPackageName(join(root, 'missing.zip')))
})
test('importing the same name again replaces the installed character', async (t) => {
  const root = temp(t)
  const out = join(root, 'Nova.zip')
  await exportCharacter({ dir: character(root), name: 'Nova', out })
  await importCharacter({ zip: out, root })
  const dir = join(root, 'assets/live2d-models', 'Nova')
  writeFileSync(join(dir, 'stale.txt'), 'old')
  await importCharacter({ zip: out, root })
  assert(!existsSync(join(dir, 'stale.txt')))
  assert.equal(readFileSync(join(dir, 'Nova.moc3'), 'utf8'), 'moc')
})
test('a private character keeps its own layout and is still listed', (t) => {
  const root = temp(t)
  const dir = join(root, 'assets/live2d-models/mao_pro/runtime')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'mao_pro.model3.json'), spec('mao_pro').toString())
  writeFileSync(join(dir, 'mao_pro.moc3'), 'moc')
  writeFileSync(
    join(root, 'assets/local-models.json'),
    JSON.stringify([
      {
        name: 'mao_pro',
        url: '/live2d-models/mao_pro/runtime/mao_pro.model3.json',
        kScale: 0.3,
      },
    ]),
  )
  const local = listCharacters(root, 'portable').find((row) => row.name === 'mao_pro')
  assert(local)
  assert.equal(local.source, 'local')
  assert.equal(local.installed, true)
  assert.equal(local.count, 2)
})
test('a private character exports as a package another device can import', async (t) => {
  const root = temp(t)
  const dir = join(root, 'assets/live2d-models/mao_pro/runtime')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'mao_pro.model3.json'), spec('mao_pro').toString())
  writeFileSync(join(dir, 'mao_pro.moc3'), 'moc')
  mkdirSync(join(dir, 'mao_pro.2048'), { recursive: true })
  writeFileSync(join(dir, 'mao_pro.2048/texture_00.png'), 'png')
  const out = join(root, 'mao_pro.zip')
  await exportCharacter({ dir, name: 'mao_pro', out })
  const target = temp(t)
  const imported = await importCharacter({ zip: out, root: target })
  assert.equal(imported.name, 'mao_pro')
  assert.equal(
    readFileSync(
      join(target, 'assets/live2d-models/mao_pro/mao_pro.model3.json'),
      'utf8',
    ),
    spec('mao_pro').toString(),
  )
})
test('an exported character can be imported back without being listed twice', async (t) => {
  const root = temp(t)
  const dir = join(root, 'assets/live2d-models/mao_pro/runtime')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'mao_pro.model3.json'), spec('mao_pro').toString())
  writeFileSync(join(dir, 'mao_pro.moc3'), 'moc')
  mkdirSync(join(dir, 'mao_pro.2048'), { recursive: true })
  writeFileSync(join(dir, 'mao_pro.2048/texture_00.png'), 'png')
  writeFileSync(
    join(root, 'assets/local-models.json'),
    JSON.stringify([
      {
        name: 'mao_pro',
        url: '/live2d-models/mao_pro/runtime/mao_pro.model3.json',
      },
    ]),
  )
  const out = join(root, 'mao_pro.zip')
  await exportCharacter({ dir, name: 'mao_pro', out })
  const imported = await importCharacter({
    zip: out,
    root,
    reserved: reservedNames('portable'),
  })
  await writeImported(root, [imported.model])
  await writeModelDict(root, 'portable')
  const dict = JSON.parse(readFileSync(join(root, 'assets/model_dict.json'), 'utf8'))
  assert.equal(dict.filter((model) => model.name === 'mao_pro').length, 1)
})
test('only public character names are reserved for import', () => {
  assert(reservedNames('portable').includes('Mao'))
  assert(!reservedNames('portable').includes('mao_pro'))
  assert(!reservedNames('portable').includes('mianyin'))
})
