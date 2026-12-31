import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Soul } from '../plugin/soul.mjs'
import { Peer } from '../plugin/peer.mjs'
import { Schedule } from '../plugin/schedule.mjs'
import {
  checkClip,
  transcription,
  uncertainVoice,
  shortHint,
  unclearHint,
} from '../plugin/speech-input.mjs'

const ts = createRequire(import.meta.url)('../desktop/node_modules/typescript')
const source = readFileSync('desktop/src/renderer/src/utils/speech-segment.ts', 'utf8')
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText
const module = {}
Function('exports', js)(module)
const { SpeechSegment } = module
const pcm = (length) =>
  Array.from({ length }, (_, i) => 0.12 * Math.sin(0.11 * i) + 0.045 * Math.sin(0.31 * i))
const silence = (n) => Array(n).fill(0)
const hiss = (n) => Array.from({ length: n }, (_, i) => (i % 2 ? -0.2 : 0.2))

test('renderer measures confident, continuous speech without pre-roll, tail or speaker echo', () => {
  const play = (sequence) => {
    const segment = new SpeechSegment()
    for (const [count, probability, echo = false] of sequence) {
      for (let i = 0; i < count; i++) {
        const frame = new Float32Array(pcm(512))
        segment.frame(probability, 0.5, frame, echo)
        if (echo) assert.ok(frame.every((v) => v === 0))
      }
    }
    return segment.result()
  }
  assert.equal(
    play([
      [10, 0.02],
      [6, 0.98],
      [35, 0.03],
    ]),
    'short',
  )
  assert.equal(play([[18, 0.9, true]]), 'echo')
  assert.equal(play([[18, 0.59]]), 'unclear')
  assert.equal(
    play(
      Array(8)
        .fill([
          [2, 0.95],
          [4, 0.02],
        ])
        .flat(),
    ),
    'unclear',
  )
  assert.equal(
    play([
      [12, 0.95, true],
      [9, 0.93],
      [35, 0.01],
    ]),
    'speech',
  )
})

test('local PCM and transcript checks keep short meaningful commands and reject noise', () => {
  assert.equal(checkClip([...silence(5120), ...pcm(2000), ...silence(17000)]), shortHint)
  assert.equal(checkClip(silence(16000)), unclearHint)
  assert.equal(checkClip(hiss(10000)), unclearHint)
  assert.equal(
    checkClip(Array.from({ length: 14900 }, (_, i) => 0.1 * Math.sin(0.092 * i))),
    unclearHint,
  )
  assert.equal(checkClip(pcm(8800)), undefined)
  for (const text of [
    '',
    '......',
    '嗯，啊',
    '哈哈哈哈',
    '<|zh|><|Noise|>',
    '[音乐声]',
    '呃呃呃',
    '。？',
  ])
    assert.equal(transcription(text), '')
  for (const text of ['继续', '停', '等一下', 'stop', '好的', '今天吃什么', '听不清', 'music'])
    assert.equal(transcription(text), text)
  assert.equal(uncertainVoice({ id: 'unknown', voiced: 5000 }), '短句未确认，请再多说几个字')
  assert.match(uncertainVoice({ id: 'unknown', voiced: 23000, reason: 'ambiguous' }), /区分/)
  assert.equal(uncertainVoice({ id: 'unknown', voiced: 23000, reason: 'weak' }), undefined)
  assert.equal(uncertainVoice({ id: 'owner', voiced: 5300 }), undefined)
})

