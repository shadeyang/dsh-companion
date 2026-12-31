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
    turn: (x) => {
      sent.push(x)
      x.acknowledge('played')
    },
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

test('daily catch-up lasts one local hour, respects quiet hours and never double delivers', async (t) => {
  const { root, peer, sent } = fixture(t)
  let now = new Date(2026, 11, 28, 9, 51).getTime()
  const schedule = new Schedule(
    root,
    { compose: async () => ({ raw: '早晨的风有一点甜。', text: '早晨的风有一点甜。' }) },
    () => now,
  )
  const prefs = { ...opt, onIdle: false, daily: true, dailyTime: '09:00', cooldownMinutes: 10 }
  const tick = async (opts = prefs) => {
    schedule.presence(peer, opts, now - 7000)
    schedule.presence(peer, opts, now)
    await schedule.tick([peer], now)
  }
  await tick({ ...prefs, quietStart: 8, quietEnd: 10 })
  assert.equal(sent.length, 0)
  await tick()
  assert.equal(sent.length, 1)
  assert.equal(schedule.state.dailyDay, '2026-12-28')
  now += 7 * 60000
  await tick()
  assert.equal(sent.length, 1)
  now = new Date(2026, 11, 29, 10, 0).getTime()
  await tick()
  assert.equal(sent.length, 1)
})
test('old exhausted attempts no longer block, failures back off across restarts and SILENT never counts', async (t) => {
  const { root, peer, sent } = fixture(t)
  let now = Date.now(),
    calls = 0
  const file = join(root, 'run/proactive-state.json')
  writeFileSync(
    file,
    JSON.stringify({ attempts: 6, attemptDay: new Date(now).toLocaleDateString('sv-SE') }),
  )
  const initiative = new Initiative(root, async () => {
    calls++
    if (calls === 1) throw Error('MODEL_UNAVAILABLE')
    if (calls === 2) throw Error('do not record input text here')
    if (calls === 3) return 'SILENT'
    return '青色的纸飞机能飞多远呢？'
  })
  let s = new Schedule(root, initiative, () => now)
  await live(s, peer, now)
  assert.equal(s.state.retryAt - now, 5 * 60000)
  assert.equal(s.state.attempts, undefined)
  s = new Schedule(root, initiative, () => now)
  now += 4 * 60000
  await live(s, peer, now)
  assert.equal(calls, 1)
  now += 60000
  await live(s, peer, now)
  assert.equal(s.state.retryAt - now, 15 * 60000)
  assert(!readFileSync(file, 'utf8').includes('do not record'))
  now += 15 * 60000
  await live(s, peer, now)
  assert.equal(s.state.retryAt - now, 45 * 60000)
  assert.equal(s.summary(peer).calls, 3)
  assert.equal(sent.length, 0)
  assert.equal(s.summary(peer, now).count, 0)
  now += 45 * 60000
  await live(s, peer, now)
  assert.equal(calls, 4)
  assert.equal(sent.length, 1)
  assert.equal(s.state.count, 1)
  assert.equal(s.state.failures, 0)
  assert(!JSON.stringify(s.summary(peer, now)).includes('纸飞机'))
})
for (const outcome of ['played', 'displayed']) {
  test(`a generated draft only counts once after the ${outcome} receipt`, async (t) => {
    const { root, peer } = fixture(t)
    let now = Date.now(),
      receipt
    peer.turn = ({ acknowledge }) => {
      peer.ackTimer = true
      receipt = acknowledge
    }
    const s = new Schedule(
      root,
      { compose: async () => ({ text: '这片叶子像小船。', raw: '这片叶子像小船。' }) },
      () => now,
    )
    await live(s, peer, now)
    assert.equal(s.state.count, undefined)
    assert.equal(s.state.context, undefined)
    receipt('interrupted')
    assert.equal(s.state.count, undefined)
    assert.match(s.status, /打断/)
    peer.ackTimer = false
    now += 16 * 60000
    await live(s, peer, now)
    receipt(outcome)
    receipt(outcome)
    assert.equal(s.state.count, 1)
    assert.equal(s.state.context.text, '这片叶子像小船。')
  })
}
test('explicit public greetings have no owner data, persona, weather or previous greeting context', async (t) => {
  const { root, soul, peer, sent } = fixture(t)
  const now = Date.now()
  soul.remember('a', 'one', '我今天练习钢琴有点累了', now - 90000)
  setWeatherCity(root, '北京')
  peer.dialogue.record.uid = guestUid(root, 'unknown')
  const requests = []
  const s = new Schedule(
    root,
    new Initiative(
      root,
      async (task, data) => {
        requests.push(data)
        return '纸飞机的影子也在旅行呢。'
      },
      { current: () => assert.fail('unexpected weather call') },
    ),
    () => now,
  )
  s.save({ recent: [{ text: '钢琴的尾音很特别。', topic: 'music' }] })
  await live(s, peer, now)
  assert.equal(requests.length, 0)
  s.presence(peer, { ...opt, allowOthers: true }, now)
  await s.tick([peer], now)
  assert.equal(sent.length, 1)
  assert.equal(requests.length, 1)
  assert.doesNotMatch(JSON.stringify(requests), /原始分身|疲惫|钢琴|北京/)
  assert.equal(s.state.context, undefined)
  assert.equal(s.state.recent.length, 1)
})
test('plans are followed up after their time window only once, never after cancellation', async (t) => {
  const { soul, peer } = fixture(t)
  const morning = new Date(2026, 11, 28, 9).getTime()
  const event = '我今天下午要去练钢琴'
  assert(soul.remember('a', 'plan', event, morning, false, '好呀'))
  const before = startTopic(peer, { last: morning + 3600000 }, [], null, () => 0)
  assert.equal(before.followUp, undefined)
  const now = morning + 10 * 3600000
  const due = startTopic(peer, { last: now }, [], null, () => 0)
  assert.ok(due.followUp)
  assert.equal(due.data.线索.words, event)
  assert.equal(
    startTopic(peer, { last: now }, [{ followUp: due.followUp, text: '怎么样啦？' }], null, () => 0)
      .followUp,
    undefined,
  )
  assert(soul.remember('a', 'cancel', '我今天取消了钢琴练习', morning + 3600000, false, '好呀'))
  assert.equal(startTopic(peer, { last: now }, [], null, () => 0).followUp, undefined)
})
test('silence request, delayed response, away and return adjust timing without leaking message text', async (t) => {
  const { root, peer, sent } = fixture(t)
  let now = new Date(2026, 11, 28, 11).getTime()
  const s = new Schedule(
    root,
    { compose: async () => ({ text: '听听窗外的风。', raw: '听听窗外的风。' }) },
    () => now,
  )
  s.touch(peer, '我在忙，别打扰', now)
  await live(s, peer, now)
  assert.equal(sent.length, 0)
  assert(!JSON.stringify(s.state).includes('我在忙'))
  s.touch(peer, '我忙完了', now)
  await live(s, peer, now)
  assert.equal(sent.length, 1)
  now += 35 * 60000
  s.touch(peer, '好呀', now)
  await live(s, peer, now)
  assert.match(s.status, /放慢/)
  now += 10 * 60000
  for (let i = 400; i >= 0; i -= 5) s.presence(peer, { ...opt, activity: 'away' }, now - i * 1000)
  await s.tick([peer], now)
  assert.equal(sent.length, 1)
  for (let i = 0; i <= 15; i += 5) {
    s.presence(peer, opt, now + i * 1000)
    await s.tick([peer], now + i * 1000)
  }
  assert.equal(sent.length, 2)
})

