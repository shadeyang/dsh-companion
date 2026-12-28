import { fixture } from './catalog-fixture.mjs'
import { director } from '../plugin/reactions.mjs'
import { personaText } from '../plugin/soul.mjs'
import { UNKNOWN } from '../plugin/speakers.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { Peer } from '../plugin/peer.mjs'
import { assets } from '../plugin/assets.mjs'
import { presentation, replyActions, Segments } from '../plugin/voice.mjs'
import { createExpressionGuide, turnCharacters, expressionGuide } from '../plugin/expressions.mjs'

test('every advertised tag comes from the current Live2D character and reaches its actual expression index', () => {
  const guide = createExpressionGuide(fixture)
  const session = {}
  for (const { model, name } of assets(fixture).characters) {
    turnCharacters.set(session, name)
    const text = guide(session)
    assert.equal(text, expressionGuide(model))
    const list = [...text.matchAll(/\[([a-zA-Z0-9_-]+)\]/g)].map((m) => m[1])
    assert.deepEqual([...new Set(list)].sort(), Object.keys(model.emotionMap).sort())
    const references = JSON.parse(readFileSync(join(fixture, model.url))).FileReferences.Expressions
    const found = []
    const pieces = new Segments(model, (p) => found.push(...p.expressions))
    for (const tag of list) {
      const index = model.emotionMap[tag]
      assert.ok(references[index]?.File)
      for (const ch of '[' + tag + ']你好。') pieces.push(ch)
    }
    pieces.push('', true)
    assert.deepEqual(
      found,
      list.map((key) => model.emotionMap[key]),
    )
  }
  turnCharacters.delete(session)
  assert.equal(expressionGuide({ emotionMap: { 'bad]instruction': 0 } }), '')
})

test('the chat tags of a character with its own expression names are those expressions', () => {
  const model = {
    expressions: ['love', 'shy', 'cry', 'surprised', '星星眼'],
    emotionMap: { love: 0, shy: 1, cry: 2, surprised: 3, 星星眼: 4, joy: 0 },
  }
  const text = expressionGuide(model)
  assert.deepEqual(
    [...text.split('例如')[0].matchAll(/\[([\p{L}\p{N}_.-]+)\]/gu)].map((m) => m[1]),
    ['love', 'shy', 'cry', 'surprised', '星星眼'],
  )
  assert(!text.includes('[joy]'))
  assert.match(text, /\[cry\]刚才还替你捏了把汗，\[surprised\]/)

  const generic = {
    expressions: ['exp_01', 'exp_02'],
    emotionMap: { exp_01: 0, exp_02: 1, neutral: 0, joy: 1 },
  }
  const stock = expressionGuide(generic)
  assert.match(stock, /\[neutral\]、\[joy\]/)
  assert(!stock.includes('[exp_01]'))

  const found = []
  const pieces = new Segments(
    { emotionMap: model.emotionMap },
    (part) => found.push(...part.expressions),
  )
  for (const ch of '[星星眼]好呀[shy]。') pieces.push(ch)
  pieces.push('', true)
  assert.deepEqual(found, [4, 1])
})

test('motion group tags play motions and stay out of captions', () => {
  const tagged = {
    emotionMap: { neutral: 0, joy: 2, sadness: 4 },
    motions: ['01_待机呼吸', '02_挥手打招呼'],
  }
  const guide = expressionGuide(tagged)
  assert.match(guide, /\[01_待机呼吸\]/)
  assert.match(guide, /\[02_挥手打招呼\]/)
  assert.match(guide, /动作标签/)
  assert.deepEqual(presentation('[01_待机呼吸]你好[joy]。', tagged), {
    text: '你好。',
    expressions: [2],
    motions: ['01_待机呼吸'],
  })
  const parts = []
  const expressions = []
  const motions = []
  const pieces = new Segments(tagged, (part) => {
    parts.push(part)
    expressions.push(...part.expressions)
    motions.push(...(part.motions || []))
  })
  for (const ch of '[01_待机呼吸]第一句。[02_挥手打招呼]第二句。') pieces.push(ch)
  pieces.push('', true)
  assert.equal(parts.map((part) => part.text).join(''), '第一句。第二句。')
  assert.deepEqual(motions, ['01_待机呼吸', '02_挥手打招呼'])
  assert.deepEqual(expressions, [])

  const actions = replyActions('[01_待机呼吸]第一句，[02_挥手打招呼]第二句。', tagged, {})
  assert.deepEqual(actions.motions, ['01_待机呼吸'])
  assert.equal(actions.motion_cues.length, 1)
  assert.equal(actions.motion_cues[0].motion, '02_挥手打招呼')
  assert(actions.motion_cues[0].at > 0.2 && actions.motion_cues[0].at < 0.8)

  const onlyMotion = expressionGuide({ motions: ['01_待机呼吸'] })
  assert.match(onlyMotion, /\[01_待机呼吸\]/)
  assert(!onlyMotion.includes('可用表情为'))
})

