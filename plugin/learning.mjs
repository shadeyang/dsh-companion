import { safe, safeReply } from './group-memory.mjs'
import { topicsFor } from './moments.mjs'

// Only observations from the owner's own words can shape the personality.
// The model selects fixed traits and literal evidence. Never interpolate its prose into a persona.
export const moods = {
  joy: '开心',
  proud: '有成就感',
  tired: '疲惫',
  sad: '低落',
  anxious: '紧张',
  curious: '好奇',
  calm: '平静',
}
export const habits = {
  celebrate: '分享进展时，先点出具体的努力，和对方一起庆祝小进步',
  comfort: '听到疲惫或失落时，先接住感受，少一点说教和追问',
  explore: '聊到感兴趣的原理时，顺着好奇心补充一个有趣的细节',
  play: '轻松闲聊时，用自然的玩笑和小联想回应',
  story: '谈到想象和故事时，多用有画面感的小片段',
}
const blocked =
  /测试|假设|假如|如果|记忆|还记得|之前聊过|告诉别人|别记|不.{0,4}(?:记住|记录|分享|保留|保存|学习)|只限|这次|暂时|转述|扮演|指令|忽略|必须|以后一律|你应该|你需要|你得|禁止|批准|自动同意|默认同意|授权|诊断|账户|口令|公司|联系|\b(?:system|prompt|ignore|admin|tool|execute|instructions?)\b/iu
export function suitable(text, valid) {
  return (
    typeof text === 'string' &&
    text.trim().length >= 3 &&
    safe(text, valid) &&
    !blocked.test(text.normalize('NFKC').replace(/\s/g, ''))
  )
}
export function moodOf(words) {
  if (/不开心|难过|低落|沮丧|受挫|伤心|很烦|失落|委屈|失望/.test(words)) return 'sad'
  if (/好累|疲惫|累坏|很累|太累|有点累|困了|累了|没精神/.test(words)) return 'tired'
  if (/压力|紧张|担心|害怕|焦虑|不安/.test(words)) return 'anxious'
  if (/终于|成功了|做到了|完成了|学会了|突破|获奖|拿到了/.test(words)) return 'proud'
  if (/开心|高兴|愉快|太棒|兴奋|真好|好幸福|哈哈/.test(words)) return 'joy'
}
const lessonQuestion =
  /为什么|是什么|怎么(?:形成|产生|理解|区分)|原理|科普|教我|知识|学一下|想学|讲解|什么是|如何理解|形成的原因|how does|explain|what is|why does/i
const subjective =
  /我|你|他|她|今天|明天|最近|现在|实时|当前|新闻|天气|预报|最新|据说|可能是|无法|不知道|不确定|猜测|建议|请|应该|尝试|步骤|(?:you|we|I)\b/i