const observe = (s, peer, now, settings = {}, seconds = 30) => {
  for (let i = seconds; i >= 0; i -= 5)
    s.presence(peer, { ...opt, activity: 'unknown', ...settings }, now - i * 1000)
  return s.tick([peer], now)
}

test('local pauses expire at midnight or after two hours, independently of owner preferences', async (t) => {
  const { root, peer } = fixture(t)
  let now = +new Date(2026, 11, 30, 18),
    requests = 0
  const create = () =>
    new Schedule(
      root,
      new Initiative(root, async () => {
        requests++
        return 'SILENT'
      }),
      () => now,
    )
  let s = create()
  assert.equal(s.touch(peer, '朋友说“今天不要打扰我”是什么意思？'), undefined)
  assert.match(s.touch(peer, '请今天不要打扰我。'), /明天00:00/)
  const midnight = +new Date(2026, 11, 31)
  assert.equal(s.state.pauseUntil, midnight)
  assert.match(s.touch(peer, '以后工作时少打扰'), /开启/)
  assert.match(s.touch(peer, '下午三点提醒我喝水'), /没有创建提醒/)
  assert.match(s.touch(peer, '提醒我明天15:00去开会'), /没有创建提醒/)
  s = create()
  now = midnight - 1000
  await observe(s, peer, now)
  assert.match(s.status, /00:00/)
  now = midnight
  await live(s, peer, now)
  assert.equal(s.summary(peer).pause, undefined)
  assert.match(s.status, /工作时少打扰/)
  s.touch(peer, '我在忙')
  assert.equal(s.state.pauseUntil, now + 7200000)
  peer.dialogue.record.uid = guestUid(root, 'unknown')
  assert.equal(s.touch(peer, '恢复问候'), undefined)
  assert.equal(s.touch(peer, '取消工作时少打扰'), undefined)
  assert.ok(s.summary(peer).pause)
  peer.dialogue.record.uid = 'session-a'
  s.touch(peer, '恢复问候')
  assert.equal(s.summary(peer).focus, true)
  assert.equal(s.summary(peer).pause, undefined)
  assert.equal(requests, 0)
  s.touch(peer, '取消工作时少打扰')
  await live(s, peer, now)
  assert.equal(requests, 1)
})

