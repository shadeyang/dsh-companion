import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { Soul, installSoul } from '../plugin/soul.mjs'
import { decide, Schedule } from '../plugin/schedule.mjs'
import { progressTracker } from '../plugin/turn.mjs'
import { describe, toggle, collect, replaceIdentity } from '../portable/identity.mjs'
import { SemanticIndex } from '../plugin/semantic.mjs'

function profile(t) {
  const root = mkdtempSync(join(tmpdir(), 'feature32-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const soul = new Soul(root)
  mkdirSync(soul.folder, { recursive: true })
  writeFileSync(
    soul.seed,
    JSON.stringify({ version: 1, asOf: '2026-12-16', persona: '小灵', cards: [] }),
  )
  return { root, soul }
}
test('DSH tool progress counts actual calls, tracks parallel tasks, does not expose data', () => {
  const events = []
  const next = progressTracker((stage, info) => events.push({ stage, ...info }))
  next('tool/call', { name: 'read', arguments: 'secret content' })
  next('tool/call', { name: 'cua_run_code' })
  next('approval/asked')
  next('tool/ptc-dispatch')
  next('tool/result')
  next('tool/result')
  assert.deepEqual(
    events.map((x) => x.stage),
    ['tool', 'tool', 'approval', 'tool', 'tool', 'model'],
  )
  assert.deepEqual(
    events.map((x) => x.pending),
    [1, 2, 2, 2, 1, 0],
  )
  assert.equal(events.at(-1).count, 2)
  assert.equal(events[1].category, 'computer')
  next('tool/call', { name: 'unknown-private' })
  assert.doesNotMatch(JSON.stringify(events), /secret|unknown|private|content/)
})
test('growth is learned from feedback, respects per-session evidence and can be reversed', (t) => {
  const { root, soul } = profile(t)
  assert(soul.remember('a', 'one', '说话通俗一点'))
  assert.equal(describe(root).growth.pending.length, 1)
  assert(!soul.remember('b', 'other', '以后就这样'))
  assert(soul.remember('a', 'two', '以后就这样'))
  assert.match(soul.persona(), /通俗/)
  assert(soul.remember('a', 'q', '你会弹钢琴吗？'))
  assert(soul.remember('a', 'q2', '你了解钢琴吗？'))
  assert.deepEqual(describe(root).growth.familiar, [])
  assert(soul.remember('b', 'q3', '和我聊一下钢琴好吗？'))
  assert.deepEqual(describe(root).growth.familiar, ['钢琴'])
  const target = profile(t)
  replaceIdentity(target.root, collect(root))
  assert.match(target.soul.persona(), /通俗/)
  toggle(root, soul.state().active.find((x) => x.traits.some((y) => y.certain)).id)
  assert.doesNotMatch(soul.persona(), /通俗/)
  assert.equal(describe(root).growth.pending.length, 1)
  assert(soul.remember('b', 'q4', '以后解释问题要一步一步讲'))
  assert.match(soul.persona(), /步骤/)
})
const options = {
  allowProactiveSpeak: true,
  dailyTime: '10:15',
  daily: true,
  quietStart: 22,
  quietEnd: 8,
  idleSecondsToSpeak: 30,
}
const time = new Date(2026, 11, 17, 10, 15, 10).valueOf()
test('schedule protects quiet hours, daily budget, cooldown and one idle greeting until reply', () => {
  const state = decide(options, {}, 6000, time)
  assert(state)
  assert(!decide(options, state, 400000, time + 30000))
  assert(!decide(options, state, 400000, time + 3600000))
  assert(!decide(options, { ...state, count: 3, awaiting: false }, 400000, time + 3600000))
  assert(!decide(options, {}, 600000, new Date(2026, 11, 17, 23).valueOf()))
  assert(!decide(options, {}, 600000, new Date(2026, 11, 17, 7).valueOf()))
  assert(!decide({ ...options, allowProactiveSpeak: false }, {}, 600000, time))
  assert(!decide({ ...options, onIdle: false }, {}, 600000, time + 3600000))
  assert(decide(options, { ...state, awaiting: false }, 600000, time + 3600000))
})
test('a hidden, busy, offline or expired peer cannot trigger a scheduled message, dedup survives restart', async (t) => {
  const { root, soul } = profile(t)
  const composer = {
    compose: async () => ({ text: '春风吹过来了。', raw: '春风吹过来了。', topic: 'spring' }),
  }
  const schedule = new Schedule(root, composer)
  const calls = []
  const peer = {
    streaming: true,
    samples: [],
    ws: { readyState: 1 },
    turn: (x) => {
      calls.push(x)
      x.acknowledge('played')
    },
    soul,
  }
  const opts = { ...options, ready: true }
  schedule.presence(peer, opts, time)
  await schedule.tick([peer], time + 15000)
  schedule.presence(peer, { ...opts, ready: false }, time)
  await schedule.tick([peer], time + 6000)
  schedule.presence(peer, opts, time)
  peer.busy = true
  await schedule.tick([peer], time + 6000)
  assert.equal(calls.length, 0)
  peer.busy = false
  await schedule.tick([peer], time + 6000)
  assert.equal(calls.length, 1)
  assert.deepEqual([calls[0].push, calls[0].proactive], [true, true])
  const restart = new Schedule(root, composer)
  restart.presence(peer, opts, time + 10000)
  await restart.tick([peer], time + 18000)
  assert.equal(calls.length, 1)
})
const file = resolve('run/payload/voice/semantic')
test(
  'local Chinese vectors recall a synonym with no character overlap and no cross-session leakage',
  { skip: !existsSync(file) },
  async (t) => {
    const { root } = profile(t)
    const hooks = {}
    const soul = installSoul(
      {
        on: (k, f) => (hooks[k] = f),
        systemPrompt: { variable() {}, context: (x) => (hooks.text = x.text) },
      },
      root,
    )
    soul.index = new SemanticIndex(file)
    assert(soul.remember('a', '1', '我给自行车取名叫云朵。'))
    assert(soul.remember('a', '2', '我喜欢做面包。'))
    const session = { id: 'b', header: { cwd: join(root, 'run/work') } }
    const recall = async (query) => {
      hooks['agent/inbox/claimed']({
        agent: { session },
        message: {
          id: 'test',
          source: { kind: 'user' },
          role: 'user',
          content: [{ type: 'text', text: query }],
        },
      })
      const contexts = [{ name: 'companion-memory', text: hooks.text({ session }) }]
      await hooks['system-prompt/assemble'](null, { session }, async () => ({ contexts }))
      const refreshed = hooks.text({ session })
      assert.equal(refreshed, contexts[0].text)
      return refreshed
    }
    assert.doesNotMatch(soul.snapshot('单车'), /云朵/)
    assert.match(await recall('单车'), /云朵/)
    assert.doesNotMatch(await recall('单车的付款账单'), /云朵/)
    assert.doesNotMatch(await recall('晚霞'), /云朵|面包/)
    toggle(root, soul.state().active.find((x) => x.text.includes('云朵')).id)
    assert.doesNotMatch(await recall('单车'), /云朵/)
    toggle(root, 'pause')
    assert.equal(await recall('单车'), '')
  },
)
