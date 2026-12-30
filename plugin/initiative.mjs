import { guestSession } from './speakers.mjs'
import { GroupMemory } from './group-memory.mjs'
import { createHash, randomInt } from 'node:crypto'
import { familiar } from './growth.mjs'
import { cues, moods, suitable, habits } from './learning.mjs'
import { validEvent } from './soul.mjs'
import { presentation } from './voice.mjs'
import { weatherCity, Weather } from './weather.mjs'
import { topicsFor } from './moments.mjs'
import { expressionTags, motionTags } from './expressions.mjs'

const checksum = (value) => createHash('sha256').update(value).digest('hex').slice(0, 16)
const normalize = (text) => text.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
function grams(text) {
  return new Set(Array.from(normalize(text).matchAll(/(?=(..))/gu), (m) => m[1]))
}
export function duplicate(text, recent) {
  const a = grams(text)
  return recent.some((r) => {
    const b = grams(r.text)
    const overlap = [...a].filter((pair) => b.has(pair)).length
    return (
      normalize(r.text) === normalize(text) ||
      2 * overlap >= 0.62 * (a.size + b.size) ||
      (normalize(text).length >= 6 && normalize(r.text).startsWith(normalize(text).slice(0, 6)))
    )
  })
}
// A reply like “let your wrists relax” might never name the piano that inspired it.
// Retain the topic of the evidence as well as the words that were actually spoken.
const themes = [
  ['休息', /累|休息|放松|歇一|歇会|别硬撑|疲惫|喘口气|缓一缓|伸个懒腰|歇歇/],
  ['安慰', /失落|难过|心疼|不开心|抱抱|烦心|低落|焦虑|紧张/],
  [
    '鼓励',
    /辛苦|努力|坚持|进步|真棒|很棒|庆祝|做到了|有成就感|鼓.{0,2}掌|厉害|点赞|值得骄傲|真了不起/,
  ],
  ['音乐', /钢琴|练琴|琴键|琴声|练习曲|弹奏|弹完|音符|曲子|音乐|吉他|听歌|唱歌/],
  ['天空', /星光|星空|星星|银河|月亮|月光|夜空|彩霞|天空/],
  ['天气', /下雨|阴天|多云|晴天|雷雨|气温|天气|下雪/],
  ['喝水', /水杯|补水|喝口水|喝点水|喝几口水/],
]
function subjects(text) {
  return [
    ...new Set([
      ...topicsFor(text),
      ...themes.filter(([, match]) => match.test(text)).map(([key]) => key),
    ]),
  ]
}
const ideas = [
  '从一件平凡小事做有趣的联想',
  '一起想象一个小场景',
  '分享一个轻松而可靠的自然小知识',
  '聊聊这个时段适合的小乐趣',
  '来一点有趣的二选一',
  '用一句小小的感叹陪伴，不问问题',
]
const weatherWords =
  /天气|气温|温度|下雨|下雪|晴天|阴天|多云|雨天|雷阵雨|阳光明媚|外面.{0,6}[冷热]|[零一二三四五六七八九十\d]+度/
// Only extract style descriptors. Biography, names and raw persona text are not
// sent by an unsolicited background request, even if they appear in the persona.
function styleCues(soul) {
  const source = typeof soul?.seed?.persona === 'string' ? soul.seed.persona : ''
  return [
    ...new Set(
      source.match(
        /温柔|活泼|俏皮|沉稳|简洁|幽默|轻松|直接|细腻|安静|体贴|好奇|可爱|克制|自然|真诚|调皮|耐心|元气|温暖|理性|冷静|软萌/g,
      ) || [],
    ),
  ]
    .filter((word) => !source.includes('不' + word) && !source.includes('不要' + word))
    .slice(0, 6)
}

// Resolve a small set of unambiguous local time hints. Never turn a vague
// plan into an appointment or assume that the event took place.
export function pendingPlan(stories, recent, now) {
  for (const row of stories) {
    const words = row.words
    if (
      !suitable(words, validEvent) ||
      !/(我|咱们)/.test(words) ||
      !/(打算|准备|计划|约了|要去|有个|有一场|要参加|去参加|要练)/.test(words) ||
      /取消|不去|不想|不打算|没打算|已经|改期|下周|后天|昨天|保密|别问|不提|不用问|[?？]/.test(
        words,
      )
    )
      continue
    const part = words.match(/(?:明天|今天|今晚|明晚)?(早上|上午|中午|下午|晚上|今晚|明晚)/)?.[1]
    const end = { 早上: 11, 上午: 12, 中午: 14, 下午: 18, 晚上: 21, 今晚: 21, 明晚: 21 }[part]
    if (!end || /\d{1,2}[:：点]|[一二三四五六七八九十]点/.test(words)) continue
    const due = new Date(row.time)
    if (/明天|明晚/.test(words)) due.setDate(due.getDate() + 1)
    due.setHours(end, 0, 0, 0)
    const key = checksum('plan|' + row.time + '|' + words)
    const deadline = due.getTime()
    if (
      row.time >= deadline ||
      now < deadline ||
      now - deadline > 12 * 3600000 ||
      recent.some((r) => r.followUp === key)
    )
      continue
    if (
      stories.some(
        (s) =>
          s.time > row.time &&
          /完成|结束|取消|改期|没去|回来|不去|算了|不聊|别问|延期|顺利|成功|失败/.test(s.words),
      )
    )
      continue
    return { key, row }
  }
}