async function playing(t) {
  const root = mkdtempSync(join(tmpdir(), 'speech-input-'))
  const sent = []
  const ws = Object.assign(new EventEmitter(), {
    readyState: 1,
    send: (raw) => sent.push(JSON.parse(raw)),
  })
  const peer = new Peer(ws, {
    root,
    ctx: new EventEmitter(),
    streaming: true,
    assets: { characters: [{ name: 'Mao', model: {}, speaker: { name: 'Mao' } }] },
    choice: { selected: {} },
    stats: { asr: 0, turns: 0, errors: 0, synth: 0, pushes: 0 },
    media: { request: async () => ({ audio: 'mock', volumes: [1, 0], slice_length: 20 }) },
    recognition: { request: async () => ({ text: '' }) },
  })
  t.after(async () => {
    peer.stop()
    await peer.dialogue.close()
    rmSync(root, { recursive: true, force: true })
  })
  await peer.turn({ push: true, text: '第一句还在播报。' })
  assert.ok(peer.ackTimer)
  sent.length = 0
  const speak = (samples) => {
    for (let i = 0; i < samples.length; i += 4096)
      peer.receive({ type: 'mic-audio-data', audio: samples.slice(i, i + 4096) })
    return peer.receive({ type: 'mic-audio-end' })
  }
  return { sent, peer, speak }
}

test('rejected audio emits only a bubble and preserves pending playback, speaker and history', async (t) => {
  const { peer, speak, sent } = await playing(t)
  const { ackTimer, turnId, generation, lastVoice, dialogue } = peer
  const uid = dialogue.record.uid
  let requests = 0
  peer.recognition.request = async () => {
    requests++
    return { text: '啊啊啊' }
  }
  await speak(pcm(1300))
  await speak(hiss(15000))
  await speak(pcm(12000))
  assert.equal(requests, 1)
  peer.recognition.request = async () => {
    throw Error('ASR_TIMEOUT')
  }
  await speak(pcm(9000))
  assert.deepEqual(
    sent.map((m) => m.type),
    Array(4).fill('voice-rejected'),
  )
  assert.equal(peer.turnId, turnId)
  assert.equal(peer.generation, generation)
  assert.equal(peer.ackTimer, ackTimer)
  assert.equal(peer.lastVoice, lastVoice)
  assert.equal(peer.dialogue.record.uid, uid)
  assert.equal(peer.dialogue.record.messages.length, 0)
  assert.deepEqual([peer.stats.turns, peer.stats.asr, peer.stats.errors], [0, 0, 0])
  peer.receive({ type: 'frontend-playback-complete', stream_id: turnId })
  assert.equal(sent.at(-1).text, 'conversation-chain-end')
})

test('a delayed transcript cannot cut off playback after the mic closes or a new session begins', async (t) => {
  const { peer, sent, speak } = await playing(t)
  for (const type of ['mic-audio-cancel', 'create-new-history']) {
    const delayed = Promise.withResolvers()
    peer.recognition.request = () => delayed.promise
    const pending = speak(pcm(10000))
    assert.equal(sent.length, 0)
    await peer.receive({ type })
    if (type === 'mic-audio-cancel') assert.ok(peer.ackTimer)
    sent.length = 0
    delayed.resolve({ text: '稍等一下' })
    await pending
    assert.deepEqual(sent, [])
  }
})

test('only a clear local transcription can interrupt and start one new voice turn', async (t) => {
  const { peer, sent, speak } = await playing(t)
  const delayed = Promise.withResolvers()
  const id = peer.turnId
  peer.recognition.request = () => delayed.promise
  let prompts = 0
  peer.dialogue.request = async (text) => {
    assert.equal(text, '继续')
    prompts++
    return '好的。'
  }
  const pending = speak(pcm(11000))
  assert.ok(peer.ackTimer)
  assert.deepEqual(sent, [])
  delayed.resolve({ text: '继续' })
  await pending
  assert.equal(prompts, 1)
  assert.equal(sent.filter((m) => m.type === 'interrupt-signal').length, 1)
  assert.ok(sent.some((m) => m.type === 'stream-reset' && m.stream_id === id))
  assert.equal(sent.filter((m) => m.type === 'user-input-transcription').length, 1)
  assert.notEqual(peer.turnId, id)
  assert.equal(peer.stats.asr, 1)
  assert.equal(peer.dialogue.record.messages.at(-2).inputKind, 'voice')
  const info = peer.dialogue.record.messages.at(-2).speakerInfo
  assert.deepEqual([info.role, info.method], ['visitor', 'unenrolled'])
  assert.equal(peer.stats.turns, 1)
})

