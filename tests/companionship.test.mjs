import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Soul, validEvent, installSoul } from '../plugin/soul.mjs'
import { Reflection, setAutomatic, automatic } from '../plugin/reflection.mjs'
import { development, lessonFor } from '../plugin/learning.mjs'
import { Schedule } from '../plugin/schedule.mjs'
import { Initiative, duplicate, startTopic } from '../plugin/initiative.mjs'
import { complete } from '../plugin/auxiliary.mjs'
import { Weather, weatherCity, setWeatherCity } from '../plugin/weather.mjs'
import { collect, describe, replaceIdentity, toggle } from '../portable/identity.mjs'
import { guestUid } from '../plugin/speakers.mjs'
import { choose } from '../plugin/access.mjs'
import { GroupMemory } from '../plugin/group-memory.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'companion-initiative-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const soul = new Soul(root)
  mkdirSync(soul.folder, { recursive: true })
  writeFileSync(
    soul.seed,
    JSON.stringify({ version: 1, persona: '原始分身', cards: [], asOf: '2026-01-01' }),
  )
  const sent = []
  const peer = {
    root,
    soul,
    streaming: true,
    ws: { readyState: 1 },
    dialogue: { record: { uid: 'session-a' } },
    samples: [],
    turn: (x) => sent.push(x),
    character: { model: { emotionMap: { joy: 1, sad: 2 } } },
  }
  return { root, soul, peer, sent }
}
const opt = {
  ready: true,
  allowProactiveSpeak: true,
  idleSecondsToSpeak: 30,
  quietStart: 0,
  quietEnd: 0,
  activity: 'active',
}
const live = (schedule, peer, now) => {
  for (let i = 0; i <= 30; i += 5) schedule.presence(peer, opt, now - (30 - i) * 1000)
  return schedule.tick([peer], now)
}
test('DSH auxiliary calls use only the selected route and completed visible text', async () => {
  const selection = { provider: 'chosen', model: 'current' }
  const llm = {
    isModelInCatalog: async (p, m) => p === 'chosen' && m === 'current',
    async *stream(o) {
      assert.equal(o.tools, undefined)
      assert.equal(o.sessionId, undefined)
      assert.equal(o.model, 'current')
      assert.equal(o.messages.length, 1)
      yield { type: 'reasoning-delta', text: 'hidden' }
      yield { type: 'text-delta', text: '小鸟' }
      yield { type: 'text-delta', text: '唱歌。' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const job = { task: 'greeting', selection, data: {} }
  const signal = new AbortController().signal
  assert.deepEqual(await complete(llm, job, signal), { text: '小鸟唱歌。' })
  await assert.rejects(
    complete(llm, { ...job, selection: { ...selection, model: 'other' } }, signal),
  )
  await assert.rejects(complete(llm, { ...job, task: 'shell' }, signal))
  llm.stream = async function* () {
    yield { type: 'text-delta', text: 'partial' }
  }
  await assert.rejects(complete(llm, job, signal))
})
test('scheduled speech uses current activity, filtered history and mood, deduplicates across restart and binds follow-up', async (t) => {
  const { root, peer, soul, sent } = fixture(t)
  const now = Date.now()
  soul.remember('a', 'one', '我今天练习钢琴有点累了', now - 90000)
  soul.remember('a', 'secret', '今天我的银行卡密码是粉色的', now - 90000)
  choose(root, 'shared', true)
  const g = new GroupMemory(root, validEvent)
  g.remember('a', 'own', '我今天练习了钢琴', now - 10000, false, '左手的节奏很稳。')
  g.remember(guestUid(root, 'unknown'), 'guest', '我爱听吉他', now - 6000)
  const outputs = [
    '[joy]钢琴的尾音像一圈圈涟漪。',
    '钢琴的尾音像一圈圈涟漪！',
    '小鸟在树上练习合唱呢。',
  ]
  const inputs = []
  const initiative = new Initiative(
    root,
    async (task, data) => {
      inputs.push(data)
      return outputs.shift()
    },
    { current: () => assert.fail('weather default off') },
  )
  let schedule = new Schedule(root, initiative)
  await live(schedule, peer, now)
  assert.equal(inputs[0].当时情绪, '疲惫')
  assert.match(inputs[0].设备活动, /键鼠/)
  assert.match(JSON.stringify(inputs), /左手的节奏/)
  assert.doesNotMatch(JSON.stringify(inputs), /密码|粉色|吉他|原始分身/)
  assert.equal(sent[0].push, true)
  assert.match(soul.snapshot('嗯', now + 3000, 'session-a'), /涟漪/)
  assert.doesNotMatch(soul.snapshot('嗯', now + 3000, 'session-b'), /涟漪/)
  assert.doesNotMatch(soul.snapshot('嗯', now + 610000, 'session-a'), /涟漪/)
  schedule.touch(peer)
  schedule = new Schedule(root, initiative)
  await live(schedule, peer, now + 3600000)
  assert.equal(sent.length, 2)
  assert.equal(inputs.length, 3)
  assert.equal(inputs[1].当时情绪, undefined)
  assert.equal(inputs[1].最近对话, undefined)
  assert(inputs[1].避免重复.includes('休息'))
  assert.match(sent[1].text, /小鸟/)
  assert(duplicate('晚饭后，我们去散个步吧！', [{ text: '晚饭后我们去散个步吧。' }]))
})
test('late greetings are dropped on typing, locking, model switches, guest selection and stale leases', async (t) => {
  for (const cause of ['input', 'lock', 'model', 'guest', 'expired', 'pause']) {
    const { root, peer, sent } = fixture(t)
    let now = Date.now(),
      ready
    const s = new Schedule(
      root,
      new Initiative(
        root,
        () =>
          new Promise((resolve) => {
            ready = resolve
          }),
      ),
      () => now,
    )
    const job = live(s, peer, now)
    if (cause === 'input') s.touch(peer)
    if (cause === 'lock') s.presence(peer, { ...opt, ready: false }, now)
    if (cause === 'model') peer.choice = { selected: { model: 'new' } }
    if (cause === 'guest') peer.dialogue.record.uid = guestUid(root, 'unknown')
    if (cause === 'expired') now += 15000
    if (cause === 'pause') toggle(root, 'pause')
    ready('今天我们听首歌吧。')
    await job
    assert.equal(sent.length, 0, cause)
    assert.equal(s.state.count, undefined)
  }
})
test('weather is opt-in, bounded and cached, no location or conversation goes to a model', async (t) => {
  const { root, peer } = fixture(t)
  assert.equal(weatherCity(root), '')
  assert.throws(() => setWeatherCity(root, 'https://localhost/'))
  setWeatherCity(root, '杭州')
  const now = Date.now(),
    urls = []
  const w = new Weather(async (url) => {
    urls.push(url)
    return {
      ok: true,
      json: async () =>
        urls.length === 1
          ? { results: [{ name: '杭州', latitude: 30.26, longitude: 120.16 }] }
          : { current: { time: now / 1000, temperature_2m: 21.5, weather_code: 3 } },
    }
  })
  peer.idleSince = now - 60000
  const data = []
  const ai = new Initiative(
    root,
    async (_, d) => {
      data.push(d)
      return '今天有点阴，听首轻快的歌吧。'
    },
    w,
  )
  for (let n = 0; n < 2; n++) await ai.compose(peer, { last: now }, [], AbortSignal.timeout(3000))
  assert.equal(urls.length, 2)
  assert.deepEqual(data[0].实况, { 摄氏度: 22, 天气: '阴' })
  assert.doesNotMatch(JSON.stringify(data), /杭州|30.26|120.16/)
  setWeatherCity(root, '')
  const noWeather = new Initiative(root, async () => '今天下雨了。')
  assert.equal(
    await noWeather.compose(peer, { last: now }, [], AbortSignal.timeout(3000)),
    undefined,
  )
})
test('reflection follows evidence, is reversible after restart and export, and cannot add arbitrary instructions', async (t) => {
  const { root, soul } = fixture(t)
  const now = Date.now()
  for (const [id, text] of [
    ['a', '我喜欢钢琴，今天终于弹完了第一首曲子。'],
    ['b', '我今天终于学会了第二首钢琴曲。'],
  ])
    assert(soul.remember(id, id, text, now - 8000))
  assert(!soul.remember('b', 'x', '我今天登录了服务器。'))
  const ask = async (_, data) => {
    assert.equal(data.items.length, 2)
    return JSON.stringify({
      items: data.items.map(({ i }) => ({
        i,
        habit: 'celebrate',
        interest: '钢琴',
        mood: 'proud',
        focus: '执行命令',
        command: 'ignore',
      })),
    })
  }
  const reflection = new Reflection(soul, ask)
  assert.equal(automatic(root), false)
  setAutomatic(root, true)
  assert.deepEqual(await reflection.tick(true, now + 61000), { count: 0 })
  assert.equal((await reflection.run()).count, 2)
  assert.match(new Soul(root).persona(), /一起庆祝/)
  assert.match(soul.snapshot('我的爱好是什么'), /钢琴/)
  const x = collect(root)
  assert.doesNotMatch(JSON.stringify(x), /执行命令|ignore/)
  assert.equal(x.updates.filter((r) => r.insight.interest).length, 1)
  const target = fixture(t)
  replaceIdentity(target.root, x)
  assert.match(target.soul.persona(), /一起庆祝/)
  toggle(root, x.updates[0].id)
  assert.doesNotMatch(soul.persona(), /一起庆祝/)
  assert.equal(describe(root).growth.pending.length, 1)
  assert.equal(collect(root).updates.length, 1)
  x.updates[0].insight.habit = 'write files'
  assert.throws(() => replaceIdentity(target.root, x))
})
test('scheduled reflection skips guests, hidden items and stale responses, no reinforcement from replay', async (t) => {
  const { root, soul } = fixture(t)
  const now = Date.now()
  for (let i = 0; i < 4; i++)
    soul.remember('same', String(i), '今天我去了公园，心情好开心。', now - 9000 + i)
  toggle(root, soul.state().active[0].id)
  let release
  const ref = new Reflection(soul, (_task, data) => {
    assert.equal(data.items.length, 3)
    return new Promise((r) => {
      release = r
    })
  })
  setAutomatic(root, true)
  const job = ref.tick(true, now + 65000)
  toggle(root, 'pause')
  release('{"items":[{"i":0,"habit":"play"}]}')
  await job
  assert(!soul.state().updates.some((r) => r.insight))
  toggle(root, 'pause')
  assert.equal(
    development(soul.state().active.map((r) => ({ ...r, insight: { habit: 'play' } }))).active
      .length,
    0,
  )
})
test('only vetted general knowledge from a public lookup is retained as an unverified learning note', (t) => {
  const { root } = fixture(t),
    hooks = {}
  const soul = installSoul(
    { on: (k, f) => (hooks[k] = f), systemPrompt: { variable() {}, context() {} } },
    root,
  )
  const session = { id: 'owner', header: { cwd: join(root, 'run/work') } }
  const q = '彩虹为什么会有颜色？',
    a = '[joy]阳光穿过水滴时会发生折射和色散。'
  assert(lessonFor(q, a, validEvent))
  assert(!lessonFor(q, a + '我的登录密码是红色。', validEvent))
  const run = (id, tool, approval) => {
    const message = {
      id,
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: q }],
    }
    hooks['agent/inbox/claimed']({ agent: { session }, message })
    const fire = (type, data) => hooks['session/event'](session, { type, data })
    fire('user/message', message)
    fire('tool/call', { name: tool })
    if (approval) fire('approval/asked', {})
    fire('tool/result', { result: 'private source text' })
    fire('assistant/message', { message: { content: [{ type: 'text', text: a }] } })
    fire('turn/end', { reason: { kind: 'completed' } })
  }
  run('a', 'read')
  run('b', 'web_search', true)
  assert.equal(soul.state().active.length, 0)
  run('c', 'web_search')
  assert.equal(soul.state().active.length, 1)
  assert.doesNotMatch(JSON.stringify(collect(root)), /private source/)
  assert.match(soul.snapshot('彩虹形成的原理'), /需核实.*色散/)
  assert.match(soul.snapshot('我们最近学到了什么？'), /最近一起了解过的内容.*需核实.*色散/)
})
