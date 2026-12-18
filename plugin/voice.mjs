import { director, reactionsForSpeech } from './reactions.mjs'
import { spokenText } from './reading.mjs'

// The same parser is used for live captions, speech and the history drawer.
const groups = {
  joy: 'happy love laugh excited smile wink stars 开心 高兴 喜悦 爱心 喜欢 微笑 大笑 兴奋',
  neutral:
    'normal think thinking confused confuse puzzled bored mic ear_tail body_z prpr 平静 正常 思考 困惑 帽子',
  surprise: 'surprised shock amazed 惊讶 惊喜 吃惊 星星眼',
  sadness: 'sad depressed cry crying tears sleepy tired exhausted 难过 伤心 悲伤 哭 哭泣 困倦 眼泪',
  fear: 'scared afraid nervous shy embarrassed bashful 害怕 恐惧 紧张 害羞',
  disgust: 'disdain dislike annoyed blackface 讨厌 厌恶 无语 舌头 吐舌头',
  anger: 'angry mad furious pout 生气 愤怒 气鼓鼓',
  smirk: '坏笑 得意',
}
const aliases = new Map(
  Object.entries(groups).flatMap(([k, v]) => [k, ...v.split(' ')].map((x) => [x, k])),
)
const token =
  /[`]{3}[\s\S]*?(?:[`]{3}|$)|`[^`\n]*(?:`|$)|\[[^\]\n]*\]\([^\n)]*\)|[\[【［][ \t]*([\p{L}_0-9-]{1,28})[ \t]*[\]】］](?!\()[ \t]*/gu
function tags(text, map) {
  const out = []
  for (const m of text.matchAll(token)) {
    if (!m[1]) continue
    const key = m[1].toLowerCase()
    const alias = aliases.get(key)
    if (!alias && !Object.hasOwn(map, key)) continue
    const pick = Object.hasOwn(map, key) ? key : alias
    out.push({ at: m.index, end: m.index + m[0].length, value: map[pick] ?? map.neutral })
  }
  return out
}
export function presentation(text, model = {}) {
  const matches = tags(text, model.emotionMap || {})
  let cursor = 0,
    clean = ''
  const expressions = []
  for (const m of matches) {
    clean += text.slice(cursor, m.at)
    cursor = m.end
    if (m.value !== undefined) expressions.push(m.value)
  }
  return { text: (clean + text.slice(cursor)).trim(), expressions }
}
// The native limit applies to one synthesis request, not to a task. Keep the
// legacy, single-packet endpoint bounded and split all streaming speech.
function safeEnd(text) {
  if (text.length <= 280) return text.length
  for (let i = 279; i >= 160; i--) if (/[，。！？,!?；;\s]/.test(text[i])) return i + 1
  return /[\uD800-\uDBFF]/.test(text[279]) ? 279 : 280
}
export function speech(text) {
  const value = spokenText(text)
  return value.slice(0, safeEnd(value))
}

// Keep unfinished tags, URLs and code in the buffer. Never split decimals or a surrogate pair.
function boundary(s, first, final) {
  const cut = first ? 26 : 56
  const min = first ? 9 : 22
  for (let i = 0; i < s.length; i++) {
    const tail = s.slice(i)
    if (tail.startsWith('```')) {
      const close = s.indexOf('```', i + 3)
      if (close < 0) return i
      return i === 0 ? close + 3 : i
    }
    if (tail[0] === '`') {
      const close = s.indexOf('`', i + 1)
      if (close < 0) return 0
      i = close
      continue
    }
    if (/[\[【［]/u.test(s[i])) {
      const end = tail.search(/[\]】］\n]/)
      if (end < 0 && tail.length < 35) return 0
      if (end >= 0) {
        if (end === tail.length - 1) return 0
        i += end
        if (s[i + 1] === '(') {
          const close = s.indexOf(')', i + 2)
          if (close < 0) return 0
          i = close
        }
        continue
      }
    }
    if (/^https?:\/\//i.test(tail)) {
      const end = tail.search(/[\s，。！？、；：）】》”’\u3400-\u9fff]/)
      if (end === -1) return 0
      i += end - 1
      continue
    }
    // Wait for the following digit before deciding whether the comma or
    // colon belongs to a number. The model may stream just one character.
    if (/[,:：]/.test(s[i]) && /[0-9０-９]/.test(s[i - 1])) {
      if (!final && i + 1 === s.length) return 0
      if (/[0-9０-９]/.test(s[i + 1])) continue
    }
    if (s[i] === '.' && i < 4 && /^\d+$/.test(s.slice(0, i))) continue
    if (s[i] === ':' && /https?$/i.test(s.slice(0, i)) && !final && /^:\/?$/.test(tail)) return 0
    if (
      /[。！？!?；;\n]/.test(s[i]) ||
      (s[i] === '.' && /\s/.test(s[i + 1] || '')) ||
      (i >= min && /[，,、：:]/.test(s[i]))
    ) {
      let end = i + 1
      while (end < s.length && /[。！？!?…」”’）\s]/.test(s[end])) end++
      return end
    }
    // Avoid a soft break within dates, decimals, percentages, units or versions.
    if (
      i >= cut &&
      (final || i + 1 < s.length) &&
      !/[。！？!?；;，,、：:]/.test(s[i + 1]) &&
      (/\p{Script=Han}/u.test(s[i]) ||
        (/\s/.test(s[i]) && !/[0-9０-９]/.test(s.slice(0, i).trimEnd().slice(-1))))
    )
      return i + 1
    if (i >= 239 && !/[\uD800-\uDBFF]/.test(s[i])) return i + 1
  }
  return 0
}
export class Segments {
  constructor(model, emit) {
    this.map = model.emotionMap || {}
    this.emit = emit
    this.buffer = ''
    this.first = true
    this.expressions = []
  }
  push(text, final = false) {
    this.buffer += text
    while (this.buffer) {
      const tag = tags(this.buffer, this.map)[0]
      if (tag?.at === 0) {
        // A closing bracket may still become a Markdown link in the next delta.
        if (!final && tag.end === this.buffer.length) break
        if (tag.value !== undefined) this.expressions.push(tag.value)
        this.buffer = this.buffer.slice(tag.end)
        continue
      }
      const plain = this.buffer.slice(0, tag?.at)
      let n = boundary(plain, this.first, final || !!tag)
      if (!n && (final || tag)) n = plain.length
      if (!n) break
      const part = plain.slice(0, n)
      this.buffer = this.buffer.slice(n)
      if (!part.trim() && this.first) continue
      this.emit({ text: part, expressions: this.expressions.splice(0) })
      if (/[\p{L}\p{N}]/u.test(part)) this.first = false
    }
    if (final && this.expressions.length)
      this.emit({ text: '', expressions: this.expressions.splice(0) })
  }
}