test('a rejected segment does not abort ongoing DSH work or stop the speech synthesizer', async (t) => {
  const { peer, sent, speak } = await playing(t)
  peer.receive({ type: 'frontend-playback-complete', stream_id: peer.turnId })
  const start = Promise.withResolvers(),
    finish = Promise.withResolvers()
  peer.dialogue.request = async (_, signal) => {
    start.resolve(signal)
    return finish.promise
  }
  const pending = peer.turn({ text: '长任务' })
  const signal = await start.promise
  const current = peer.turnId
  sent.length = 0
  await speak(pcm(11000))
  assert.ok(!signal.aborted)
  assert.equal(peer.turnId, current)
  assert.equal(peer.busy, true)
  assert.deepEqual(
    sent.map((m) => m.type),
    ['voice-rejected'],
  )
  finish.resolve('已经完成。')
  await pending
  assert.equal(peer.dialogue.record.messages.at(-2).inputKind, 'text')
  const info = peer.dialogue.record.messages.at(-2).speakerInfo
  assert.deepEqual([info.role, info.method], ['owner', 'default'])
  assert.ok(sent.some((m) => m.type === 'audio' && m.stream_id === current))
  assert.equal(peer.stats.turns, 1)
})

test('automatic greeting delivery uses only its own playback acknowledgement', async (t) => {
  const { peer } = await playing(t)
  const outcomes = []
  await peer.turn({
    text: '晚风吹进来啦。',
    push: true,
    proactive: true,
    acknowledge: (x) => outcomes.push(x),
  })
  const id = peer.turnId
  peer.receive({ type: 'frontend-playback-complete', stream_id: 'stale' })
  assert.deepEqual(outcomes, [])
  peer.receive({ type: 'frontend-playback-complete', stream_id: id })
  assert.deepEqual(outcomes, ['played'])
  await peer.turn({
    text: '你好呀。',
    push: true,
    proactive: true,
    acknowledge: (x) => outcomes.push(x),
  })
  peer.stop()
  assert.deepEqual(outcomes, ['played', 'interrupted'])
  await peer.turn({
    text: '下午好。',
    push: true,
    proactive: true,
    acknowledge: (x) => outcomes.push(x),
  })
  const stop = { type: 'stop-reading', stream_id: peer.turnId }
  peer.receive(stop)
  peer.receive(stop)
  assert.deepEqual(outcomes, ['played', 'interrupted', 'stopped'])
})

test('text-only delivery needs a matching display receipt and resets to voice next turn', async (t) => {
  const { peer, sent } = await playing(t)
  peer.receive({ type: 'stop-reading', stream_id: peer.turnId })
  assert.equal(peer.ackTimer, undefined)
  peer.receive({ type: 'reading-mode', text_only: true })
  const receipts = []
  const greet = () =>
    peer.turn({ push: true, text: '早上好。', acknowledge: (x) => receipts.push(x) })
  await greet()
  assert(sent.some((x) => x.type === 'reply-text'))
  assert(!sent.some((x) => x.type === 'audio'))
  const stream_id = peer.turnId
  peer.receive({ type: 'frontend-playback-complete', stream_id })
  peer.receive({ type: 'frontend-text-displayed', stream_id: 'stale' })
  assert.deepEqual(receipts, [])
  for (let i = 0; i < 2; i++) peer.receive({ type: 'frontend-text-displayed', stream_id })
  await greet()
  peer.receive({ type: 'frontend-playback-failed', stream_id: peer.turnId })
  assert.deepEqual(receipts, ['displayed', 'unconfirmed'])
  peer.receive({ type: 'reading-mode', text_only: false })
  peer.natural = { stream: async () => false }
  peer.acceptsChunks = true
  await peer.receive({ type: 'voice-preview', request_id: 'listen' })
  assert.equal(sent.find((x) => x.type === 'voice-preview').request_id, 'listen')
  peer.natural = undefined
  assert.deepEqual(sent.find((x) => x.type === 'voice-preview').clips, ['mock'])
  await greet()
  assert(sent.some((x) => x.type === 'audio'))
  peer.receive({ type: 'stop-reading', stream_id })
  peer.receive({ type: 'frontend-text-displayed', stream_id: peer.turnId })
  assert.ok(peer.ackTimer)
  peer.receive({ type: 'frontend-playback-complete', stream_id: peer.turnId })
  assert.deepEqual(receipts, ['displayed', 'unconfirmed', 'played'])
})

