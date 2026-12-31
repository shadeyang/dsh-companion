import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { setImmediate as next } from 'node:timers/promises'
import { presentation, Segments, VoiceStream } from '../plugin/voice.mjs'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { ask, progressTracker } from '../plugin/turn.mjs'
import { desktop } from '../plugin/desktop-client.mjs'
const model = { emotionMap: { neutral: 0, joy: 2, sadness: 4, surprise: 1, shy: 6, anger: 3 } }
function parse(text, w) {
  const parts = []
  const split = new Segments(model, (chunk) => parts.push(chunk))
  for (let i = 0; i < text.length; i += w) split.push(text.slice(i, i + w))
  split.push('', true)
  return parts
}
test('tag splits, full-width delimiters, aliases, suffixes and model overrides', () => {
  const raw =
    '[Joy] 风来了。文中【surprise】在这里！[sadness]雨天[shy]也美。[neutral]可以吗？[anger]'
  for (let i = 1; i <= raw.length; i++) {
    const parts = parse(raw, i)
    assert.equal(parts.map((x) => x.text).join(''), '风来了。文中在这里！雨天也美。可以吗？')
    assert.deepEqual(
      parts.flatMap((x) => x.expressions),
      [2, 1, 4, 6, 0, 3],
    )
  }
  assert.deepEqual(presentation('前[happy]中[难过]后[think]', model), {
    text: '前中后',
    expressions: [2, 4, 0],
  })
  assert.deepEqual(parse('你好[joy]朋友[sad]别哭。', 1), [
    { text: '你好', expressions: [] },
    { text: '朋友', expressions: [2] },
    { text: '别哭。', expressions: [4] },
  ])
})
test('unrelated brackets, URLs, inline code and code blocks survive unmodified', () => {
  const raw = '[joy](https://example.org) 其他[1] [abc] `[joy]`\n```js\n[anger]\n```'
  for (const w of [1, 3, 5, 16, 200]) {
    const parts = parse(raw, w)
    assert.deepEqual(
      parts.flatMap((x) => x.expressions),
      [],
    )
    assert.equal(parts.map((x) => x.text).join(''), raw)
  }
})
test('stream listener only dispatches visible text from this agent and is detached', async () => {
  const listeners = {},
    out = [],
    session = { seq: 0 }
  const ctx = {
    on(k, f) {
      listeners[k] = f
      return () => delete listeners[k]
    },
    sessions: { async flush() {} },
  }
  const agent = {
    ctx,
    session,
    async whenIdle() {},
    followup() {
      const send = (type, text, who = agent) =>
        listeners['agent/assistant-stream']({
          agent: who,
          frame: { type: 'chunk', chunk: { type, text } },
        })
      send('reasoning-delta', 'private')
      send('tool-call-delta', 'command')
      send('text-delta', 'other', {})
      send('text-delta', '可见')
      listeners['session/event'](session, {
        seq: 1,
        type: 'assistant/message',
        data: { message: { content: [{ type: 'text', text: '可见' }] } },
      })
      listeners['session/event'](session, {
        seq: 2,
        type: 'turn/end',
        data: { reason: { kind: 'completed' } },
      })
    },
  }
  assert.equal(
    await ask(ctx, agent, '题目', new AbortController().signal, (x) => out.push(x)),
    '可见',
  )
  assert.deepEqual(out, ['可见'])
  assert.deepEqual(listeners, {})
})
test('speech starts before reply finishes, keeps order and abort drains no stale speech', async () => {
  const calls = [],
    packets = [],
    ctl = new AbortController()
  const voice = new VoiceStream({
    model,
    turn: 't',
    signal: ctl.signal,
    stats: { synth: 0, errors: 0 },
    speaker: { name: 'S' },
    media: {
      async request({ text }) {
        calls.push(text)
        await next()
        return { volumes: [1], slice_length: 20, audio: 'test' }
      },
    },
    send: (k, p) => packets.push(p),
  })
  voice.feed('[jo')
  voice.feed('y]第一句。后面')
  await next()
  assert.deepEqual(calls, ['第一句。'])
  voice.feed('[surprise]开心。')
  await voice.finish('[joy]第一句。后面[surprise]开心。')
  assert.deepEqual(calls, ['第一句。', '后面', '开心。'])
  assert.deepEqual(
    packets.map((p) => p.part),
    [0, 1, 2],
  )
  assert.deepEqual(
    packets.map((p) => p.actions.expressions),
    [[2], [], [1]],
  )
  const retry = new VoiceStream({ ...voice, signal: ctl.signal })
  retry.feed('不能播放。第二句。')
  await next()
  ctl.abort()
  await assert.rejects(retry.finish('不能播放。第二句。'), { name: 'AbortError' })
  assert.equal(packets.length, 3)
})
test('fragments traverse the desktop socket before final reply, truncated responses cannot replay', async (t) => {
  const dir = mkdtempSync('/tmp/stream-'),
    socket = join(dir, 'host.sock')
  writeFileSync(
    join(dir, 'desktop-host.json'),
    JSON.stringify({ status: 'ready', socket, access: 'a'.repeat(64), cwd: join(dir, 'work') }),
  )
  let calls = 0
  const seen = Promise.withResolvers()
  const server = createServer(async (req, res) => {
    req.resume()
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
    res.write('{"del')
    await next()
    res.write('ta":"早"}\n')
    if (++calls === 1) {
      await seen.promise
      res.end('{"reply":"早"}\n')
    } else res.end()
  })
  server.listen(socket)
  await once(server, 'listening')
  t.after(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const call = () =>
    desktop(dir, { op: 'ask', stream: true }, AbortSignal.timeout(2000), (x) => seen.resolve(x))
  const pending = call()
  assert.equal(await seen.promise, '早')
  assert.deepEqual(await pending, { reply: '早' })
  await assert.rejects(call(), /INCOMPLETE_STREAM/)
  assert.equal(calls, 2)
})

const ts = createRequire(import.meta.url)('../desktop/node_modules/typescript')
const tasks = {}
Function('exports', ts.transpileModule(readFileSync('desktop/src/renderer/src/utils/task-history.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText)(tasks)

test('task panel retains only public activity, ignores heartbeats and preserves tool errors after a reply', () => {
  const history = new tasks.TaskHistory()
  history.progress('a', { stage: 'start', history_uid: 'session' }, 10)
  assert.equal(tasks.taskLabel(history.active()), '执行中')
  let now = 11
  const event = progressTracker((stage, info) => history.progress('a', { stage, ...info }, now++))
  event('model')
  assert.equal(history.active().last, 10)
  event('tool/call', { name: 'read', arguments: 'secret' })
  event('tool/call', { name: 'private-tool' })
  event('approval/asked', { id: 'private-id' })
  assert.equal(tasks.taskLabel(history.active()), '等待授权')
  event('approval/decided', { id: 'private-id' })
  event('tool/result', { message: { isError: true, content: 'secret' } })
  event('tool/result', { message: { isError: false } })
  assert.deepEqual(history.active().operations, ['读取文件', '调用工具'])
  assert.equal(history.active().errors, 1)
  history.progress('a', { stage: 'done' }, 100)
  history.reset('a', 'failed')
  assert.equal(history.snapshot()[0].outcome, 'tool-error')
  assert.equal(history.snapshot()[0].ended, 100)
  assert.doesNotMatch(JSON.stringify(history.snapshot()), /private|secret/)
})

test('pet task activity survives the final model step but does not carry into plain chat', () => {
  const history = new tasks.TaskHistory()
  for (const stage of ['tool', 'approval', 'model']) {
    history.progress(stage, { stage: 'start' })
    assert.equal(history.active().hasOperations, false)
    history.progress(stage, { stage })
    history.progress(stage, { stage: 'model' })
    history.progress(stage, { stage: 'done' })
    assert.equal(history.snapshot()[0].hasOperations, stage !== 'model')
  }
})

test('task cancellation, disconnect, retries and late frames cannot fabricate a successful result', () => {
  const history = new tasks.TaskHistory()
  const start = (id) => history.progress(id, { stage: 'start', history_uid: 'one' })
  start('a')
  history.reset('a')
  history.requestCancel('a')
  history.progress('a', { stage: 'tool', count: 1 })
  assert.equal(tasks.taskLabel(history.active()), '已请求取消')
  history.reset('a', 'interrupted')
  start('b')
  history.requestCancel('a')
  history.progress('a', { stage: 'done' })
  history.reset('a', 'failed')
  assert.equal(tasks.taskLabel(history.active()), '执行中')
  history.finish('b', 'disconnected')
  history.progress('b', { stage: 'done' })
  start('c')
  history.progress('c', { stage: 'tool', pending: 1, count: 1 })
  history.progress('c', { stage: 'done' })
  start('d')
  history.reset('d', 'failed')
  start('e')
  start('f')
  history.progress('f', { stage: 'done' })
  history.finish('f', 'unknown')
  assert.deepEqual(history.snapshot().map((x) => x.outcome),
    ['completed', 'unknown', 'failed', 'unknown', 'disconnected', 'interrupted'])
  for (let i = 0; i < 20; i++) start('new-' + i)
  assert.equal(history.snapshot().length, 8)
  history.scope('two')
  assert.deepEqual(history.snapshot(), [])
})

test('reconciliation merges only exact IDs, ignores stale snapshots and clears seen alerts separately', () => {
  const history = new tasks.TaskHistory()
  const sent = []
  const attention = []
  const state = { choice: 'owner' }
  let change
  const picker = { typedSpeaker: () => state.choice, onSpeakerChange: fn => { change = fn } }
  const socket = { readyState: 1, send: raw => sent.push(JSON.parse(raw)) }
  const window = { electron: { ipcRenderer: { send: (_, value) => attention.push(value) } } }
  const host = {}
  Function('require', 'exports', 'window', ts.transpileModule(
    readFileSync('desktop/src/renderer/src/services/task-review.ts', 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText)(name => name.endsWith('speaker-picker') ? picker : { ...tasks, taskHistory: history }, host, window)
  const review = host.taskReview
  history.scope('a')
  review.connect(socket)
  review.scope('a')
  const stale = { ...sent.at(-1), speaker: 'owner', tasks: [] }
  review.receipt('id', true, 'owner')
  review.disconnect(socket)
  assert.equal(history.snapshot()[0].outcome, 'accepted')
  review.connect(socket)
  review.scope('a')
  const item = { requestId: 'id', streamId: 's', started: 10, outcome: 'disconnected' }
  const saved = { ...sent.at(-1), speaker: 'owner', tasks: [item] }
  review.receive(saved)
  review.receive(stale)
  assert.equal(history.snapshot().length, 1)
  assert.equal(history.snapshot()[0].id, 's')
  assert.equal(attention.at(-1).unread, true)
  const count = attention.length
  review.receive(saved)
  assert.equal(attention.length, count)
  review.refresh(true)
  assert.deepEqual(sent.at(-1).reviewed, [{ streamId: 's', outcome: 'disconnected' }])
  assert.equal(attention.at(-1).unread, false)
  assert.equal(history.snapshot()[0].outcome, 'disconnected')
  history.progress('s2', { stage: 'start', request_id: 'id2', history_uid: 'a' }, 20)
  history.restore([item])
  assert.equal(history.active().id, 's2')
  history.restore([])
  assert.deepEqual(history.snapshot().map(task => task.id), ['s2'])
  history.clear()
  review.receipt('no-receipt', false, 'owner')
  review.disconnect(socket)
  review.connect(socket)
  const beforeScope = sent.length
  change(state, state)
  assert.equal(sent.length, beforeScope)
  history.scope('fresh')
  review.scope('fresh')
  assert.deepEqual(history.snapshot(), [])
  review.receive({ ...sent.at(-1), speaker: 'owner', tasks: [] })
  assert.deepEqual(history.snapshot().map(task => [task.id, task.outcome]), [['no-receipt', 'unknown']])
  review.disconnect(socket)
  review.connect(socket)
  state.choice = 'unknown'
  change(state, { choice: 'owner' })
  review.receive(saved)
  review.receipt('late', false, 'owner')
  assert.deepEqual(history.snapshot(), [])
  assert.equal(attention.at(-1).speaker, undefined)
  state.choice = 'owner'
  change(state, { choice: 'unknown' })
  review.scope('other')
  review.receive({ ...sent.at(-1), speaker: 'owner', tasks: [] })
  assert.deepEqual(history.snapshot(), [])
  assert.ok(sent.every(m => m.type === 'task-status'))
})
