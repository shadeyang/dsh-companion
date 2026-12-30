import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { describeModel, saveInteraction } from '../portable/characters.mjs'
import { expressionGuide } from '../plugin/expressions.mjs'
import { Segments, VoiceStream } from '../plugin/voice.mjs'

const ts = createRequire(import.meta.url)('../desktop/node_modules/typescript')
const source = readFileSync('desktop/src/renderer/src/utils/live2d-interaction.ts', 'utf8')
const api = {}
Function('exports', ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText)(api)
const { Feedback, InteractionView, covers } = api

test('appearance bindings select a concrete entry, preserve tag ownership and expire on spec change', async t => {
  const root = mkdtempSync(join(tmpdir(), 'companion-action-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'assets'))
  const model = { name: 'A', url: 'model.json' }
  const path = join(root, 'assets', model.url)
  const spec = { FileReferences: {
    Expressions: [{ Name: 'NodYes', File: 'a.json' }],
    Motions: { Actions: [{ File: 'a' }, { File: 'b' }], Idle: [{ File: 'c' }] },
  } }
  writeFileSync(path, JSON.stringify(spec))
  const first = describeModel(root, model)
  assert.deepEqual(first.interaction.actions.Act_NodYes.entries, [])
  assert.doesNotMatch(expressionGuide(first), /\[(Idle|Actions|WaveHello)\]/i)
  const hand = { group: 'Actions', index: 1 }
  const data = { version: first.interaction.version, bindings: { hand, WaveHello: hand },
    zones: [{ part: 'hand', x: -.1, y: .3, w: .1, h: .2 }] }
  await saveInteraction(root, first, data)
  const saved = describeModel(root, first)
  assert.deepEqual(saved.interaction.actions.WaveHello.entries, [hand])
  assert.deepEqual(saved.interaction.zones, data.zones)
  assert.match(expressionGuide(saved), /\[WaveHello\]/)
  await assert.rejects(saveInteraction(root, first, { ...data, bindings: { hand: { ...hand, index: 2 } } }))
  await assert.rejects(saveInteraction(root, first, { ...data, zones: [{ ...data.zones[0], w: 0 }] }))
  spec.FileReferences.Motions.Actions.pop()
  writeFileSync(path, JSON.stringify(spec))
  await assert.rejects(saveInteraction(root, first, data))
  assert.deepEqual(describeModel(root, saved).interaction.zones, [])
})

const actions = Object.fromEntries(['NodYes', 'ShakeNo', 'HeadTilt', 'BowThanks'].map(kind => [kind, { kind, entries: [] }]))
const model = { emotionMap: { joy: 0, surprise: 1 }, interaction: { actions, bindings: {} } }
test('split text-only stream preserves paired cues and repeated gestures without a turn quota', async () => {
  const packets = []
  const stream = new VoiceStream({ model, turn: 't', signal: new AbortController().signal,
    natural: { continuous: true }, onCaption: packet => packets.push(packet) })
  stream.stopReading()
  const text = '[joy][NodYes]行呀！[HeadTilt][surprise]真的吗？[ShakeNo][NodYes][joy]确认啦。[joy][BowThanks]谢谢！'
  for (const c of text) stream.feed(c)
  await stream.finish(text)
  assert.equal(packets.map(p => p.display_text.text).join(''), '行呀！真的吗？确认啦。谢谢！')
  assert.deepEqual(packets.map(p => p.actions.motions?.[0]), ['NodYes', 'HeadTilt', 'NodYes', 'BowThanks'])
  assert.deepEqual(packets.map(p => p.actions.expressions[0]), [0, 1, 0, 0])
})
test('opening inference only matches direct phrases and respects explicit choices', () => {
  const first = text => {
    const parts = []
    new Segments(model, p => parts.push(p)).push(text, true)
    return parts[0].motions?.[0]
  }
  assert.equal(first('好的！'), 'NodYes')
  assert.equal(first('[HeadTilt]好的！'), 'HeadTilt')
  for (const text of ['“好的！”', '并非好的。', '好的代码。', '好的？']) assert.equal(first(text), undefined)
})
test('model-space hit testing accounts for pan, zoom, transparent pixels and triangle boundaries', () => {
  const view = new InteractionView()
  const canvas = { width: 400, height: 400, getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 200 }) }
  const m = view.matrix
  m[0] = m[5] = 2
  m[12] = .5
  assert.deepEqual(view.point(canvas, 160, 70), { x: 0, y: .25 })
  const vertices = [0,0, 1,0, 0,1]
  assert(covers(vertices, [0,1,2], { x: .1, y: .2 }))
  assert(!covers(vertices, [0,1,2], { x: .9, y: .8 }))
  let note
  view.tap({}, canvas, 160, 70, {}, msg => { note = msg })
  view.frame(m, { readPixels() {} })
  assert.equal(note, '')
})
test('touch expression fades before expiry and leaves a replacement expression alone', () => {
  const feedback = new Feedback()
  let stops = 0
  const live = { _motions: { getValue: () => false }, _expressions: { getValue: () => true },
    _modelSetting: { getExpressionCount: () => 1, getExpressionName: () => 'joy' },
    setExpression() { feedback.expressionChanged() }, stopTouchExpression() { stops++ } }
  const weight = now => feedback.update(live, now, false, 0).expressionWeight
  feedback.touch(live, 'head', model, 0, 0, 100)
  assert.equal(weight(980), 1)
  assert.equal(weight(1140), .5)
  assert(weight(1299) < .001)
  assert.equal(stops, 0)
  weight(1300)
  assert.equal(stops, 1)
  feedback.touch(live, 'hand', model, 0, 0, 1400)
  assert.equal(weight(2440), .5)
  live.setExpression('reply')
  assert.equal(weight(2450), 1)
  weight(2600)
  assert.equal(stops, 1)
})

