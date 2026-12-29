import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createZip,
  exportCharacter,
  imageSize,
  importCharacter,
  inferEmotionMap,
  listImported,
  peekPackageName,
  validEmotionMap,
  validateModelSpec,
  writeImported,
} from '../portable/character-package.mjs'
import { listCharacters, reservedNames, writeModelDict } from '../portable/characters.mjs'
import { assets } from '../plugin/assets.mjs'
import { expressionGuide } from '../plugin/expressions.mjs'

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-character-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
// A PNG header is enough for the size check the package validator runs.
function png(width = 16, height = 16) {
  const head = Buffer.alloc(29)
  head.writeUInt32BE(0x89504e47, 0)
  head.writeUInt32BE(0x0d0a1a0a, 4)
  head.writeUInt32BE(13, 8)
  head.write('IHDR', 12, 'ascii')
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  head[24] = 8
  head[25] = 6
  return head
}
function character(root, name = 'Nova') {
  const dir = join(root, 'assets/live2d-models', name)
  mkdirSync(join(dir, name + '.2048'), { recursive: true })
  writeFileSync(join(dir, name + '.model3.json'), spec(name))
  writeFileSync(join(dir, name + '.moc3'), 'moc')
  writeFileSync(join(dir, name + '.2048/texture_00.png'), png())
  return dir
}
const spec = (name = 'Nova', refs = {}) =>
  Buffer.from(
    JSON.stringify({
      Version: 3,
      FileReferences: {
        Moc: name + '.moc3',
        Textures: [name + '.2048/texture_00.png'],
        ...refs,
      },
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
  assert.deepEqual(
    readFileSync(join(target, 'assets/live2d-models/Nova/Nova.2048/texture_00.png')),
    png(),
  )
})
test('an export carries the corrected model configuration', async (t) => {
  const root = temp(t)
  const dir = character(root)
  writeFileSync(
    join(dir, 'Nova.model3.json'),
    spec('Nova', {
      Expressions: [{ Name: 'e1', File: 'exp.json', Value: 3 }],
      Motions: { Idle: [{ File: 'move.moc3', Speed: 0, Target: 'Nowhere' }] },
    }),
  )
  writeFileSync(join(dir, 'exp.json'), '{}')
  writeFileSync(join(dir, 'move.moc3'), 'moc')
  const out = join(root, 'Nova.zip')
  await exportCharacter({ dir, name: 'Nova', out })
  const target = temp(t)
  await importCharacter({ zip: out, root: target })
  const installed = JSON.parse(
    readFileSync(join(target, 'assets/live2d-models/Nova/Nova.model3.json'), 'utf8'),
  )
  assert.equal(installed.FileReferences.Expressions[0].Value, 1)
  assert.equal(installed.FileReferences.Motions.Idle[0].Speed, 0.01)
  assert.equal(installed.FileReferences.Motions.Idle[0].Target, 'Any')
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
      { name: 'Nova/Nova.2048/texture_00.png', data: png() },
    ]),
  )
  await assert.rejects(() => importCharacter({ zip, root: temp(t) }), /model3\.json/)
})
test('unsupported files in a package are left out instead of blocking the import', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Nova/Nova.model3.json', data: spec() },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: png() },
      { name: 'Nova/readme.txt', data: Buffer.from('hello') },
      { name: 'Nova/run.sh', data: Buffer.from('#!/bin/sh\n') },
    ]),
  )
  const target = temp(t)
  const imported = await importCharacter({ zip, root: target })
  assert.equal(imported.name, 'Nova')
  assert(!existsSync(join(target, 'assets/live2d-models/Nova/run.sh')))
  assert(!existsSync(join(target, 'assets/live2d-models/Nova/readme.txt')))
})
test('a package that uses a public character name is imported as a copy', async (t) => {
  const root = temp(t)
  const zip = join(root, 'Mao.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Mao/Mao.model3.json', data: spec('Mao') },
      { name: 'Mao/Mao.moc3', data: Buffer.from('moc') },
      { name: 'Mao/Mao.2048/texture_00.png', data: png() },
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
test('chat tags follow the expressions of the installed character', async (t) => {
  const root = temp(t)
  const dir = join(root, 'assets/live2d-models/mianyin/runtime')
  mkdirSync(join(dir, 'mianyin.2048'), { recursive: true })
  writeFileSync(
    join(dir, 'mianyin.model3.json'),
    spec('mianyin', {
      Expressions: [
        { Name: '帽子', File: 'expressions/帽子.exp3.json' },
        { Name: '星星眼', File: 'expressions/星星眼.exp3.json' },
      ],
      Motions: { '01_待机呼吸': [{ File: 'motions/01.motion3.json' }] },
    }),
  )
  writeFileSync(join(dir, 'mianyin.moc3'), 'moc')
  writeFileSync(join(dir, 'mianyin.2048/texture_00.png'), png())
  writeFileSync(
    join(root, 'assets/local-models.json'),
    JSON.stringify([
      {
        name: 'mianyin',
        url: '/live2d-models/mianyin/runtime/mianyin.model3.json',
        emotionMap: { neutral: 0, joy: 1 },
      },
    ]),
  )
  await writeModelDict(root, 'portable')
  const dict = JSON.parse(readFileSync(join(root, 'assets/model_dict.json'), 'utf8'))
  const mianyin = dict.find((model) => model.name === 'mianyin')
  assert.deepEqual(mianyin.expressions, ['帽子', '星星眼'])
  assert.deepEqual(mianyin.motions, ['01_待机呼吸'])
  assert.equal(mianyin.emotionMap['帽子'], 0)
  assert.equal(mianyin.emotionMap['星星眼'], 1)
  assert.equal(mianyin.emotionMap.joy, 1)
  const guide = expressionGuide(mianyin)
  assert.match(guide, /\[帽子\]/)
  assert.match(guide, /\[星星眼\]/)
  assert.doesNotMatch(guide, /\[01_待机呼吸\]/)
  assert.match(guide, /\[NodYes\]/)
  assert(!guide.includes('[joy]'))
  const rows = listCharacters(root, 'portable')
  assert.deepEqual(rows.find((row) => row.name === 'mianyin').model.expressions, ['帽子', '星星眼'])
  // A character that is not installed keeps the mapping it ships with.
  const haru = dict.find((model) => model.name === 'Haru')
  assert(Object.keys(haru.emotionMap).length > 3)
})
test('stock expression names keep the shipped emotion aliases as tags', async (t) => {
  const root = temp(t)
  const dir = join(root, 'assets/live2d-models/mao_pro/runtime')
  mkdirSync(join(dir, 'mao_pro.2048'), { recursive: true })
  writeFileSync(
    join(dir, 'mao_pro.model3.json'),
    spec('mao_pro', {
      Expressions: [
        { Name: 'exp_01', File: 'exp_01.exp3.json' },
        { Name: 'exp_02', File: 'exp_02.exp3.json' },
      ],
    }),
  )
  writeFileSync(join(dir, 'mao_pro.moc3'), 'moc')
  writeFileSync(join(dir, 'mao_pro.2048/texture_00.png'), png())
  writeFileSync(
    join(root, 'assets/local-models.json'),
    JSON.stringify([
      {
        name: 'mao_pro',
        url: '/live2d-models/mao_pro/runtime/mao_pro.model3.json',
        emotionMap: { neutral: 0, joy: 1 },
      },
    ]),
  )
  await writeModelDict(root, 'portable')
  const dict = JSON.parse(readFileSync(join(root, 'assets/model_dict.json'), 'utf8'))
  const mao = dict.find((model) => model.name === 'mao_pro')
  assert.deepEqual(mao.expressions, ['exp_01', 'exp_02'])
  assert.equal(mao.emotionMap.exp_01, 0)
  const guide = expressionGuide(mao)
  assert.match(guide, /\[neutral\]/)
  assert.match(guide, /\[joy\]/)
  assert(!guide.includes('[exp_01]'))
})
test('a Chinese package with its own model file name, orphan expressions and junk imports', async (t) => {
  const root = temp(t)
  const zip = join(root, 'fa.zip')
  writeFileSync(
    zip,
    createZip([
      {
        name: '示例·小猫A/示例模型.model3.json',
        data: spec('示例模型', { Motions: { '01_待机呼吸': [{ File: 'motions/01.motion3.json' }] } }),
      },
      { name: '示例·小猫A/示例模型.moc3', data: Buffer.from('moc') },
      { name: '示例·小猫A/示例模型.2048/texture_00.png', data: png() },
      { name: '示例·小猫A/motions/01.motion3.json', data: Buffer.from('{}') },
      { name: '示例·小猫A/猫耳.exp3.json', data: Buffer.from('{}') },
      { name: '示例·小猫A/读我.txt', data: Buffer.from('hi') },
      { name: '示例·小猫A/网站.url', data: Buffer.from('url') },
      { name: '__MACOSX/._示例·小猫A', data: Buffer.from('x') },
    ]),
  )
  assert.equal(await peekPackageName(zip), '示例·小猫A')
  const target = temp(t)
  const imported = await importCharacter({ zip, root: target })
  assert.equal(imported.name, '示例·小猫A')
  assert.equal(imported.model.url, '/live2d-models/示例·小猫A/示例模型.model3.json')
  assert(existsSync(join(target, 'assets/live2d-models/示例·小猫A/示例模型.model3.json')))
  assert(!existsSync(join(target, 'assets/live2d-models/示例·小猫A/读我.txt')))
  const installed = JSON.parse(
    readFileSync(join(target, 'assets/live2d-models/示例·小猫A/示例模型.model3.json'), 'utf8'),
  )
  assert.deepEqual(installed.FileReferences.Expressions, [{ Name: '猫耳', File: '猫耳.exp3.json' }])
  assert.deepEqual(Object.keys(installed.FileReferences.Motions), ['01_待机呼吸'])
  const out = join(target, 'fa-out.zip')
  await exportCharacter({
    dir: join(target, 'assets/live2d-models/示例·小猫A'),
    name: '示例·小猫A',
    out,
    model: imported.model,
  })
  const back = await importCharacter({ zip: out, root: temp(t) })
  assert.equal(back.name, '示例·小猫A')
  assert.equal(back.model.url, '/live2d-models/示例·小猫A/示例模型.model3.json')
})
test('a package whose names were decoded as CP437 is repaired', async (t) => {
  const root = temp(t)
  const zip = join(root, 'moji.zip')
  const folder = 'τñ║Σ╛ï┬╖σ░Åτî½A'
  const model = 'τñ║Σ╛ïµ¿íσ₧ï'
  writeFileSync(
    zip,
    createZip([
      { name: folder + '/' + model + '.model3.json', data: spec('示例模型') },
      { name: folder + '/' + model + '.moc3', data: Buffer.from('moc') },
      { name: folder + '/' + model + '.2048/texture_00.png', data: png() },
    ]),
  )
  assert.equal(await peekPackageName(zip), '示例·小猫A')
  const imported = await importCharacter({ zip, root: temp(t) })
  assert.equal(imported.name, '示例·小猫A')
  assert.equal(imported.model.url, '/live2d-models/示例·小猫A/示例模型.model3.json')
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
  writeFileSync(join(dir, 'mao_pro.2048/texture_00.png'), png())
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
  writeFileSync(join(dir, 'mao_pro.2048/texture_00.png'), png())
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
test('an expression value outside the range is corrected instead of refused', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      {
        name: 'Nova/Nova.model3.json',
        data: spec('Nova', {
          Expressions: [{ Name: 'e1', File: 'exp.json', Value: 1.5 }],
        }),
      },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: png() },
      { name: 'Nova/exp.json', data: Buffer.from('{}') },
    ]),
  )
  const target = temp(t)
  const imported = await importCharacter({ zip, root: target })
  assert.equal(imported.name, 'Nova')
  const installed = JSON.parse(
    readFileSync(join(target, 'assets/live2d-models/Nova/Nova.model3.json'), 'utf8'),
  )
  assert.equal(installed.FileReferences.Expressions[0].Value, 1)
})
test('an expression without a weight is accepted', async (t) => {
  const root = temp(t)
  const zip = join(root, 'ok.zip')
  writeFileSync(
    zip,
    createZip([
      {
        name: 'Nova/Nova.model3.json',
        data: spec('Nova', { Expressions: [{ Name: '帽子', File: 'exp.json' }] }),
      },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: png() },
      { name: 'Nova/exp.json', data: Buffer.from('{}') },
    ]),
  )
  const imported = await importCharacter({ zip, root: temp(t) })
  assert.equal(imported.name, 'Nova')
})
test('a motion with an impossible speed is corrected', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      {
        name: 'Nova/Nova.model3.json',
        data: spec('Nova', {
          Motions: { Idle: [{ File: 'move.moc3', Speed: 0 }] },
        }),
      },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: png() },
      { name: 'Nova/move.moc3', data: Buffer.from('moc') },
    ]),
  )
  const target = temp(t)
  await importCharacter({ zip, root: target })
  const installed = JSON.parse(
    readFileSync(join(target, 'assets/live2d-models/Nova/Nova.model3.json'), 'utf8'),
  )
  assert.equal(installed.FileReferences.Motions.Idle[0].Speed, 0.01)
})
test('a motion with an unknown target is corrected', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      {
        name: 'Nova/Nova.model3.json',
        data: spec('Nova', {
          Motions: { Idle: [{ File: 'move.moc3', Target: 'Nowhere' }] },
        }),
      },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: png() },
      { name: 'Nova/move.moc3', data: Buffer.from('moc') },
    ]),
  )
  const target = temp(t)
  await importCharacter({ zip, root: target })
  const installed = JSON.parse(
    readFileSync(join(target, 'assets/live2d-models/Nova/Nova.model3.json'), 'utf8'),
  )
  assert.equal(installed.FileReferences.Motions.Idle[0].Target, 'Any')
})
test('an oversized texture is rejected before anything is written', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      { name: 'Nova/Nova.model3.json', data: spec('Nova') },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: png(8193, 8193) },
    ]),
  )
  const target = temp(t)
  await assert.rejects(() => importCharacter({ zip, root: target }), /纹理尺寸过大/)
  assert(!existsSync(join(target, 'assets/live2d-models/Nova')))
})
test('a model that is not Cubism 3 is rejected', async (t) => {
  const root = temp(t)
  const zip = join(root, 'bad.zip')
  writeFileSync(
    zip,
    createZip([
      {
        name: 'Nova/Nova.model3.json',
        data: Buffer.from(
          JSON.stringify({
            Version: 2,
            FileReferences: { Moc: 'Nova.moc3', Textures: ['Nova.2048/texture_00.png'] },
          }),
        ),
      },
      { name: 'Nova/Nova.moc3', data: Buffer.from('moc') },
      { name: 'Nova/Nova.2048/texture_00.png', data: png() },
    ]),
  )
  await assert.rejects(() => importCharacter({ zip, root: temp(t) }), /Cubism 3/)
})
test('a broken character cannot be exported', async (t) => {
  const root = temp(t)
  const dir = join(root, 'assets/live2d-models/Nova')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'Nova.model3.json'),
    Buffer.from(
      JSON.stringify({ Version: 3, FileReferences: { Moc: 'Nova.moc3', Textures: [] } }),
    ),
  )
  writeFileSync(join(dir, 'Nova.moc3'), 'moc')
  await assert.rejects(
    () => exportCharacter({ dir, name: 'Nova', out: join(root, 'Nova.zip') }),
    /缺少纹理文件/,
  )
})
test('an imported character without a manifest gets an emotion map from its names', async (t) => {
  const root = temp(t)
  const dir = join(root, 'assets/live2d-models/Nova')
  mkdirSync(join(dir, 'Nova.2048'), { recursive: true })
  writeFileSync(
    join(dir, 'Nova.model3.json'),
    spec('Nova', {
      Expressions: [
        { Name: 'happy', File: 'happy.express.json', Value: 1 },
        { Name: 'f01', File: 'f01.express.json', Value: 1 },
      ],
    }),
  )
  writeFileSync(join(dir, 'Nova.moc3'), 'moc')
  writeFileSync(join(dir, 'Nova.2048/texture_00.png'), png())
  writeFileSync(join(dir, 'happy.express.json'), '{}')
  writeFileSync(join(dir, 'f01.express.json'), '{}')
  const out = join(root, 'Nova.zip')
  await exportCharacter({ dir, name: 'Nova', out })
  const imported = await importCharacter({ zip: out, root: temp(t) })
  assert.deepEqual(imported.model.emotionMap, { joy: 0 })
})
test('an ambiguous expression name stays unmapped', () => {
  const ambiguous = {
    FileReferences: {
      Expressions: [{ Name: 'happy_and_angry', File: 'a.express.json' }],
    },
  }
  assert.deepEqual(inferEmotionMap(ambiguous), {})
  const mixed = {
    FileReferences: {
      Expressions: [
        { Name: 'happy_and_angry', File: 'a.express.json' },
        { Name: 'joy', File: 'b.express.json' },
      ],
    },
  }
  assert.deepEqual(inferEmotionMap(mixed), { joy: 1 })
  assert.deepEqual(inferEmotionMap({ FileReferences: { Expressions: [{ Name: 'joy', File: 'b' }] } }), {
    joy: 0,
  })
})
test('an emotion map keeps only usable entries', () => {
  const expressions = [{ name: 'a' }, { name: 'b' }]
  assert.deepEqual(validEmotionMap({ joy: 0, fear: 5, 'bad key': 1, neutral: 1 }, expressions), {
    joy: 0,
    neutral: 1,
  })
})
test('the model spec validator accepts a plain character', () => {
  const have = new Set(['Nova.moc3', 'Nova.2048/texture_00.png'])
  const buffers = new Map([['Nova.2048/texture_00.png', png()]])
  const result = validateModelSpec(JSON.parse(spec('Nova')), { have, buffers })
  assert.deepEqual(result, { expressions: 0, motions: 0 })
})
test('the image size reader understands the common formats', () => {
  assert.deepEqual(imageSize(png(64, 32)), { width: 64, height: 32 })
  assert.equal(imageSize(Buffer.from('not an image')), null)
})
