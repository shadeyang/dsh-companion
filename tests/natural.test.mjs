import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  available,
  selectedVoice,
  saveVoice,
  naturalPath,
  ready,
} from '../plugin/natural-settings.mjs'
import { ensureNatural, httpsProxy } from '../portable/natural.mjs'
import { VoiceStream, PlaybackWindow, speechBuffer } from '../plugin/voice.mjs'
import { transcription, uncertainVoice } from '../plugin/speech-input.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'companion-speech-'))
  mkdirSync(join(root, 'voice'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
test('engine choice persists, model resources have fixed sizes and SHA-256 digests', (t) => {
  const root = fixture(t)
  assert.equal(selectedVoice(root), available ? 'serena' : 'melo')
  for (const v of ['vivian', 'melo', 'serena']) {
    saveVoice(root, v)
    assert.equal(selectedVoice(root), available ? v : 'melo')
  }
  assert.throws(() => saveVoice(root, 'bad'))
  const spec = JSON.parse(readFileSync('portable/natural.json'))
  for (const item of [...spec.runtime, ...spec.model]) {
    assert.match(item.sha256, /^[a-f0-9]{64}$/)
    assert.ok(item.size > 0)
    assert.equal(new URL(item.url).protocol, 'https:')
    assert(!item.name.startsWith('/') && !item.name.includes('..'))
  }
  assert.deepEqual(httpsProxy('HTTPSEnable : 1\nHTTPSProxy : localhost\nHTTPSPort : 4444'), [
    '--proxy',
    'http://localhost:4444',
  ])
  assert.deepEqual(httpsProxy('HTTPSEnable : 0\nHTTPSProxy : localhost\nHTTPSPort : 4444'), [])
})
test('invalid resources are rejected before archive extraction or activation', async (t) => {
  const root = fixture(t)
  const spec = { runtime: [{ name: 'python.tar.gz', sha256: '0'.repeat(64), size: 3 }], model: [] }
  writeFileSync(join(root, 'natural.json'), JSON.stringify(spec))
  await assert.rejects(
    ensureNatural({
      root,
      payload: root,
      signal: new AbortController().signal,
      fetchFile: async (_, file) => writeFileSync(file, 'bad'),
    }),
    /INTEGRITY/,
  )
  assert.equal(ready(naturalPath(root, root)), false)
})
test('speech recognition fixes product terms only within app phrases', () => {
  assert.equal(transcription('请把捉宠的语音设置调整一下。'), '请把桌宠的语音设置调整一下。')
  assert.equal(transcription('D S H 权限'), 'DSH 权限')
  for (const text of ['我在捉虫', '搜索捉宠的设置', '输入“捉宠语音”', '/tmp/捉宠设置'])
    assert.equal(transcription(text), text)
  assert.match(uncertainVoice({ id: 'unknown', reason: 'service' }), /声纹服务/)
})
function pipe(stream) {
  const events = [],
    captions = [],
    fallback = []
  const signal = new AbortController()
  const voice = new VoiceStream({
    natural: { stream },
    signal: signal.signal,
    playback: new PlaybackWindow(),
    model: { emotionMap: { joy: 1, sadness: 2 } },
    speaker: { name: 'Mao' },
    stats: { synth: 0, naturalUtterances: 0, errors: 0 },
    turn: 'test',
    onCaption: ({ display_text }) => captions.push(display_text.text),
    send: (type, data) => events.push({ type, ...data }),
    media: {
      request: async ({ text }) => {
        fallback.push(text)
        return { audio: 'native', volumes: [0.8], slice_length: 20 }
      },
    },
  })
  return { voice, events, captions, fallback, signal }
}
const chunk = { audio: 'wav', seconds: 0.64 }
test('streaming sends one caption, delivery and expression per phrase, keeping later emotion changes', async () => {
  const { voice, events, captions } = pipe(async (t, s, emit) => {
    emit(chunk)
    emit(chunk)
  })
  await voice.finish('[joy]太好了！[sadness]你也辛苦了。')
  assert.deepEqual(captions, ['太好了！', '你也辛苦了。'])
  const starts = events.filter((x) => x.type === 'audio')
  assert.deepEqual(
    starts.map((x) => x.delivery),
    [1, 2],
  )
  assert(starts[0].speech_rate > 1 && starts[1].speech_rate < 1)
  assert.deepEqual(
    events.filter((e) => e.done).map((x) => x.part),
    [0, 1],
  )
  assert.equal(events.filter((e) => e.audio).length, 4)
})
test('fallback only replays a phrase before the first generated sample', async () => {
  for (const emitted of [false, true]) {
    const { voice, events, fallback } = pipe(async (t, s, emit) => {
      if (emitted) emit(chunk)
      throw Error('timeout')
    })
    await voice.finish('听得到吗？')
    assert.equal(fallback.length, Number(!emitted))
    assert.equal(events.filter((e) => e.type === 'audio').length, 1)
    assert.equal(events.filter((e) => e.done && e.failed).length, Number(emitted))
  }
})
test('interrupt closes the current feed without synthesizing the remainder', async () => {
  const { voice, events, signal, fallback } = pipe(async (t, s, emit) => {
    emit(chunk)
    signal.abort()
    emit(chunk)
  })
  await assert.rejects(voice.finish('好呀！[sadness]等等我。'), { name: 'AbortError' })
  assert.equal(events.length, 1)
  assert.deepEqual(fallback, [])
})

test('duration guard stops only its phrase and keeps the same worker for the next utterance', async (t) => {
  const { NaturalVoice } = await import('../plugin/natural.mjs')
  const root = fixture(t)
  writeFileSync(join(root, 'natural.json'), '{}')
  const stats = { naturalFailures: 0, naturalLimits: 0, naturalChunks: 0 }
  const worker = new NaturalVoice(root, root, stats)
  t.after(() => worker.close())
  const { createInterface } = await import('node:readline')
  const { PassThrough } = await import('node:stream')
  const { EventEmitter } = await import('node:events')
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    lines: new EventEmitter(),
    kill() {},
  })
  worker.child = child
  createInterface({ input: child.stdin }).on('line', (line) => {
    if (JSON.parse(line).text === 'slow')
      child.lines.emit('line', JSON.stringify({ error: 'NATURAL_LIMIT' }))
    else {
      child.lines.emit('line', JSON.stringify({ audio: 'UklG', seconds: 0.64 }))
      child.lines.emit('line', JSON.stringify({ done: true }))
    }
  })
  await assert.rejects(
    worker.run({ op: 'tts', text: 'slow' }, undefined, () => {}),
    /NATURAL_LIMIT/,
  )
  assert.equal(worker.child, child)
  assert.equal(worker.retryAt, 0)
  await worker.run({ op: 'tts', text: 'next' }, undefined, () => {})
  assert.deepEqual(stats, { naturalFailures: 0, naturalLimits: 1, naturalChunks: 1 })
})