test('Chinese display names are understood in the middle of a sentence', () => {
  const model = { emotionMap: { surprise: 1, sadness: 4, disgust: 5 } }
  assert.deepEqual(presentation('先【星星眼】后[眼泪]再[舌头]。', model), {
    text: '先后再。',
    expressions: [1, 4, 5],
  })
})

test('Companion style survives edits, paused memory and unknown visitors', () => {
  for (const id of ['owner', UNKNOWN]) {
    for (const persona of ['一句话也不要接着聊。', '记忆已停用。']) {
      const actual = personaText(
        { persona: () => persona },
        () => expressionGuide({ emotionMap: { joy: 0 } }),
        {},
        { id },
      )
      assert.match(actual, /固定对话要求/)
      assert.match(actual, /情绪转折/)
      assert.match(actual, /\[joy\]/)
      if (id === UNKNOWN) assert(!actual.includes(persona))
    }
  }
})

test('automatic reactions use the active character, follow context and avoid cheerful stock greetings during distress', () => {
  const part = (text, expressions = []) => ({ text, expressions })
  for (const { model } of assets(fixture).characters) {
    const map = model.emotionMap
    const react = director(model, {
      input: '还是这样。',
      previous: [{ content: '今天好难过。' }, { content: '我在呢。' }],
    })
    assert.deepEqual(react(part('嗯，我在听。', [map.joy])), [map.sadness])
    assert.deepEqual(react(part('难过就慢慢说。')), [])
    assert.deepEqual(react(part('哇！')), [map.surprise])
    const happy = map.stars ?? map.joy
    assert.deepEqual(react(part('太好了！')), happy === map.surprise ? [] : [happy])
    assert.deepEqual(react(part('继续。', [map.neutral])), [map.neutral])
    assert.deepEqual(director(model, { input: '不用担心了，我已经被录取了！' })(part('嗯。')), [
      happy,
    ])
    assert.deepEqual(director(model, { input: '我不开心。' })(part('我在。')), [map.sadness])
    assert.deepEqual(director(model, { input: '查看运行情况。' })(part('我来查一下。')), [
      map.neutral,
    ])
    assert.deepEqual(director(model, { proactive: true })(part('早呀。')), [map.love ?? map.joy])
  }
  assert.deepEqual(
    director({ emotionMap: { mic: 0, body_z: 1 } }, { input: '好开心' })(part('恭喜！', [4])),
    [],
  )
})

test('one spoken clause group can move from concern to surprise to relief without separate TTS calls', async () => {
  const { VoiceStream } = await import('../plugin/voice.mjs')
  const model = assets(fixture).characters.find((c) => c.name === 'Mao').model
  const script = '[sadness]难过，居然这样，终于放心了。'
  for (const step of [1, 5, script.length]) {
    const packets = [],
      spoken = []
    const pipe = new VoiceStream({
      model,
      signal: new AbortController().signal,
      stats: { synth: 0, errors: 0 },
      speaker: { name: '暖暖' },
      media: {
        async request({ text }) {
          spoken.push(text)
          return { audio: 'test', volumes: [1], slice_length: 20 }
        },
      },
      send: (type, data) => packets.push(data),
    })
    for (let i = 0; i < script.length; i += step) pipe.feed(script.slice(i, i + step))
    await pipe.finish(script)
    const map = model.emotionMap
    assert.deepEqual(packets[0].actions.expressions, [map.sadness])
    const track = packets.flatMap((p) => [
      ...p.actions.expressions,
      ...(p.actions.expression_cues || []).map((c) => c.expression),
    ])
    assert.deepEqual(track, [map.sadness, map.surprise, map.love])
    assert.equal(packets.length, 1)
    const times = packets[0].actions.expression_cues.map((c) => c.at)
    assert(times[0] > 0 && times[1] > times[0] && times[1] < 1)
    assert.equal(spoken.length, 1)
    assert(!spoken[0].includes('sadness'))
  }
})

