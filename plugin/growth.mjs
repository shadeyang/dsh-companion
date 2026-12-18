// Only fixed vocabulary can affect style. No generated prompt is ever saved.
export const styles = [
  [
    'tone',
    'friend',
    /像朋友|朋友一样|随意一?点|自然一点|像平时聊天|别.{0,3}正式|别.{0,3}客套/,
    '像朋友一样自然交谈，少用客套话',
  ],
  ['tone', 'plain', /直接一?点|别绕弯|直说|不用客气|不要绕弯/, '直说重点，少铺垫'],
  [
    'explain',
    'example',
    /多举例|举个例子|加个例子|结合例子|给.{0,2}例子/,
    '解释复杂问题时配一个简短例子',
  ],
  ['explain', 'steps', /分步|分步骤|一步一步|分点讲|分条说/, '解释操作时分成简短步骤'],
  ['explain', 'simple', /通俗|说人话|少用术语|别用术语|浅显|听不懂/, '用通俗的词解释，少用术语'],
  ['empathy', 'encourage', /多鼓励|鼓励我|多肯定|多夸我/, '遇到挫折时给出具体的鼓励'],
  ['empathy', 'neutral', /别夸|别哄|少夸|不要奉承|别吹捧/, '客观回应，不刻意夸奖'],
]
export const styleSignals =
  /像朋友|举例|例子|分步|一步一步|通俗|说人话|术语|听不懂|多鼓励|鼓励我|别夸|别哄|多夸我|不要奉承|别吹捧|太正式|别绕弯|直接一点/
const supported = new Set([
  'length',
  'tone',
  'emoji',
  'care',
  'question',
  'order',
  'explain',
  'empathy',
])
export function reinforce(raw, rows, origin, now) {
  // Affirm only the most recent piece of feedback in this conversation.
  if (
    !/^(?:嗯|对|很好|好|就这样|不错|可以|暖暖|，|,| )*(?:以后就这样|以后都这样|这样就很好|这样就好|这样说很好|这样挺好|保持这个风格|就按这个风格|我喜欢这样的回答)[！!。~～ ]*$/.test(
      raw,
    )
  )
    return
  const last = rows.findLast((row) => row.origin === origin)
  if (!last?.traits?.length || now < last.time || now - last.time > 900000) return
  const traits = last.traits
    .filter((t) => supported.has(t.key) && !t.certain)
    .map((t) => ({ ...t, certain: true }))
  if (traits.length) return { text: '', traits }
}
// Derive interests from distinct sessions, never from replays of the same turn.
// These are suggestions for conversation, not assertions about the user.
export function familiar(rows, now = Date.now()) {
  const groups = new Map()
  for (const row of rows) {
    if (row.kind !== 'topic' || row.time > now || now - row.time > 90 * 86400000) continue
    for (const topic of row.topics) {
      const g = groups.get(topic) || { topic, seen: new Set(), weight: 0 }
      if (!g.seen.has(row.origin)) {
        g.seen.add(row.origin)
        g.weight += Math.pow(0.5, (now - row.time) / (30 * 86400000))
      }
      groups.set(topic, g)
    }
  }
  return Array.from(groups.values())
    .filter((x) => x.seen.size >= 2 && x.weight >= 0.85)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4)
    .map((x) => x.topic)
}