test('fullscreen, sustained input, away, locked, night and busy peers block before generation', async (t) => {
  const { root, peer } = fixture(t)
  let now = +new Date(2026, 11, 30, 23),
    calls = 0
  const s = new Schedule(
    root,
    new Initiative(root, async () => {
      calls++
      return 'SILENT'
    }),
    () => now,
  )
  for (const [settings, reason] of [
    [{ activity: 'fullscreen' }, /全屏/],
    [{ activity: 'active' }, /持续操作/],
    [{ activity: 'away' }, /回来/],
    [{ activity: 'locked' }, /锁定/],
    [{ quietStart: 22, quietEnd: 8 }, /免打扰/],
  ]) {
    now += 60000
    await observe(s, peer, now, settings, 50)
    assert.match(s.status, reason)
  }
  peer.busy = true
  await observe(s, peer, now)
  assert.match(s.status, /对话/)
  assert.equal(calls, 0)
  assert.equal(s.summary(peer).calls, 0)
  peer.busy = false
  await Promise.all([s.tick([peer]), s.tick([peer])])
  assert.equal(calls, 1)
})

test('rejected drafts cannot spend beyond budget, with restart and midnight reset', async (t) => {
  const { root, peer } = fixture(t)
  let now = +new Date(2026, 11, 31, 23, 59),
    calls = 0,
    receipt
  const initiative = new Initiative(root, async () =>
    ++calls === 1 ? '好的，我看到你了。' : '这片叶子像小船。',
  )
  const options = { dailyCallLimit: 1 }
  let s = new Schedule(root, initiative, () => now)
  await observe(s, peer, now, options)
  assert.match(s.status, /调用预算/)
  s = new Schedule(root, initiative, () => now)
  await observe(s, peer, now, options)
  assert.equal(calls, 1)
  assert.equal(s.summary(peer).calls, 1)
  assert.equal(s.summary(peer).count, 0)
  now += 86400000
  assert.equal(s.summary(peer).calls, 0)
  peer.turn = ({ acknowledge }) => {
    peer.ackTimer = true
    receipt = acknowledge
  }
  await observe(s, peer, now, options)
  assert.equal(calls, 2)
  assert.equal(s.summary(peer).count, 0)
  now += 61000
  receipt('displayed')
  receipt('played')
  assert.equal(s.summary(peer).calls, 0)
  assert.equal(s.summary(peer).count, 1)
})

test('repeated early stops shorten greetings temporarily, explicit settings win', async (t) => {
  const { root, peer } = fixture(t)
  let now = +new Date(2026, 11, 29, 10)
  const prompts = []
  const s = new Schedule(
    root,
    new Initiative(root, async (_, data) => {
      prompts.push(data.对话节奏)
      return '叶尖挂了一颗水珠。'
    }),
    () => now,
  )
  peer.turn = ({ acknowledge }) => acknowledge('stopped')
  await observe(s, peer, now)
  assert.equal(s.summary(peer).brief, false)
  now += 16 * 60000
  await observe(s, peer, now)
  assert.equal(s.summary(peer).brief, true)
  now += 16 * 60000
  await observe(s, peer, now)
  assert.match(s.status, /放慢/)
  now += 6 * 60000
  await observe(s, peer, now, {}, 360)
  assert.match(prompts.at(-1), /30字/)
  now += 16 * 60000
  await observe(s, peer, now, { adaptive: false })
  assert.doesNotMatch(prompts.at(-1), /30字/)
  assert.equal(prompts.length, 4)
  assert.equal(s.summary(peer).count, 0)
})

test('missed responses count once per delivery and two timely responses restore normal cadence', async (t) => {
  const { root, peer } = fixture(t)
  let now = +new Date(2026, 11, 29, 10)
  const day = 86400000
  const s = new Schedule(
    root,
    {
      compose: async () => ({ text: '树枝冒出嫩芽了。', raw: '树枝冒出嫩芽了。' }),
    },
    () => now,
  )
  const daily = { daily: true, dailyTime: '10:00' }
  for (let n = 1; n <= 2; n++) {
    await observe(s, peer, now, daily)
    now += 11 * 60000
    await observe(s, peer, now, daily)
    await s.tick([peer])
    assert.equal(s.state.streak, n)
    assert.match(s.status, /等你回应|间隔/)
    now += day - 11 * 60000
  }
  assert.equal(s.summary(peer).brief, true)
  await observe(s, peer, now, daily)
  s.touch(peer, '你好')
  assert.equal(s.summary(peer).brief, true)
  now += 31 * 60000
  await observe(s, peer, now, {}, 360)
  s.touch(peer, '嗯')
  assert.equal(s.state.streak, 2)
  assert.equal(s.state.feedback, 'reply')
  assert.equal(s.state.briefUntil, 0)
})

test('focus suppresses idle and scheduled requests without replaying a missed greeting', async t => {
  const { root, peer, sent } = fixture(t)
  let calls = 0
  let now = new Date(2026, 11, 28, 9, 5).getTime()
  const schedule = new Schedule(root, { compose: async () => { calls++ } }, () => now)
  for (const companionQuiet of [true, true, false]) {
    const prefs = { ...opt, onIdle: companionQuiet, daily: true, dailyTime: '09:00', companionQuiet }
    schedule.presence(peer, prefs, now - 7000)
    schedule.presence(peer, prefs, now)
    await schedule.tick([peer], now)
    now += 60000
  }
  assert.equal(calls, 0)
  assert.equal(sent.length, 0)
})