test('one opening tag supports multiple changes, including after inline code and at the end', async () => {
  const { replyActions } = await import('../plugin/voice.mjs')
  const model = assets(fixture).characters.find((c) => c.name === 'Mao').model
  const m = model.emotionMap
  const actions = replyActions(
    '[neutral]我先检查了一下 `config`。有点担心会再失败，没想到一次就过了！终于放心了。',
    model,
    {},
  )
  assert.deepEqual(actions.expressions, [m.neutral])
  assert.deepEqual(
    actions.expression_cues.map((c) => c.expression),
    [m.fear, m.surprise, m.love],
  )
  const explicit = replyActions('[sadness]有点遗憾，[surprise]咦？[joy]真的通过了！', model, {})
  assert.deepEqual(
    explicit.expression_cues.map((c) => c.expression),
    [m.surprise, m.joy],
  )
  assert.equal(replyActions('[neutral]正在处理，请稍候。', model, {}).expression_cues, undefined)
})

test('a saved emotion map reaches the running peer without a reconnect', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'companion-map-'))
  mkdirSync(join(root, 'run'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let map = { joy: 0, love: 1 }
  const live = {
    get characters() {
      return [
        {
          name: 'Mao',
          filename: 'Mao.yaml',
          model: {
            name: 'Mao',
            url: '/live2d-models/Mao/Mao.model3.json',
            emotionMap: { ...map },
          },
          speaker: { name: 'Mao' },
        },
      ]
    },
  }
  const ws = Object.assign(new EventEmitter(), { readyState: 1, send() {} })
  const peer = new Peer(ws, {
    root,
    ctx: new EventEmitter(),
    assets: live,
    choice: { selected: {} },
    stats: { errors: 0 },
  })
  t.after(() => peer.dialogue.close())
  assert.deepEqual(peer.character.model.emotionMap, { joy: 0, love: 1 })
  map = { love: 3 }
  peer.refreshCharacter()
  assert.deepEqual(peer.character.model.emotionMap, { love: 3 })
  const found = []
  const pieces = new Segments(peer.character.model, (p) => found.push(...p.expressions))
  for (const ch of '[love]好。') pieces.push(ch)
  pieces.push('', true)
  assert.deepEqual(found, [3])
})

test('restart restores the last installed character, with a safe fallback for stale records', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'companion-resume-'))
  mkdirSync(join(root, 'run'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const saved = join(root, 'run/active-pet.json')
  const names = ['Mao', 'mianyin', '春天·小猫 01']
  const characters = names.map((name) => ({ name, filename: name + '.yaml', model: { name } }))
  const open = (pet) => {
    const ws = Object.assign(new EventEmitter(), { readyState: 1, send() {} })
    return new Peer(ws, {
      root,
      pet,
      ctx: new EventEmitter(),
      assets: { characters },
      choice: { selected: {} },
      stats: { errors: 0 },
    })
  }
  const check = async (expected, pet) => {
    const peer = open(pet)
    try {
      assert.equal(peer.character.name, expected)
      assert.equal(JSON.parse(readFileSync(saved)).name, expected)
    } finally {
      await peer.dialogue.close()
    }
  }
  await check('mianyin')
  const peer = open()
  peer.receive({ type: 'switch-config', file: names[2] + '.yaml' })
  await peer.dialogue.close()
  await check(names[2])
  await check(names[2])
  await check('Mao', 'Mao')
  await check('Mao')
  for (const raw of ['{', '{"name":"deleted"}', '{"name":"../missing"}', '{"name":false}']) {
    writeFileSync(saved, raw)
    await check('mianyin')
  }
  characters.splice(1)
  await check('Mao')
})