export function startTopic(peer, state, recent, weather, choose = randomInt) {
  const now = state.last
  const other = guestSession(peer.dialogue?.record?.uid)
  const soul = !other && peer.soul?.enabled() ? peer.soul.state() : null
  const rows = soul?.active || []
  const { recent: stories, interests, feelings, active } = cues(rows, validEvent, now)
  const shared =
    soul && peer.soul.root
      ? new GroupMemory(peer.soul.root, validEvent).ownerExcerpt(now)
      : undefined
  const current = feelings.at(-1)
  const previous = recent.slice(-4)
  const avoid = new Set(previous.flatMap((r) => [...subjects(r.text), ...(r.subjects || [])]))
  const usedRecently = (words) => subjects(words).some((t) => avoid.has(t))
  const memorySeen = (time) => recent.some((r) => r.retry || r.time >= time)
  const fresh = stories.find(
    (r) =>
      r.time === current?.time &&
      !memorySeen(r.time) &&
      now - r.time < 4 * 3600000 &&
      !usedRecently(r.words) &&
      (weather || !weatherWords.test(r.words)),
  )
  const emotion =
    current && now - current.time < 4 * 3600000 && !memorySeen(current.time)
      ? moods[current.mood]
      : undefined
  const subdued = emotion && ['tired', 'sad', 'anxious'].includes(current.mood)
  const used = new Set(recent.slice(-5).map((r) => r.topic))
  const candidates = []
  const add = (mode, key, detail, weight = 1) => {
    const topic = checksum(mode + '|' + key)
    if (!used.has(topic)) for (let i = 0; i < weight; i++) candidates.push({ mode, topic, detail })
  }
  for (const idea of ideas) add(idea, idea)
  for (const r of stories) {
    if (
      (!weather && weatherWords.test(r.words)) ||
      usedRecently(r.words) ||
      r.topics.some((t) => avoid.has(t)) ||
      (!emotion && r.emotional && memorySeen(r.time))
    )
      continue
    add('自然延续一个有意思的细节，不重述整件事', r.words, r, 3)
  }
  for (const t of [...interests, ...familiar(rows, now)]) {
    if (
      !usedRecently(t) &&
      !['天气', '称呼', '表情', '自我介绍', '性格', '取名', '生日', '心情'].includes(t)
    )
      add('围绕这个话题展开一个新角度，不假定对方一定喜欢', t, t, 2)
  }
  if (weather && !avoid.has('天气')) add('结合实况随口聊一件小事', 'weather', weather, 4)
  if (emotion) add('轻轻接住对方前面表达的感受，不断言现在的心情', emotion, emotion, 6)
  // Prefer a fresh, emotionally relevant cue. After it has been used, vary the subject.
  const plan =
    !subdued &&
    !recent.some((r) => r.retry) &&
    pendingPlan(
      stories.filter((r) => weather || !weatherWords.test(r.words)),
      recent,
      now,
    )
  const chosen = plan
    ? {
        mode: '这个时段已经过去，轻轻问一句先前的计划有没有变化。不假定对方已经参加或完成，也不打听隐私。',
        topic: plan.key,
        detail: plan.row,
        followUp: plan.key,
      }
    : fresh && emotion
      ? {
          mode: '顺着最近的感受和细节自然聊一句，不揣测新的经历',
          topic: checksum('recent|' + fresh.words),
          detail: fresh,
        }
      : subdued
        ? {
            mode: '安静陪伴，只回应前面的感受，不另起话题，不提建议或追问',
            topic: checksum('quiet|' + emotion),
            detail: emotion,
          }
        : candidates[choose(candidates.length)]
  const last =
    shared &&
    (!emotion ||
      (fresh && subjects(fresh.words).some((t) => subjects(shared.words).includes(t)))) &&
    !memorySeen(shared.time) &&
    !usedRecently(shared.words) &&
    suitable(shared.words, validEvent) &&
    (weather || !weatherWords.test(shared.words))
      ? shared
      : undefined
  const characterModel = peer.character?.model
  const supported = [
    ...new Set([
      ...[...expressionTags(characterModel).values()].flat(),
      ...motionTags(characterModel),
    ]),
  ]
  const prior = recent.at(-1)
  const tone = subdued
    ? '轻柔陪伴'
    : emotion
      ? '分享喜悦或好奇'
      : prior?.tone && now - prior.time < 90 * 60000
        ? prior.tone
        : new Date(now).getHours() >= 20
          ? '放轻声音，简短温和'
          : choose(2)
            ? '活泼好奇'
            : '轻松平和'
  const data = {
    开口判断: '缺少合适内容时只返回 SILENT，不要为了问候而提问。',
    问候方式: state.daily ? '每日约定时段' : '对话间隙，没必要开口就保持安静',
    交流风格: styleCues(soul),
    桌宠语气: tone,
    交流范围: other ? '公共闲聊，不使用私人称呼、记忆或地点' : '只使用给出的非敏感线索',
    对话节奏: state.brief
      ? '只说一句，不超过30字，不追问'
      : state.slow
        ? '对方上次回应较晚，尽量不追问'
        : '自然交流，不要求回答',
    时间: new Date(now).toLocaleString('zh-CN', {
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
    设备活动:
      peer.lease?.activity === 'active'
        ? '刚有键鼠活动，尽量简短'
        : peer.lease?.activity === 'resting'
          ? '已有一阵没有键鼠活动'
          : '未知',
    对话空闲分钟: Math.floor((now - peer.idleSince) / 60000),
    稳定习惯: [
      ...active.filter((habit) => {
        if (subdued && habit !== habits.comfort) return false
        if (habit === habits.celebrate)
          return ['proud', 'joy'].includes(current?.mood) && emotion && !avoid.has('鼓励')
        if (habit === habits.comfort)
          return (
            ['tired', 'sad', 'anxious'].includes(current?.mood) && emotion && !avoid.has('休息')
          )
        return true
      }),
      ...(soul?.style.active || []).filter((t) => t.key !== 'address').map((t) => t.text),
    ],
    最近对话: last
      ? {
          date: last.date,
          words: last.words,
          reply: last.reply && suitable(last.reply, validEvent) ? last.reply : undefined,
        }
      : undefined,
    当时情绪: emotion,
    实况: subdued || avoid.has('天气') ? undefined : weather,
    切入点: chosen.mode,
    灵感:
      !chosen.detail && !last && !emotion
        ? [
            '海洋生物',
            '童年游戏',
            '果香',
            '想象中的旅行',
            '夜行动物',
            '纸飞机',
            '画一张小画',
            '有趣的植物',
            '食物的口感',
            '颜色搭配',
            '书里的世界',
            '可爱的小动物',
          ][choose(12)]
        : undefined,
    线索: chosen.detail?.words
      ? { date: chosen.detail.date, kind: chosen.detail.kind, words: chosen.detail.words }
      : chosen.detail,
    表情标签: supported,
    避免重复: [...avoid, ...previous.filter((r) => r.retry).map((r) => r.text)],
  }
  const evidence = [
    chosen.detail?.words,
    ...(chosen.detail?.topics || []),
    typeof chosen.detail === 'string' ? chosen.detail : '',
    last?.words,
    emotion,
  ].filter(Boolean)
  return {
    topic: chosen.topic,
    data,
    followUp: chosen.followUp,
    tone,
    sourceTopics: evidence.flatMap(subjects),
  }
}
export class Initiative {
  constructor(root, ask, weather = new Weather()) {
    this.root = root
    this.ask = ask
    this.weather = weather
  }
  async compose(peer, state, history, signal, charge = () => true) {
    peer.refreshCharacter?.()
    const other = guestSession(peer.dialogue?.record?.uid)
    const city = other ? '' : weatherCity(this.root)
    const weather = city
      ? await this.weather.current(city, signal).catch(() => undefined)
      : undefined
    signal.throwIfAborted()
    const recent = history.filter((v) => v && suitable(v.text, validEvent))
    const tried = [...recent]
    for (let retry = 0; retry < 2; retry++) {
      const { topic, data, sourceTopics, followUp, tone } = startTopic(peer, state, tried, weather)
      if (retry) data.替换要求 = '与上一次的内容、句式和主题都不同'
      if (data.避免重复.length)
        data.避重要求 = '不要再聊避免重复列表中的任何主题，包括用不同措辞表达相同的关心。'
      signal.throwIfAborted()
      if (!charge()) return { exhausted: true }
      const result = await this.ask('greeting', data, signal)
      signal.throwIfAborted()
      if (!other && city !== weatherCity(this.root)) return
      const raw = result.trim().replace(/^[“"]|[”"]$/gu, '')
      const text = presentation(raw, peer.character?.model).text
      if (/^SILENT[。.!！]?$/iu.test(text.trim())) return { silent: true }
      if (
        /SILENT/iu.test(raw) ||
        raw.length > 155 ||
        text.length > (state.brief ? 30 : 90) ||
        (state.brief && /[?？]/.test(text)) ||
        !suitable(text, validEvent) ||
        /上次聊到过|今天还想接着聊吗|要不要一起放松一下|[\[\]【】]|^好的[,，]|我看到你|我看见你|你正在/.test(
          text,
        ) ||
        (!data.实况 && weatherWords.test(text))
      )
        continue
      const topics = subjects(text)
      if (
        !duplicate(text, recent) &&
        !recent
          .slice(-4)
          .some((r) => topics.some((t) => subjects(r.text).includes(t) || r.subjects?.includes(t)))
      )
        return {
          text,
          raw,
          topic,
          followUp,
          tone,
          subjects: [...new Set([...topics, ...sourceTopics])],
        }
      tried.push({ text, topic, retry: true })
    }
  }
}
