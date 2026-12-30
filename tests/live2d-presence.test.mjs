import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

const ts = createRequire(import.meta.url)('../desktop/node_modules/typescript')
const source = readFileSync('desktop/src/renderer/src/utils/live2d-presence.ts', 'utf8')
const api = {}
Function('exports', ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText)(api)
const { IdleMotions, LivePose, Presence } = api

test('idle picks only loaded motions, without repeats or cross-model history', () => {
  const groups = new Map([['Tap', [0]], ['待机呼吸', [2]], ['Idle', [0, 2, 3]]])
  const idle = new IdleMotions(groups)
  const next = () => idle.next(() => 0)
  assert.deepEqual(next(), { group: 'Idle', index: 0 })
  assert.equal(next().index, 2)
  assert.equal(next().index, 0)
  assert.equal(new IdleMotions(groups).next(() => 0).index, 0)
  groups.set('Idle', [])
  const single = new IdleMotions(groups)
  assert.deepEqual(single.next(), { group: '待机呼吸', index: 2 })
  assert.equal(single.next().index, 2)
  groups.delete('待机呼吸')
  assert.equal(new IdleMotions(groups).next().group, 'Tap')
  assert.equal(new IdleMotions(new Map([['', [1]]])).next().index, 1)
  assert.equal(new IdleMotions(new Map()).next(), undefined)
})

test('rest, wake, listening and text input use only local activity', () => {
  const state = new Presence()
  state.input(0)
  assert.equal(state.phase(100, false), 'typing')
  assert.equal(state.phase(3000, false), 'idle')
  assert.equal(state.phase(180000, false), 'rest')
  state.wake(190000)
  assert.equal(state.phase(190000, false), 'idle')
  const mic = new Presence()
  mic.listen(true)
  assert.equal(mic.phase(performance.now(), false), 'listening')
  mic.listen(false)
  assert.equal(mic.phase(performance.now(), false), 'idle')
})

test('late events, failed turns and interruptions cannot trigger completion', () => {
  const state = new Presence()
  state.begin('old')
  state.begin('current')
  state.progress('old', 'tool')
  state.finish('old')
  assert.equal(state.phase(10, false), 'thinking')
  state.progress('current', 'approval')
  assert.equal(state.phase(20, false), 'executing')
  assert.equal(state.phase(30, true), 'speaking')
  state.cancel(40)
  state.finish('current', 50)
  assert.equal(state.phase(60, false), 'idle')
  state.begin('text')
  state.finish('text', 100)
  assert.equal(state.phase(150, false), 'complete')
  assert.equal(state.phase(1300, false), 'idle')
})

test('pose blends gaze, debounces approaches and yields to explicit motions', () => {
  const pose = new LivePose()
  pose.hover(.25, .1, 0)
  pose.update('idle', 400, .05, false)
  assert(pose.pitch > 0 && pose.x > 0 && pose.x < .25)
  pose.leave()
  pose.hover(.25, .1, 900)
  pose.update('idle', 1300, .1, false)
  assert(pose.pitch < 1)
  for (let i = 0; i < 20; i++) pose.update('idle', 2600 + i * 100, .1, false)
  assert(Math.abs(pose.x) < .001)
  pose.update('rest', 190000, .1, false)
  assert(pose.pitch < 0 && pose.pitch > -12)
  for (let i = 0; i < 20; i++) pose.update('thinking', 191000 + i * 100, .1, true)
  assert(Math.abs(pose.pitch) < .001)
  pose.update('thinking', 194000, .1, false)
  assert(pose.pitch > 0)
})

test('visible avatar keeps its interactive cadence through idle, rest and redisplay', () => {
  const source = readFileSync('desktop/src/renderer/WebSDK/src/lappdelegate.ts', 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const modules = {
    './lappdefine': { LIMITED_FRAME_RATE: 60, ENABLE_LIMITED_FRAME_RATE: true },
    './lapppal': { LAppPal: { updateTime() {} } },
    './lappglmanager': { gl: new Proxy({}, { get: () => () => {} }) },
    '../../src/utils/live2d-presence': { presence: new Presence() },
  }
  let visibility, next
  let draws = 0
  const window = { api: { onRenderVisibility(fn) {
    visibility = fn
    fn(true)
    return () => {}
  } } }
  const out = {}
  Function('exports', 'require', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', js)(
    out, name => modules[name] || {}, window, fn => { next = fn; return 1 }, () => { next = undefined },
  )
  const delegate = out.s_instance = Object.create(out.LAppDelegate.prototype)
  delegate._view = { render() { draws++ } }
  delegate.run()
  function checkSecond(start) {
    const before = draws
    for (let i = 0; i < 60; i++) next(start + i * 1000 / 60)
    assert.equal(draws - before, 60)
  }
  checkSecond(100)
  checkSecond(10000)
  checkSecond(300000)
  visibility(false)
  assert.equal(next, undefined)
  visibility(true)
  checkSecond(400000)
  delegate.stopLoop()
  assert.equal(next, undefined)
})