for (const cancel of [false, true]) {
  test((cancel ? 'interrupt task' : 'stop reading') + ' during tool work', async (t) => {
    const { peer, sent } = await playing(t)
    const started = Promise.withResolvers()
    const resume = Promise.withResolvers()
    peer.dialogue.request = async (_, signal, feed, _selection, _name, options) => {
      feed('正在检查。')
      options.onProgress('tool', { count: 1 })
      started.resolve(signal)
      await resume.promise
      signal.throwIfAborted()
      feed('工具完成。')
      return '正在检查。工具完成。'
    }
    const done = peer.turn({ text: '检查一下', proactive: true })
    const signal = await started.promise
    peer.receive({ type: cancel ? 'interrupt-signal' : 'stop-reading', stream_id: peer.turnId })
    assert.equal(signal.aborted, cancel)
    sent.splice(0, sent.findLastIndex((x) => x.type === 'task-progress') + 1)
    resume.resolve()
    await done
    assert.equal(peer.ackTimer, undefined)
    assert(!sent.some((x) => x.type === 'audio'))
    if (cancel) {
      assert.match(sent.find((x) => x.type === 'interrupt-result').text, /请求取消/)
      assert(!sent.some((x) => x.type === 'history-saved'))
    } else {
      assert(sent.some((x) => x.type === 'reply-text' && x.display_text.text.includes('工具完成')))
      assert.equal(peer.dialogue.record.messages.at(-1).content, '正在检查。工具完成。')
    }
  })
}

test('stopping a pending preview prevents late clips and fallback synthesis', async (t) => {
  const { peer, sent } = await playing(t)
  peer.stop()
  peer.acceptsChunks = true
  const resume = Promise.withResolvers()
  peer.natural = { stream: () => resume.promise }
  let fallback = false
  peer.media = {
    request() {
      fallback = true
    },
  }
  const pending = peer.receive({ type: 'voice-preview', request_id: 'cancel' })
  assert.ok(peer.preview)
  peer.receive({ type: 'stop-preview' })
  resume.resolve(false)
  await pending
  assert.equal(fallback, false)
  assert.equal(
    sent.some((x) => x.type === 'voice-preview'),
    false,
  )
})

test('local greeting instructions use the regular caption stream without calling DSH', async (t) => {
  const { peer, sent } = await playing(t)
  peer.schedule = new Schedule(peer.root)
  peer.receive({ type: 'reading-mode', text_only: true })
  let requests = 0
  peer.dialogue.request = async () => {
    requests++
  }
  peer.dialogue.inputId = 'previous-id'
  for (const [text, expected] of [
    ['今天不要打扰我', /明天00:00/],
    ['下午三点提醒我', /选择列表并确认后/],
  ]) {
    sent.length = 0
    await peer.turn({ text })
    assert.equal(requests, 0)
    assert.equal(peer.dialogue.inputId, null)
    assert.match(JSON.stringify(sent.filter((m) => m.type === 'reply-text')), expected)
    peer.receive({ type: 'frontend-text-displayed', stream_id: peer.turnId })
  }
})

