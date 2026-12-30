import { director, reactionsForSpeech } from './reactions.mjs'
import { pronounce, speechBreak } from './pronunciation.mjs'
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
  /[`]{3}[\s\S]*?(?:[`]{3}|$)|`[^`\n]*(?:`|$)|\[[^\]\n]*\]\([^\n)]*\)|[\[【［][ \t]*([\p{L}\p{N}_][\p{L}\p{N}_.-]{0,62})[ \t]*[\]】］](?!\()[ \t]*/gu
function motionLookup(model) {
  const map = new Map()
  const list = model?.interaction ? Object.keys(model.interaction.actions) : Array.isArray(model?.motions) ? model.motions : []
  for (const group of list) {
    if (typeof group !== 'string' || !group) continue
    const key = group.toLowerCase()
    if (!map.has(key)) map.set(key, group)
  }
  return map
}
function tags(text, map, motions = new Map()) {
  const out = []
  for (const m of text.matchAll(token)) {
    if (!m[1]) continue
    const key = m[1].toLowerCase()
    if (Object.hasOwn(map, key)) {
      out.push({
        at: m.index,
        end: m.index + m[0].length,
        kind: 'expression',
        value: map[key] ?? map.neutral,
      })
      continue
    }
    if (motions.has(key)) {
      out.push({
        at: m.index,
        end: m.index + m[0].length,
        kind: 'motion',
        value: motions.get(key),
      })
      continue
    }
    const alias = aliases.get(key)
    if (!alias) continue
    out.push({
      at: m.index,
      end: m.index + m[0].length,
      kind: 'expression',
      value: map[alias] ?? map.neutral,
    })
  }
  return out
}
export function presentation(text, model = {}) {
  const matches = tags(text, model.emotionMap || {}, motionLookup(model))
  let cursor = 0,
    clean = ''
  const expressions = []
  const motions = []
  for (const m of matches) {
    clean += text.slice(cursor, m.at)
    cursor = m.end
    if (m.kind === 'motion') motions.push(m.value)
    else if (m.value !== undefined) expressions.push(m.value)
  }
  return {
    text: (clean + text.slice(cursor)).trim(),
    expressions,
    ...(motions.length ? { motions } : {}),
  }
}
// The native limit applies to one synthesis request, not to a task. Keep the
// legacy, single-packet endpoint bounded and split all streaming speech.
function safeEnd(text) {
  if (text.length <= 280) return text.length
  for (let i = 279; i >= 160; i--) if (/[，。！？,!?；;\s]/.test(text[i])) return i + 1
  return /[\uD800-\uDBFF]/.test(text[279]) ? 279 : speechBreak(text, 280)
}
export function speech(text) {
  const value = spokenText(text)
  return pronounce(value.slice(0, safeEnd(value)))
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
      return speechBreak(s, i + 1)
    if (i >= 239 && !/[\uD800-\uDBFF]/.test(s[i])) return i + 1
  }
  return 0
}
function speechTrack(react, clauses, text) {
  const cues = []
  const motionCues = []
  const motions = []
  let offset = 0,
    start = []
  const add = (at, expression) => {
    cues.push({ at: spokenText(text.slice(0, at)).length, expression })
  }
  const addMotion = (at, motion) => {
    motionCues.push({ at: spokenText(text.slice(0, at)).length, motion })
  }
  for (const clause of clauses) {
    const clauseMotions = Array.isArray(clause.motions) ? clause.motions : []
    if (!offset) motions.push(...clauseMotions)
    else for (const group of clauseMotions) addMotion(offset, group)
    const reaction = reactionsForSpeech(react, clause)
    if (!offset) start = reaction.start
    else for (const expression of reaction.start) add(offset, expression)
    for (const cue of reaction.changes) add(offset + cue.offset, cue.expression)
    offset += clause.text.length
  }
  return { start, cues, motions, motionCues }
}

// The single-packet client also needs a timeline, not just the final tag.
export function replyActions(answer, model, context) {
  const parts = []
  new Segments(model, (part) => parts.push(part)).push(answer, true)
  const text = parts.map((p) => p.text).join('')
  const { start, cues, motions, motionCues } = speechTrack(director(model, context), parts, text)
  const length = spokenText(text).length || 1
  const timeline = cues.filter((c) => c.at < length).map((c) => ({ ...c, at: c.at / length }))
  const motionTimeline = motionCues
    .filter((c) => c.at < length)
    .map((c) => ({ at: c.at / length, motion: c.motion }))
  return {
    expressions: start,
    ...(timeline.length ? { expression_cues: timeline } : {}),
    ...(motions.length ? { motions } : {}),
    ...(motionTimeline.length ? { motion_cues: motionTimeline } : {}),
  }
}

export class Segments {
  constructor(model, emit) {
    this.map = model.emotionMap || {}
    this.lookup = motionLookup(model)
    this.actions = Object.entries(model.interaction?.actions || {})
    this.emit = emit
    this.buffer = ''
    this.first = true
    this.expressions = []
    this.motions = []
  }
  push(text, final = false) {
    this.buffer += text
    while (this.buffer) {
      const tag = tags(this.buffer, this.map, this.lookup)[0]
      if (tag?.at === 0) {
        // A closing bracket may still become a Markdown link in the next delta.
        if (!final && tag.end === this.buffer.length) break
        if (tag.kind === 'motion') this.motions = [tag.value]
        else if (tag.value !== undefined) this.expressions = [tag.value]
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
      const emitted = { text: part, expressions: this.expressions.splice(0) }
      if (this.motions.length) emitted.motions = this.motions.splice(0)
      // Only infer a self-contained opening. A later clause could be quoted or negated.
      if (this.first && !emitted.motions && this.actions.length) {
        const line = part.trim().replace(/[。！!]+$/u, '')
        const kind = /^(欢迎回来|你好呀|早上好)$/.test(line) ? 'WaveHello'
          : /^(好呀|好的|好，就这么定|没问题)$/.test(line) ? 'NodYes'
          : /^(谢谢你|非常感谢|谢谢)$/.test(line) ? 'BowThanks'
          : /^(再见|下次见|拜拜)$/.test(line) ? 'WaveGoodbye' : ''
        const action = this.actions.find(([, value]) => value.kind === kind)
        if (action) emitted.motions = [action[0]]
      }
      this.emit(emitted)
      if (/[\p{L}\p{N}]/u.test(part)) this.first = false
    }
    if (final && (this.expressions.length || this.motions.length)) {
      const emitted = { text: '', expressions: this.expressions.splice(0) }
      if (this.motions.length) emitted.motions = this.motions.splice(0)
      this.emit(emitted)
    }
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

// Streaming MLX can drop below real time as load changes. Measure the delivery
// of actual PCM, ignoring model warm-up. Bank enough audio to cover the likely
// deficit before starting the device clock. Never stretch or resample a packet.
export function speechBuffer(estimate, emit, clock = () => performance.now()) {
  const start = clock()
  const pending = []
  let first,
    seconds = 0,
    live = false
  const drain = () => {
    live = true
    for (const chunk of pending) emit(chunk)
    pending.length = 0
  }
  return {
    drain,
    push(chunk) {
      if (live) return emit(chunk)
      const now = clock()
      pending.push(chunk)
      seconds += chunk.seconds
      if (first === undefined) {
        first = now
        if (now - start < chunk.seconds * 980) drain()
        return
      }
      const cost = (now - first) / (1000 * (seconds - pending[0].seconds))
      const remaining = Math.max(0, estimate * 1.15 - seconds)
      const reserve = Math.max(0, cost - 1) * remaining + 0.8
      if (seconds >= reserve || seconds >= 6.4 || now - first >= 6500) drain()
    },
  }
}

// Synthesis starts while the model is writing. A serial promise chain bounds native worker concurrency.
export class VoiceStream {
  constructor({
    model,
    speaker,
    signal,
    send,
    media,
    stats,
    synthesized,
    turn,
    onCaption,
    playback,
    context,
    natural,
    reading = new AbortController(),
  }) {
    this.reading = reading
    this.audioSignal = AbortSignal.any([signal, reading.signal])
    Object.assign(this, {
      model,
      speaker,
      signal,
      send,
      media,
      stats,
      synthesized,
      turn,
      onCaption,
      playback,
      natural,
      context,
    })
    this.raw = ''
    this.tail = Promise.resolve()
    this.elapsed = 0
    this.index = 0
    this.react = director(model, context)
    this.continuous = !!natural?.continuous
    this.split = new Segments(model, (part) => {
      if (!this.natural || this.reading.signal.aborted) return this.queue(part)
      clearTimeout(this.joinTimer)
      if (this.continuous) {
        // A Live2D cue is a point in the audio, not a request to restart the speaker.
        if (this.pending && this.pending.text.length + part.text.length > 56) this.releasePhrase()
        const joined = this.pending || { text: '', clauses: [] }
        joined.clauses.push(part)
        joined.text += part.text
        this.pending = joined
        // Give the next clause time to arrive, especially at a mid-word tag.
        const sentence = /[。！？!?]\s*$/u.test(joined.text)
        if (joined.text.length >= 52 || (sentence && joined.text.length >= 18)) this.releasePhrase()
        else this.joinTimer = setTimeout(() => this.releasePhrase(), sentence ? 180 : 320)
        return
      }
      if (this.pending) {
        if (
          !part.expressions.length &&
          !part.motions?.length &&
          part.text.length + this.pending.text.length <= 48
        ) {
          part = { ...this.pending, text: this.pending.text + part.text }
          this.pending = undefined
        } else this.releasePhrase()
      }
      if (part.text && part.text.length < 15) {
        this.pending = part
        this.joinTimer = setTimeout(() => this.releasePhrase(), 145)
      } else this.queue(part)
    })
  }
  releasePhrase() {
    clearTimeout(this.joinTimer)
    if (this.pending && !this.signal.aborted && !this.stale) this.queue(this.pending)
    this.pending = undefined
  }
  queue({ text, expressions, motions, clauses }) {
    // Publish the text once, before entering the synthesis or playback queues.
    // Very long protected tokens may require multiple audio packets.
    const starter = { text, expressions, ...(motions?.length ? { motions } : {}) }
    const track = speechTrack(this.react, clauses || [starter], text)
    expressions = track.start
    const { cues, motionCues } = track
    let startMotions = track.motions || []
    let rest = spokenText(text)
    const size = rest.length || 1
    const caption_part = this.index
    do {
      const end = safeEnd(rest)
      const from = size - rest.length
      const timings = cues
        .filter((c) => c.at >= from && c.at < from + end)
        .map((c) => ({ at: (c.at - from) / end, expression: c.expression }))
      const motionTimings = motionCues
        .filter((c) => c.at >= from && c.at < from + end)
        .map((c) => ({ at: (c.at - from) / end, motion: c.motion }))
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
        startMotions,
        motionTimings,
      )
      rest = rest.slice(end)
      text = ''
      expressions = []
      startMotions = []
    } while (rest)
  }
  stopReading() {
    this.reading.abort()
  }
  async naturalSpeech(spoken, packet) {
    if (!this.natural || !/[\p{L}\p{N}]/u.test(spoken) || spoken.length > 105) return false
    let started = false,
      failed = false
    const key = { stream_id: this.turn, part: packet.part }
    const count = spoken.match(/[\p{L}\p{N}]/gu)?.length || 1
    const estimate = Math.max(0.9, count * (this.continuous ? 0.225 : 0.23) + 0.35)
    const emit = ({ audio, seconds }) => {
      if (this.audioSignal.aborted || this.stale) return
      this.elapsed += (seconds * 1000) / packet.speech_rate
      if (!started) {
        this.send('audio', {
          ...packet,
          audio,
          progressive: true,
          expected_seconds: estimate,
          delivery: this.playback ? ++this.playback.sent : undefined,
        })
        started = true
        this.stats.synth++
        this.stats.naturalUtterances++
      } else this.send('audio-chunk', { ...key, audio })
    }
    const buffer = this.continuous ? speechBuffer(estimate, emit) : null
    try {
      await this.natural.stream(pronounce(spoken, 'natural'), this.audioSignal, buffer?.push ?? emit)
      buffer?.drain()
    } catch {
      failed = true
      if (!this.audioSignal.aborted && !this.stale && !this.warnedNatural) {
        this.send('voice-notice', {
          text: started ? '这句语音中断，已保留字幕' : '自然语音暂不可用，已切换轻量播报',
        })
        this.warnedNatural = true
      }
    }
    if (this.audioSignal.aborted || this.stale) return true
    if (started) this.send('audio-chunk', { ...key, done: true, failed })
    return started
  }
  enqueue(text, expressions, spoken, span, timings, motions = [], motionTimings = []) {
    const part = this.index++
    const display_text = { ...this.speaker, text }
    const actions = {
      expressions,
      ...(timings.length ? { expression_cues: timings } : {}),
      ...(motions.length ? { motions } : {}),
      ...(motionTimings.length ? { motion_cues: motionTimings } : {}),
    }
    if (text) this.onCaption?.({
      stream_id: this.turn, part, display_text,
      ...(this.reading.signal.aborted ? { actions } : {}),
    })
    this.tail = this.tail
      .then(async () => {
        if (this.audioSignal.aborted || this.stale) return
        if (this.playback) await this.playback.wait(this.audioSignal)
        if (this.audioSignal.aborted || this.stale) return
        const packet = {
          ...span,
          stream_id: this.turn,
          part,
          display_text,
          actions,
        }
        const emotion = Object.entries(this.model?.emotionMap || {}).find(
          ([, index]) => index === expressions.at(-1),
        )?.[0]
        const rate =
          /^(joy|love|smile|stars|happy|excited|laugh|surprise|surprised|开心|高兴|喜悦|爱心|喜欢|微笑|大笑|兴奋|星星眼|惊喜|惊讶)$/.test(
            emotion,
          )
            ? 1.035
            : /^(sad|sadness|cry|crying|tears|fear|shy|sleepy|tired|难过|伤心|悲伤|哭|哭泣|眼泪|害怕|紧张|害羞|困倦)$/.test(
                  emotion,
                )
              ? 0.955
              : 1
        packet.speech_rate = this.continuous ? 1 : rate
        const started = performance.now()
        if (this.natural && (await this.naturalSpeech(spoken, packet))) {
          this.synthesized?.(started)
          return
        }
        let data = { audio: null, volumes: [], slice_length: 20 }
        if (/[\p{L}\p{N}]/u.test(spoken)) {
          try {
            data = await this.media.request({ op: 'tts', text: pronounce(spoken) }, this.audioSignal)
            if (data.audio) this.synthesized?.(started)
            this.stats.synth++
          } catch {
            if (this.audioSignal.aborted || this.stale) return
            this.stats.errors++
            if (!this.warned) this.send('error', { message: '部分语音合成失败，已保留字幕' })
            this.warned = true
          }
        }
        if (this.audioSignal.aborted || this.stale) return
        // If synthesis fails, give each readable subtitle actual screen time.
        const caption_ms =
          !data.audio && /[\p{L}\p{N}]/u.test(text || spoken)
            ? Math.min(6000, Math.max(1200, (text || spoken).trim().length * 120))
            : 0
        this.elapsed += (data.volumes.length * data.slice_length) / packet.speech_rate + caption_ms
        this.send('audio', {
          ...data,
          ...packet,
          caption_ms,
          delivery: this.playback ? ++this.playback.sent : undefined,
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
    this.releasePhrase()
  }
  async finish(answer) {
    if (!answer.startsWith(this.raw)) {
      // Divergent retry: discard speculative playback and replay the committed message only.
      this.stale = true
      this.releasePhrase()
      this.playback?.acknowledge(this.playback.sent)
      await this.tail
      this.signal.throwIfAborted()
      this.send('stream-reset', { stream_id: this.turn })
      return new VoiceStream(this).finish(answer)
    }
    this.split.push(answer.slice(this.raw.length), true)
    this.releasePhrase()
    await this.tail
    this.signal.throwIfAborted()
    if (this.failure) throw this.failure
    return this.elapsed
  }
}
