import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pronounce } from '../plugin/pronunciation.mjs'
import { VoiceStream, speech } from '../plugin/voice.mjs'

test('adjustment verbs sound like tiáo, without changing diào or complete native words', () => {
  for (const voice of ['melo', 'natural']) {
    for (const [text, expected] of [
      ['有什么不对的地方重新调', '有什么不对的地方重新条'],
      ['语速怎么调？重新调一下。', '语速怎么条？重新条一下。'],
      ['语音调快，声音调小，音量调低。', '语音条快，声音条小，音量条低。'],
      ['重新调一调，调高一点。', '重新条一条，条高一点。'],
    ])
      assert.equal(pronounce(text, voice), expected)
    for (const text of [
      '重新调用工具，重新调度任务。',
      '再调取记录，重新调配人手。',
      '重新调整，调试完毕，调节空调。',
      '强调语调、音调和声调。',
    ])
      assert.equal(pronounce(text, voice), text)
  }
  assert.equal(speech('**重新调**。'), '重新条。')
})

test('Melo uses word boundaries and local context to distinguish neighbouring readings', () => {
  for (const [text, expected] of [
    ['银行行长在行走。', '银航航长在行走。'],
    ['第一行代码和命令行工具。', '第一航代码和命令航工具。'],
    ['运行时间长，长按按钮。', '运行时间常，常按按钮。'],
    ['长长的长句。', '常常的常句。'],
    ['重试，重置，重新调用。', '崇试，崇置，重新调用。'],
    ['第二行，长回复，重调。', '第二航，常回复，崇条。'],
    ['还有，还没还款。', '还有，还没环款。'],
    ['背景音乐让人快乐。', '背景音月让人快乐。'],
    ['弹窗和弹幕。', '谈窗和弹幕。'],
  ]) {
    assert.equal(pronounce(text), expected)
    assert.equal(pronounce(text, 'natural'), text)
  }
  for (const text of [
    '成长，校长，长大。',
    '一行人出行，行不行？',
    '单行道，执行，运行，旅行。',
    '重要，重量，重复，重启。',
    '处理结果，睡觉，出差，快乐。',
    '✅ API v3.7，0.5 ms 🚲',
  ])
    assert.equal(pronounce(text), text)
})

async function play(input, width, natural) {
  const calls = [],
    captions = [],
    packets = []
  const voice = new VoiceStream({
    turn: 'demo',
    model: { emotionMap: { joy: 2 } },
    stats: { synth: 0, errors: 0, naturalChunks: 0, naturalUtterances: 0 },
    signal: new AbortController().signal,
    onCaption: (p) => captions.push(p.display_text.text),
    media: {
      async request({ text }) {
        calls.push(text)
        return { audio: 'ok', volumes: [1], slice_length: 20 }
      },
    },
    send: (event, p) => {
      if (event === 'audio') packets.push(p)
    },
    natural,
  })
  for (let i = 0; i < input.length; i += width) voice.feed(input.slice(i, i + width))
  await voice.finish(input)
  const raw = input.replace('[joy]', '')
  assert.equal(voice.raw, input)
  assert.equal(captions.join(''), raw)
  assert.equal(packets.map((p) => p.display_text.text).join(''), raw)
  return calls
}

test('a streamed split between 调 and 用, or inside 命令行, preserves context and captions', async () => {
  for (const phrase of [
    '重新调',
    '重新调用工具',
    '重新调度任务',
    '命令行',
    '第一行代码',
    '重试',
    '银行行长在行走',
  ]) {
    for (const n of [23, 24, 25, 26, 27]) {
      const raw = '看'.repeat(n) + phrase + '。'
      for (const w of [1, 5, 99]) {
        const result = await play('[joy]' + raw, w)
        assert.equal(result.join(''), pronounce(raw), raw + ' @' + w)
      }
    }
  }
})

test('a failed natural voice falls back from original text without contaminating captions', async () => {
  const attempted = []
  const raw = '弹窗有什么不对的地方重新调。'
  const calls = await play(raw, 1, {
    stream: async (text) => {
      attempted.push(text)
      return false
    },
  })
  assert.deepEqual(attempted, ['弹窗有什么不对的地方重新条。'])
  assert.deepEqual(calls, ['谈窗有什么不对的地方重新条。'])
})

test('a soft break cannot separate a year from 年 near an adjustment', async () => {
  for (let n = 18; n <= 26; n++) {
    const prefix = '测'.repeat(n)
    const calls = await play(prefix + '2026年重新调。', 1)
    assert.equal(calls.join(''), prefix + '二零二六年重新条。')
  }
})

test('phrase matching preserves original offsets for emoji, Latin and homographs', () => {
  const raw = '🙂 USB-C 3.0，弹出，长按，行走，银行。'
  const hint = pronounce(raw)
  assert.equal(hint.length, raw.length)
  assert.equal(hint, '🙂 USB-C 3.0，谈出，常按，行走，银航。')
  assert.equal(pronounce('一模一样，见多识广。'), '一木一样，见多识广。')
})