// Only negotiated by clients that acknowledge dequeued audio. Limit decoded
// speech in flight without delaying captions, DSH, or the next tool request.
export class PlaybackWindow {
  sent = 0
  consumed = 0
  acknowledge(id) {
    if (!Number.isSafeInteger(id) || id <= this.consumed || id > this.sent) return
    this.consumed = id
    this.wake?.()
  }
  async wait(signal) {
    if (this.sent - this.consumed < 6 || signal.aborted) return
    await new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        this.wake = undefined
        resolve()
      }
      // Do not hang a turn if the output device or renderer stops responding.
      const timer = setTimeout(() => this.acknowledge(this.sent), 90000)
      signal.addEventListener('abort', finish, { once: true })
      this.wake = finish
    })
  }
}

// Synthesis starts while the model is writing. A serial promise chain bounds native worker concurrency.
export class VoiceStream {
  constructor({ model, speaker, signal, send, media, stats, turn, onCaption, playback, context }) {
    Object.assign(this, {
      model,
      speaker,
      signal,
      send,
      media,
      stats,
      turn,
      onCaption,
      playback,
      context,
    })
    this.raw = ''
    this.tail = Promise.resolve()
    this.elapsed = 0
    this.index = 0
    this.react = director(model, context)
    this.split = new Segments(model, (part) => this.queue(part))
  }
  queue({ text, expressions }) {
    // Publish the text once, before entering the synthesis or playback queues.
    // Very long protected tokens may require multiple audio packets.
    const { start, changes } = reactionsForSpeech(this.react, { text, expressions })
    expressions = start
    let rest = spokenText(text)
    const size = rest.length || 1
    const cues = changes.map(({ offset, expression }) => ({
      at: spokenText(text.slice(0, offset)).length,
      expression,
    }))
    const caption_part = this.index
    do {
      const end = safeEnd(rest)
      const from = size - rest.length
      const timings = cues
        .filter((c) => c.at >= from && c.at < from + end)
        .map((c) => ({ at: (c.at - from) / end, expression: c.expression }))
      this.enqueue(
        text,
        expressions,
        rest.slice(0, end),
        {
          caption_part,
          voice_from: rest ? 1 - rest.length / size : 0,
          voice_to: 1 - (rest.length - end) / size,
        },
        timings,
      )
      rest = rest.slice(end)
      text = ''
      expressions = []
    } while (rest)
  }
  enqueue(text, expressions, spoken, span, timings) {
    const part = this.index++
    const display_text = { ...this.speaker, text }
    if (text) this.onCaption?.({ stream_id: this.turn, part, display_text })
    this.tail = this.tail
      .then(async () => {
        if (this.signal.aborted || this.stale) return
        if (this.playback) await this.playback.wait(this.signal)
        if (this.signal.aborted || this.stale) return
        let data = { audio: null, volumes: [], slice_length: 20 }
        if (/[\p{L}\p{N}]/u.test(spoken)) {
          try {
            data = await this.media.request({ op: 'tts', text: spoken }, this.signal)
            this.stats.synth++
          } catch {
            if (this.signal.aborted || this.stale) return
            this.stats.errors++
            if (!this.warned) this.send('error', { message: '部分语音合成失败，已保留字幕' })
            this.warned = true
          }
        }
        if (this.signal.aborted || this.stale) return
        // If synthesis fails, give each readable subtitle actual screen time.
        const caption_ms =
          !data.audio && /[\p{L}\p{N}]/u.test(text || spoken)
            ? Math.min(6000, Math.max(1200, (text || spoken).trim().length * 120))
            : 0
        this.elapsed += data.volumes.length * data.slice_length + caption_ms
        this.send('audio', {
          ...data,
          ...span,
          stream_id: this.turn,
          part,
          display_text,
          caption_ms,
          delivery: this.playback ? ++this.playback.sent : undefined,
          actions: { expressions, ...(timings.length ? { expression_cues: timings } : {}) },
        })
      })
      .catch((e) => {
        this.failure = e
      })
  }
  feed(delta) {
    if (this.signal.aborted || this.stale) return
    this.raw += delta
    this.split.push(delta)
  }
  flushStep() {
    if (!this.signal.aborted && !this.stale) this.split.push('', true)
  }
  async finish(answer) {
    if (!answer.startsWith(this.raw)) {
      // Divergent retry: discard speculative playback and replay the committed message only.
      this.stale = true
      this.playback?.acknowledge(this.playback.sent)
      await this.tail
      this.signal.throwIfAborted()
      this.send('stream-reset', { stream_id: this.turn })
      return new VoiceStream(this).finish(answer)
    }
    this.split.push(answer.slice(this.raw.length), true)
    await this.tail
    this.signal.throwIfAborted()
    if (this.failure) throw this.failure
    return this.elapsed
  }
}