test('Serena joins changes of emotion into one continuous utterance without a playback pitch step', async () => {
  const jobs = []
  const { voice, events } = pipe(async (text, signal, emit) => {
    jobs.push(text)
    emit(chunk)
  })
  voice.continuous = true
  await voice.finish('[sadness]刚才有些担心，[joy]现在终于放心了！')
  assert.equal(jobs.length, 1)
  assert.doesNotMatch(jobs[0], /joy|sadness/)
  const first = events.find((e) => e.type === 'audio')
  assert.equal(first.speech_rate, 1)
  assert.deepEqual(first.actions.expressions, [2])
  assert.equal(first.actions.expression_cues[0].expression, 1)
  assert(first.actions.expression_cues[0].at > 0.2 && first.actions.expression_cues[0].at < 0.8)
})

test('Serena keeps a streamed mid-sentence tag with its continuation, including a slow token', async () => {
  const jobs = []
  const { voice, events } = pipe(async (text, signal, emit) => {
    jobs.push(text)
    emit(chunk)
  })
  voice.continuous = true
  voice.feed('[sadness]我听见了，刚开始真的很难，[joy]能')
  await new Promise((resolve) => setTimeout(resolve, 160))
  assert.equal(jobs.length, 0)
  const rest = '坚持到这里，已经很不容易了。'
  voice.feed(rest)
  await voice.finish(voice.raw)
  assert.deepEqual(jobs, ['我听见了，刚开始真的很难，能' + rest])
  assert.equal(events.filter((x) => x.type === 'audio').length, 1)
})

test('measured slow Serena delivery plays without rebuffering, including after model warm-up', () => {
  for (const [arrivals, estimate] of [
    [[7.11, 8.16, 9.16, 10.04, 10.88, 11.72, 12.59, 13.14], 4.4],
    [[1.17, 1.93, 2.78, 3.58, 4.45, 5.32, 6.21, 7.1], 3.95],
    [[1.08, 1.89, 2.73, 3.65, 4.5, 5.26, 5.81], 4.4],
  ]) {
    let now = 0,
      end = 0
    const seen = []
    const buffer = speechBuffer(
      estimate,
      ({ i, seconds }) => {
        if (!end) end = now
        assert(now <= end, 'device would underrun at packet ' + i)
        seen.push(i)
        end += seconds
      },
      () => now * 1000,
    )
    for (const [i, time] of arrivals.entries()) {
      now = time
      buffer.push({ i, seconds: 0.64 })
    }
    assert(seen.length > 0)
    buffer.drain()
    assert.deepEqual(seen, Object.keys(arrivals).map(Number))
  }
})
test('a fast voice streams immediately and a short buffered phrase drains only once', () => {
  for (const latency of [450, 950]) {
    let now = 0
    const packets = []
    const buffer = speechBuffer(
      5,
      (p) => packets.push(p),
      () => now,
    )
    now = latency
    buffer.push(chunk)
    assert.equal(packets.length, Number(latency === 450))
    buffer.drain()
    buffer.drain()
    assert.deepEqual(packets, [chunk])
  }
})