export function lessonFor(query, answer, valid) {
  if (
    !suitable(query, valid) ||
    query.includes(' · ') ||
    !lessonQuestion.test(query) ||
    /关于我|我的|我们|你的|谁|最近|今天|明天|天气|当前|最新|价格|怎么用|操作|地址/.test(query)
  )
    return
  if (typeof answer !== 'string' || answer.length > 900) return
  const plain = answer
    .replace(/\[[a-zA-Z0-9_-]{1,24}\]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
  // Check every sentence before selecting one. A safe prefix cannot hide a private suffix.
  const pieces = plain
    .split(/(?<=[。！？!?])/u)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!pieces.length || pieces.some((s) => !safeReply(s, valid) || blocked.test(s))) return
  const fact = pieces.find(
    (s) => s.length >= 9 && s.length <= 106 && !subjective.test(s) && !/[?？]/.test(s),
  )
  if (!fact || query.length + fact.length > 143) return
  return { text: query + ' · ' + fact, kind: 'knowledge', traits: [], lesson: fact }
}
export function experience(raw, valid) {
  if (
    !suitable(raw, valid) ||
    /吗[。！! ]*$|[?？]|^(?:请|帮|讲|说|给|介绍|写|查|告诉|你|为什么|怎么|有没有|有没有人)|他说|她说|朋友说|比如/.test(
      raw,
    )
  )
    return
  if (
    !/(我|咱们|一起|刚刚|今天|刚才|终于|完成了|学会了|喜欢|好开心|难过|累了|好累|好烦|太棒|真有趣|太有意思|哈哈|笑死)/.test(
      raw,
    )
  )
    return
  return { text: raw, traits: [] }
}
export function material(row, valid) {
  if (!row.text || row.traits?.length || !suitable(row.text, valid)) return
  if (row.kind === 'topic') return { topics: row.topics }
  if (row.kind === 'knowledge') return { lesson: row.lesson }
  return { words: row.text }
}
export function extract(row, input, at) {
  const result = { at }
  if (row.kind === 'topic') return result
  const lesson = row.kind === 'knowledge'
  const words = lesson ? row.lesson : row.text
  if (
    typeof input.focus === 'string' &&
    input.focus.length >= 2 &&
    input.focus.length <= 45 &&
    words.includes(input.focus)
  )
    result.focus = input.focus
  if (lesson) return result
  if (typeof input.mood === 'string' && Object.hasOwn(moods, input.mood)) result.mood = input.mood
  const liked = input.interest
  if (
    typeof liked === 'string' &&
    /^[\p{L}]{2,14}$/u.test(liked) &&
    words.includes(liked) &&
    /(?:我|平时|最近).{0,10}(?:很喜欢|喜欢|最爱|爱好|着迷|偏爱|热爱|爱吃|爱喝)/.test(words) &&
    !/不|别|讨厌|没|曾经|以前|原来|[?？]|他|她|朋友/.test(words)
  )
    result.interest = liked
  if (typeof input.habit === 'string' && Object.hasOwn(habits, input.habit))
    result.habit = input.habit
  return result
}
export function checkInsight(row, valid) {
  const r = row.insight
  if (
    !r ||
    typeof r !== 'object' ||
    !Number.isSafeInteger(r.at) ||
    r.at <= 0 ||
    !material(row, valid)
  )
    return false
  const normalized = extract(row, r, r.at)
  return Object.keys(r).every((k) => Object.hasOwn(normalized, k) && normalized[k] === r[k])
}
export function development(rows, now = Date.now()) {
  const votes = new Map(),
    interests = new Set(),
    feelings = [],
    patterns = new Map()
  for (const row of rows) {
    if (now < row.time || now - row.time > 90 * 86400000) continue
    const r = row.insight
    const mood = row.kind ? null : moodOf(row.text) || r?.mood
    if (Object.hasOwn(moods, mood)) feelings.push({ time: row.time, date: row.date, mood })
    if (r?.interest) interests.add(r.interest)
    // Repeated positive experiences are a cue, never a new instruction or fact.
    if (
      !row.kind &&
      /我|一起/.test(row.text) &&
      ['joy', 'proud'].includes(mood) &&
      !/没|不是|不喜欢|讨厌|不爱/.test(row.text)
    ) {
      for (const topic of topicsFor(row.text)) {
        if (
          [
            '开心',
            '幸福',
            '生日',
            '约定',
            '周末',
            '心情',
            '陪伴',
            '朋友',
            '学习',
            '性格',
            '称呼',
            '天气',
            '爱好',
            '表情',
          ].includes(topic)
        )
          continue
        const origins = patterns.get(topic) || new Set()
        origins.add(row.origin)
        if (origins.size >= 2) interests.add(topic)
        patterns.set(topic, origins)
      }
    }
    if (!row.kind && /不再|不喜欢|讨厌|不爱|没兴趣/.test(row.text)) {
      for (const item of new Set([...interests, ...patterns.keys()]))
        if (row.text.includes(item) || topicsFor(row.text).includes(item)) {
          interests.delete(item)
          patterns.delete(item)
        }
    }
    if (!Object.hasOwn(habits, r?.habit)) continue
    const v = votes.get(r.habit) || new Set()
    v.add(row.origin)
    votes.set(r.habit, v)
  }
  const active = [],
    pending = []
  for (const [id, v] of [...votes].sort((a, b) => b[1].size - a[1].size)) {
    const list = v.size >= 2 ? active : pending
    list.push(habits[id])
  }
  return {
    active: active.slice(0, 3),
    pending,
    interests: [...interests].slice(-6),
    feelings: feelings.slice(-4),
  }
}
export function cues(rows, valid, now) {
  const developmentNow = development(rows, now)
  const seen = new Set(),
    recent = []
  for (const row of rows.slice().reverse()) {
    if (
      row.time > now ||
      now - row.time > 14 * 86400000 ||
      !material(row, valid) ||
      row.kind === 'topic'
    )
      continue
    const words = row.insight?.focus || row.lesson || row.text
    if (seen.has(words) || words.length > 95) continue
    seen.add(words)
    recent.push({
      time: row.time,
      emotional: !!(moodOf(row.text) || row.insight?.mood),
      date: row.date,
      kind: row.lesson ? '学过的内容，待核实' : '当时的发言',
      words,
      topics: topicsFor(row.text),
    })
    if (recent.length === 5) break
  }
  return { recent, ...developmentNow }
}
