// Indexes belong to one Live2D model. Accessories and toggles aren't moods.
const choices = {
  delight: 'stars excited joy happy smile laugh',
  amused: 'laugh joy smile happy smirk',
  warmth: 'love smile joy happy',
  shy: 'shy bashful embarrassed smile joy',
  surprise: 'surprise surprised shock amazed',
  sympathy: 'sadness sad tears cry',
  hurt: 'cry tears sadness sad',
  anxious: 'fear nervous scared worried sadness',
  angry: 'anger angry annoyed',
  calm: 'neutral normal',
}

function tone(text) {
  const clean = text
    .replace(/不开心|不高兴|没能通过|没被录取|不太开心/g, '难过')
    .replace(/```[\s\S]*?```|`[^`]*`|https?:\/\/\S+/g, '')
    .replace(
      /(?:别再?|不要|不用|不必|没那么|并不|不再|没有|不)(?:高兴|开心|难过|伤心|紧张|生气|担心|焦虑|害怕|哭|激动|好笑|喜欢你|爱你|想你|成功了)/g,
      '',
    )
  // The last change of mood matters more than a recap at the beginning.
  for (const s of clean.split(/[，。！？；,!?\n]|不过|但是|结果|原来|现在/).reverse()) {
    if (
      /好难受|没过|没通过|落选|失落|委屈|难过|沮丧|失望|失眠|辛苦了|疲惫|好累|心疼|抱抱|陪陪我|陪我一会|撑不住|好烦|心情不好|好孤单|被拒绝|糟糕|搞砸/.test(
        s,
      )
    )
      return 'sympathy'
    if (/\b(?:heartbroken|devastated|sad|exhausted|lonely)\b/i.test(s)) return 'sympathy'
    if (/\b(?:congratulations|congrats|hooray|we did it|got the job)\b/i.test(s)) return 'delight'
    if (/去世|离世|泪目|哭了|想哭|心碎/.test(s)) return 'hurt'
    if (/好气|气死|太过分|生气|愤怒|气人/.test(s)) return 'angry'
    if (/害怕|紧张|担心|忐忑|焦虑|不安|吓了我一跳|捏了把汗|心都提起来/.test(s)) return 'anxious'
    if (
      /录取了|通过了|成功了|做到了|太厉害了|太好了|太棒|恭喜|真棒|好消息|开心|高兴|好耶|好厉害|庆祝|惊喜|太赞|好兴奋/.test(
        s,
      )
    )
      return 'delight'
    if (/哈哈|笑死|逗死|笑出|好笑|嘿嘿/.test(s)) return 'amused'
    if (/没想到|居然|竟然|天哪|真的吗|真的假的|哇|咦|难以置信|怎么会这样/.test(s)) return 'surprise'
    if (/害羞|脸红|不好意思啦/.test(s)) return 'shy'
    if (
      /想你|喜欢你|爱你|谢谢|早安|晚安|你好|早上好|晚上好|欢迎回来|放心了|松了(?:一大|一)?口气|好多了|安心了|踏实了|还好有你|我陪着你|我在这儿陪你|慢慢来/.test(
        s,
      )
    )
      return 'warmth'
    if (/说正事|回到正题|具体步骤|检查报告|运行情况|执行完成/.test(s)) return 'calm'
  }
}

// An audio clip can span several clauses. Keep one synthesis request and mark
// the offsets where the actor changes expression inside that clip.
export function reactionsForSpeech(react, { text, expressions }) {
  if (!text || /[`\[\]]|https?:\/\//i.test(text)) {
    return { start: react({ text, expressions }), changes: [] }
  }
  const clauses = text.split(
    /(?<=[，；！。？…])|(?=但是|可是|没想到|没曾想|谁知道|没料到|幸好|好在|结果却|不过现在|后来才)/u,
  )
  let start = [],
    offset = 0,
    first = true
  const changes = []
  for (const clause of clauses) {
    if (/[\p{L}\p{N}]/u.test(clause)) {
      const chosen = react({ text: clause, expressions: first ? expressions : [] })
      if (first) start = chosen
      else if (chosen.length) changes.push({ offset, expression: chosen.at(-1) })
      first = false
    }
    offset += clause.length
  }
  if (first) start = react({ text, expressions })
  return { start, changes }
}

export function director(model, { input = '', previous = [], proactive = false } = {}) {
  const map = model?.emotionMap || {}
  const index = (mood) =>
    choices[mood]
      ?.split(' ')
      .map((k) => map[k])
      .find((i) => Number.isInteger(i) && i >= 0)
  const followUp =
    /^(?:嗯+|是啊|是的|对啊?|然后呢|还是这样|我也是|继续|后来呢)[呀啊吧呢…。，！ ？?]*$/.test(
      input.trim(),
    )
  const context =
    tone(input.slice(-600)) ||
    (followUp &&
      previous
        .slice(-4)
        .reverse()
        .map((m) => tone(m.content || ''))
        .find(Boolean))
  const supported = new Set(Object.values(map).filter((i) => Number.isInteger(i) && i >= 0))
  const cheerful = new Set(
    ['joy', 'love', 'laugh', 'stars', 'happy', 'smile', 'excited'].map((k) => map[k]),
  )
  let first = true
  let last
  return ({ text, expressions }) => {
    const explicit = expressions.filter((i) => supported.has(i))
    const mood = tone(text)
    // Some personas prefix every answer with a smile, even during a loss.
    // Keep deliberate changes of tone, but suppress a conflicting stock greeting.
    if (
      first &&
      ['sympathy', 'hurt'].includes(context) &&
      (!mood || ['sympathy', 'hurt', 'warmth'].includes(mood)) &&
      explicit.length &&
      cheerful.has(explicit.at(-1))
    ) {
      const supportive = index(context) ?? index('calm')
      if (supportive !== undefined) explicit.splice(0, explicit.length, supportive)
    }
    if (explicit.length) {
      first = false
      last = explicit.at(-1)
      return explicit
    }
    if (!/[\p{L}\p{N}]/u.test(text)) return []
    const inferred = first && context && (!mood || mood === 'warmth') ? context : mood
    const choice = index(
      inferred || (first && proactive ? 'warmth' : first && input ? 'calm' : undefined),
    )
    first = false
    if (choice === undefined || choice === last) return []
    last = choice
    return [choice]
  }
}
