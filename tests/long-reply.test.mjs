import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { VoiceStream, PlaybackWindow } from '../plugin/voice.mjs'
import { ask } from '../plugin/turn.mjs'

function client(extra = {}) {
  const captions = [],
    packets = [],
    calls = [],
    errors = [],
    controller = new AbortController()
  const pipe = new VoiceStream({
    model: { emotionMap: { joy: 3 } },
    speaker: { name: 'Test' },
    signal: controller.signal,
    turn: 'long',
    media: {
      async request({ text }) {
        calls.push(text)
        return { audio: 'WAV', volumes: [1], slice_length: 20 }
      },
    },
    stats: { errors: 0, synth: 0 },
    onCaption: (p) => captions.push(p),
    send: (type, p) => (type === 'audio' ? packets.push(p) : errors.push(type)),
    ...extra,
  })
  return { pipe, captions, packets, calls, errors, controller }
}
const joined = (rows) => rows.map((p) => p.display_text.text).join('')
test('a 31-step task sends complete text without waiting for speech and speaks the final answer', async () => {
  const { pipe, captions, packets, calls } = client()
  let text = ''
  for (let i = 1; i <= 31; i++) {
    const line =
      '第' +
      i +
      '步检查图表和标题，完成内容整理后继续检查下一张页面的格式与信息层级，等待工具执行下一步'
    text += line
    pipe.feed(line)
    pipe.flushStep()
    assert.equal(joined(captions), text)
  }
  assert(text.length > 1200)
  assert.equal(packets.length, 0)
  const final = '已经处理完毕，最后一页也核对好了。'
  await pipe.finish(text + '[joy]' + final)
  assert.equal(joined(captions), text + final)
  assert.equal(joined(packets), text + final)
  assert.equal(calls.join(''), text + final)
  assert(packets.every((p, i) => p.part === i && p.audio))
  assert(packets.some((p) => p.actions.expressions.includes(3)))
})
test('a long token never cuts a surrogate or loses its tail at the per-call limit', async () => {
  const { pipe, calls, captions, packets } = client()
  const word = 'A'.repeat(279) + '😀' + 'B'.repeat(380)
  const line = '`' + word + '`。'
  await pipe.finish(line)
  assert.equal(calls.join(''), word + '。')
  assert(calls.every((s) => s.length <= 280 && s.isWellFormed()))
  assert.equal(joined(captions), line)
  assert(packets.length > 1)
  for (const [i, packet] of packets.entries()) {
    assert.equal(packet.caption_part, 0)
    assert.equal(packet.voice_from, i === 0 ? 0 : packets[i - 1].voice_to)
    assert(packet.voice_to > packet.voice_from)
  }
  assert.equal(packets.at(-1).voice_to, 1)
})
test('audio lookahead stays bounded, ignores bad acknowledgements and stops during a wait', async () => {
  const playback = new PlaybackWindow()
  const { pipe, packets, captions, controller } = client({ playback })
  const text = '你好。'.repeat(20)
  pipe.feed(text)
  await tick()
  assert.equal(joined(captions), text)
  assert.equal(packets.length, 6)
  playback.acknowledge(21)
  playback.acknowledge(-1)
  await tick()
  assert.equal(packets.length, 6)
  playback.acknowledge(packets[1].delivery)
  await tick()
  assert.equal(packets.length, 8)
  controller.abort()
  await assert.rejects(pipe.finish(text), { name: 'AbortError' })
  assert.equal(packets.length, 8)
})
test('a divergent retry can reset a full playback window and finish without stale packets', async () => {
  const playback = new PlaybackWindow()
  const { pipe, packets, errors } = client({ playback })
  pipe.feed('旧句。'.repeat(40))
  await tick()
  await pipe.finish('更正。')
  assert.deepEqual(errors, ['stream-reset'])
  assert.equal(packets.at(-1).display_text.text, '更正。')
  assert.equal(packets.at(-1).part, 0)
  assert.equal(packets.at(-1).delivery, 7)
})
test('speech failure holds the subtitle and allows later speech', async () => {
  let first = true
  const { pipe, packets, errors } = client({
    media: {
      async request() {
        if (first) {
          first = false
          throw Error('unavailable')
        }
        return { audio: 'wav', volumes: [1], slice_length: 20 }
      },
    },
  })
  const duration = await pipe.finish('暂时没有声音。后面恢复。')
  assert.deepEqual(errors, ['error'])
  assert(packets[0].caption_ms >= 1200)
  assert.equal(duration, packets[0].caption_ms + 20)
  assert.equal(packets[1].audio, 'wav')
})
test('committed replies fill missing deltas during multi-step calls without duplicates or reasoning', async () => {
  const listeners = {},
    sent = [],
    session = { seq: 0 }
  const ctx = {
    on(k, f) {
      listeners[k] = f
      return () => delete listeners[k]
    },
    sessions: { async flush() {} },
  }
  const agent = {
    session,
    ctx,
    async whenIdle() {},
    followup() {
      let seq = 0
      const event = (type, data) => listeners['session/event'](session, { seq: ++seq, type, data })
      const commit = (text) =>
        event('assistant/message', {
          message: {
            content: [
              { type: 'reasoning', text: 'private' },
              { type: 'text', text },
            ],
          },
        })
      const stream = (frame) => listeners['agent/assistant-stream']({ agent, frame })
      stream({ type: 'chunk', chunk: { type: 'text-delta', text: '开' } })
      commit('开始。')
      assert.equal(sent.join(''), '开始。')
      stream({ type: 'end', outcome: { eventType: 'assistant/error' } })
      event('tool/call', { name: 'read' })
      commit('中间。')
      assert.equal(sent.join(''), '开始。中间。')
      stream({ type: 'chunk', chunk: { type: 'text-delta', text: '结果。' } })
      commit('结果。')
      event('turn/end', { reason: { kind: 'completed' } })
    },
  }
  const answer = await ask(ctx, agent, '测试', new AbortController().signal, (x) => sent.push(x))
  assert.equal(answer, '开始。中间。结果。')
  assert.equal(sent.join(''), answer)
})

test('stop reading releases a full playback window without cancelling further captions', async () => {
  const { pipe, packets, captions, controller } = client({ playback: new PlaybackWindow() })
  const text = '你好。'.repeat(20)
  pipe.feed(text)
  await tick()
  assert.equal(packets.length, 6)
  pipe.stopReading()
  pipe.feed('结果。')
  await pipe.finish(text + '结果。')
  assert.equal(controller.signal.aborted, false)
  assert.equal(joined(captions), text + '结果。')
  assert.equal(packets.length, 6)
})

test('interrupting an active request asks the agent to cancel as the user', async () => {
  const ctl = new AbortController()
  const ctx = { on: () => () => {}, sessions: { async flush() {} } }
  let cancelled
  const agent = {
    session: { seq: 0 },
    ctx,
    async whenIdle() {},
    followup() { ctl.abort() },
    cancel(reason) { cancelled = reason },
  }
  await assert.rejects(ask(ctx, agent, '测试', ctl.signal), { name: 'AbortError' })
  assert.deepEqual(cancelled, { kind: 'user' })
})