for (const imported of [false, true]) {
  test(`changing appearance preserves a running turn, speaker and greetings (soul=${imported})`, async (t) => {
    const { peer, sent } = await playing(t)
    const finish = () =>
      peer.receive({ type: 'frontend-playback-complete', stream_id: peer.turnId })
    finish()
    peer.soul = new Soul(peer.root)
    if (imported) {
      mkdirSync(peer.soul.folder, { recursive: true })
      writeFileSync(peer.soul.seed, JSON.stringify({ version: 1, persona: '原始分身', cards: [] }))
    }
    peer.character.filename = 'Mao.yaml'
    peer.assets.characters.push({ ...peer.character, name: 'B', filename: 'B.yaml', model: {} })
    peer.schedule = new Schedule(peer.root)
    peer.schedule.touch(peer, '以后工作时少打扰')
    const { uid } = peer.dialogue.record
    const started = Promise.withResolvers()
    const answer = Promise.withResolvers()
    let calls = 0
    peer.dialogue.request = async (_, signal) => {
      calls++
      started.resolve(signal)
      return answer.promise
    }
    const job = peer.turn({ text: '继续当前任务' })
    const signal = await started.promise
    peer.receive({ type: 'switch-config', file: 'B.yaml' })
    assert.equal(signal.aborted, false)
    answer.resolve('当前任务已完成。')
    await job
    assert.equal(peer.character.name, 'Mao')
    finish()
    assert.equal(peer.character.name, 'B')
    peer.receive({ type: 'switch-config', file: 'Mao.yaml' })
    assert.equal(peer.character.name, 'Mao')
    assert.equal(peer.dialogue.record.uid, uid)
    assert.equal(calls, 1)
    assert.match(JSON.stringify(peer.dialogue.record.messages), /当前任务已完成/)
    assert.equal(peer.schedule.state.focus, true)
    assert.equal(peer.soul.enabled(), imported)
    if (imported) assert.equal(peer.soul.state().seed.persona, '原始分身')
    assert.equal(sent.filter((m) => m.type === 'config-switched').length, 2)
    await peer.switchSpeaker('unknown', false)
    assert.notEqual(peer.dialogue.record.uid, uid)
    await peer.switchSpeaker('owner', false)
    assert.equal(peer.dialogue.record.uid, uid)
  })
}

test('task events are scoped, sanitized and complete only with a visible answer', async (t) => {
  const { peer, sent } = await playing(t)
  peer.dialogue.request = async (_, signal, feed, selection, name, options) => {
    const tool = { count: 1, pending: 1, category: 'private-name', arguments: 'secret' }
    options.onProgress('tool', tool)
    options.onProgress('tool', tool)
    options.onProgress('done', tool)
    options.onProgress('model', { ...tool, pending: 0, errors: 1 })
    return '请核对。'
  }
  await peer.turn({ text: '检查' })
  const frames = sent.filter((m) => m.type === 'task-progress')
  assert.deepEqual(
    frames.map((m) => m.stage),
    ['start', 'tool', 'model', 'done'],
  )
  assert.ok(frames.every((m) => m.stream_id === peer.turnId))
  assert.equal(frames[1].category, 'other')
  assert.equal(frames[2].errors, 1)
  assert.doesNotMatch(JSON.stringify(frames), /private|secret/)
  for (const [error, outcome] of [
    ['', 'unknown'],
    ['INCOMPLETE_STREAM', 'unknown'],
    ['TOOL_IDLE', 'unknown'],
    ['ECONNRESET', 'disconnected'],
    ['TURN_ABORTED', 'interrupted'],
    ['TURN_FAILED', 'failed'],
  ]) {
    peer.stop()
    sent.length = 0
    peer.dialogue.request = async () => {
      if (error) throw new Error(error)
      return '  '
    }
    await peer.turn({ text: '检查' })
    assert.equal(sent.find((m) => m.type === 'stream-reset')?.reason, outcome, error)
    assert.ok(!sent.some((m) => m.stage === 'done'))
  }
})

test('a forget request opens a local search for the owner only and never claims deletion', async (t) => {
  const { peer, sent } = await playing(t)
  peer.dialogue.request = async () => assert.fail('forget intent reached the model')
  for (const person of ['owner', 'unknown']) {
    peer.receive({ type: 'frontend-playback-complete', stream_id: peer.turnId })
    sent.length = 0
    await peer.turn({ text: '请忘掉关于折纸的记忆。', person })
    assert.deepEqual(
      sent.filter((m) => m.type === 'memory-search').map((m) => m.text),
      person === 'owner' ? ['折纸'] : [],
    )
    assert.match(
      JSON.stringify(peer.dialogue.record.messages.at(-1)),
      person === 'owner' ? /目前没有改动/ : /只有本人/,
    )
  }
})
