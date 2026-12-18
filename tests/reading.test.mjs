import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spokenText } from '../plugin/reading.mjs'
import { VoiceStream, presentation } from '../plugin/voice.mjs'

test('dates and years read by digit while quantities, durations and times keep their meaning', () => {
  for (const [s, want] of [
    ['2026 年，2026个。', '二零二六年，二千零二十六个。'],
    ['2026年12月17日 09:05', '二零二六年十二月十七日九点零五分'],
    ['2026-02-04', '二零二六年二月四日'],
    ['2026/02/04', '二零二六年二月四日'],
    ['2026.02.04', '二零二六年二月四日'],
    ['２０２６年０２月０４日', '二零二六年二月四日'],
    ['2025—2026年', '二零二五至二零二六年'],
    ['2021年到2026年', '二零二一年至二零二六年'],
    ['2026年度，年份为1998', '二零二六年度，年份为一九九八'],
    ['历时1000年', '历时一千年'],
    ['12:00-13:05:08', '十二点整至十三点零五分八秒'],
    ['2026年买了10001件', '二零二六年买了一万零一件'],
    ['代码0017，第2026项', '代码零零一七，第二千零二十六项'],
  ])
    assert.equal(spokenText(s), want, s)
})
test('the local Mandarin voice gets explicit signs, percentages, dimensions and symbols', () => {
  for (const [s, want] of [
    ['温度-5℃，湿度62.5%', '温度负五摄氏度，湿度百分之六十二点五'],
    ['￥1,250.50，$4.99', '一千二百五十点五零元，四点九九美元'],
    ['-2.5%～+3.1%', '负百分之二点五至正百分之三点一'],
    ['10~15%，增长5‰', '百分之十至百分之十五，增长千分之五'],
    ['16 GB，3.2GHz，100ms', '十六吉字节，三点二吉赫兹，一百毫秒'],
    ['3/4，≥0.05%', '四分之三，大于等于百分之零点零五'],
    ['版本 v3.4.2', '版本三点四点二'],
    ['收入100,010,001元', '收入一亿零一万零一元'],
    ['百分比３５％，0.08kg', '百分比百分之三十五，零点零八千克'],
  ])
    assert.equal(spokenText(s), want, s)
})
test('markdown keeps human-readable text including text fences and table cells', () => {
  assert.equal(spokenText('**你好** [说明](https://example.org/path?q=private)'), '你好 说明')
  assert.equal(
    spokenText('```text\n会议改在2025年，记得带伞。\n```'),
    '会议改在二零二五年，记得带伞。',
  )
  assert.equal(
    spokenText('| 项目 | 比率 |\n|---|---|\n| 完成 | 90% |'),
    '项目，比率，完成，百分之九十',
  )
  const link = spokenText('参考 https://example.org/private?q=test。后半句仍然朗读。')
  assert.match(link, /example点org。后半句仍然朗读。/)
  assert.doesNotMatch(link, /private|test/)
})
async function stream(text, width) {
  const calls = [],
    captions = [],
    expressions = []
  const model = { emotionMap: { joy: 1, neutral: 0 } }
  const voice = new VoiceStream({
    model,
    signal: new AbortController().signal,
    stats: { synth: 0, errors: 0 },
    onCaption: (p) => captions.push(p.display_text.text),
    media: {
      request: async ({ text }) => {
        calls.push(text)
        return { audio: 'x', slice_length: 20, volumes: [1] }
      },
    },
    send: (_, p) => expressions.push(...p.actions.expressions),
  })
  for (let i = 0; i < text.length; i += width) voice.feed(text.slice(i, i + width))
  await voice.finish(text)
  const expected = presentation(text, model)
  assert.equal(captions.join(''), expected.text)
  assert.deepEqual(expressions, expected.expressions)
  assert(calls.every((c) => c.length <= 280 && c.isWellFormed()))
  return calls.join('').replaceAll(' ', '')
}
test('streaming boundaries preserve numeric tokens and captions even one character at a time', async () => {
  for (const sample of [
    '2026 年',
    '2026-12-17',
    '09:05:08',
    '1,250.50元',
    '-5℃',
    '12.5%',
    '16 GB',
    'v3.4.2',
    '[说明](https://example.org)',
    'https://example.org/abc?q=hidden',
  ]) {
    for (const length of [8, 9, 11, 21, 24, 25, 26, 47, 56]) {
      const original = '测'.repeat(length) + sample + '。后面[joy]依旧显示。'
      const expected = spokenText(original.replace('[joy]', '')).replaceAll(' ', '')
      for (const width of [1, 5, 80])
        assert.equal(await stream(original, width), expected, original + ' width=' + width)
    }
  }
})
test('expanded speech can exceed the native limit without losing the last part or duplicating captions', async () => {
  const raw = '```text\n' + '2026年预算增长12.5%，'.repeat(45) + '最后一句也保留。\n```'
  const spoken = await stream(raw, 1)
  assert.equal(spoken, spokenText(raw))
  assert.equal(spoken.match(/百分之十二点五/g).length, 45)
})