test('touch cooldown is local to each part, speech wins and text cues clear on interruption', () => {
  const feedback = new Feedback()
  const names = []
  const live = { _motions: { getValue: () => false }, _expressions: { getValue: () => true },
    _modelSetting: { getExpressionCount: () => 2, getExpressionName: i => ['joy', 'surprise'][i] },
    setExpression: name => names.push(name), stopTouchExpression() {} }
  assert.match(feedback.touch(live, 'head', model, 0, 0, 10), /点头/)
  assert.equal(feedback.touch(live, 'head', model, 0, 0, 20), '冷却中')
  assert.match(feedback.touch(live, 'cheek', model, 0, 0, 30), /歪头/)
  feedback.update(live, 50, true, 1)
  assert.equal(feedback.touch(live, 'body', model, 0, 0, 60), '视线跟随')
  for (const [i, motion] of ['NodYes', 'HeadTilt', 'BowThanks'].entries())
    feedback.caption(live, 2, model.interaction, i % 2, motion)
  feedback.update(live, 100, true, 2)
  assert(feedback.update(live, 500, true, 2).pitch < -10)
  feedback.update(live, 950, false, 2)
  assert(feedback.update(live, 1350, false, 2).roll > 10)
  assert.equal(feedback.update(live, 2000, false, 3).pitch, 0)
  assert.deepEqual(names, ['joy','surprise','joy','surprise'])
})

test('pet bounds snap on release in CSS pixels and permit panning oversized characters', () => {
  const fit = (pos, snap, scale = 1) => api.fitPetAxis(pos, -0.5, 1, scale, 1, 1000, snap)
  assert.equal(fit(0.46, false), 0.46)
  assert.equal(fit(0.46, true), 0.484)
  assert.equal(fit(-0.46, true), -0.484)
  assert.equal(fit(0.41, true), 0.41)
  for (const direction of [-1, 1]) {
    for (const snap of [false, true]) {
      for (const value of [0.501, 1, 1.499])
        assert.equal(fit(value * direction, snap), value * direction)
      assert.equal(fit(1.5 * direction, snap), 0.484 * direction)
      assert.equal(fit(2.45 * direction, snap, 3), 2.45 * direction)
    }
  }
  assert.equal(fit(-3, false), -0.484)
  assert.equal(fit(0.3, false, 3), 0.3)
  assert.equal(fit(4, false, 3), 0.516)
})
