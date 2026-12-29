import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

// Keep prompts scoped to the exact pet that submitted the turn (several clients can coexist).
export const turnCharacters = new WeakMap()

export function activeCharacter(root) {
  try {
    const { name } = JSON.parse(readFileSync(join(root, 'run/active-pet.json'), 'utf8'))
    return typeof name === 'string' ? name : ''
  } catch {
    return ''
  }
}

export function rememberCharacter(root, name) {
  const file = join(root, 'run/active-pet.json')
  // The character manager and the service can both save during a switch.
  const temp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify({ name }), { mode: 0o600 })
  renameSync(temp, file)
}

const tagPattern = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,62}$/u
// Stock sample models name their expressions exp_01 or F01; those carry no
// meaning for a conversation, so their shipped emotion aliases are shown.
const genericName = /^(?:exp(?:ression)?|motion|pose|m|e|f)?[_-]?\d+$/i

// Every expression the character actually has becomes one chat tag. A generic
// expression name falls back to the aliases the character ships with for that
// same expression index.
export function expressionTags(model) {
  const map = model?.emotionMap || {}
  const expressions = Array.isArray(model?.expressions)
    ? model.expressions.map((name) => String(name ?? '').trim())
    : []
  const groups = new Map()
  const add = (index, tag) => {
    if (!groups.has(index)) groups.set(index, [])
    groups.get(index).push(tag)
  }
  if (expressions.length) {
    const names = new Set(expressions.map((name) => name.toLowerCase()))
    const aliases = new Map()
    for (const [key, index] of Object.entries(map)) {
      if (!Number.isInteger(index) || index < 0) continue
      if (!tagPattern.test(key) || names.has(key) || genericName.test(key)) continue
      if (!aliases.has(index)) aliases.set(index, [])
      aliases.get(index).push(key)
    }
    expressions.forEach((name, index) => {
      const key = name.toLowerCase()
      if (!name || !tagPattern.test(key)) return
      if (!genericName.test(key)) groups.set(index, [name])
      else if (aliases.has(index)) for (const alias of aliases.get(index)) add(index, alias)
    })
  } else {
    for (const [key, index] of Object.entries(map)) {
      if (!Number.isInteger(index) || index < 0 || !tagPattern.test(key)) continue
      add(index, key)
    }
  }
  return groups
}

function guideExample(groups) {
  const entries = [...groups.entries()].map(([index, tags]) => ({
    index,
    label: '[' + tags[0] + ']',
    text: tags.join(' ').toLowerCase(),
  }))
  const worry = /fear|nervous|worried|anxious|sad|cry|tear|难过|伤心|害怕|紧张|担心|哭|泪/
  const surprise = /surprise|shock|amazed|惊讶|吃惊|惊喜|星星眼/
  const relief = /love|joy|smile|laugh|happy|relax|calm|安心|释然|开心|高兴|爱心|笑/
  const used = new Set()
  const take = (pattern) => {
    const hit = entries.find((item) => !used.has(item.index) && pattern.test(item.text))
    if (hit) used.add(hit.index)
    return hit
  }
  const first = take(worry)
  const middle = take(surprise)
  const last = take(relief)
  if (!first || !middle || !last) return ''
  return (
    '例如「' +
    first.label +
    '刚才还替你捏了把汗，' +
    middle.label +
    '没想到你一次就过了！' +
    last.label +
    '这下可以安心休息了。」只参考标签的位置，不复用例句。'
  )
}

export function motionTags(model) {
  const names = model?.interaction ? Object.keys(model.interaction.actions) : Array.isArray(model?.motions) ? model.motions : []
  const out = []
  const seen = new Set()
  for (const raw of names) {
    const name = String(raw ?? '').trim()
    const key = name.toLowerCase()
    if (!name || !tagPattern.test(key) || seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

export function expressionGuide(model) {
  const groups = expressionTags(model)
  const motions = motionTags(model)
  if (!groups.size && !motions.length) return ''
  const labels = [...groups.values()]
    .map((tags) => tags.map((tag) => '[' + tag + ']').join('/'))
    .join('、')
  const purposes = { NodYes: '确认', ShakeNo: '否认', HeadTilt: '疑惑', BowThanks: '致谢', WaveHello: '问候', WaveGoodbye: '告别' }
  const nod = motions.find(tag => model.interaction?.actions[tag]?.kind === 'NodYes')
  const smile = [...groups.values()].flat().find(tag => /^(joy|smile|happy|微笑|开心)$/i.test(tag))
  const example = nod && smile ? '例如「[' + smile + '][' + nod + ']好，就这么定。」' : ''
  const intro =
    (groups.size
      ? '当前角色可用表情为 ' + labels + '。斜线分隔的是同一表情的别名。'
      : '') +
    (motions.length
      ? '角色动作有 ' +
        motions.map((tag) => '[' + tag + ']' + (purposes[model.interaction?.actions[tag]?.kind] || '')).join('、') +
        '。动作标签紧贴对应短语前，可和表情标签相邻同时使用，顺序不限。根据说话意图自然选择，不限制次数，不按句数安排。同一意思让动作自然完成，后面再次表达时可以重复。普通叙述、引用和讨论动作名称时无需动作。' + example
      : '')
  return (
    intro +
    (groups.size
      ? '同一位置最多一个表情和一个动作，一轮回复的标签数量没有上限。忽略旧角色的标签和个性设定里的固定表情。不使用文字表情符号的偏好不影响角色动作。' +
        '这些标签就是角色自带的表情名，按当前语气和场景选贴切的。先辨认每个意思的情绪，每次情绪转折都在对应短语前插入标签，不能只在开头标一次就沿用整段。比如先担忧、再意外、最后释然，应分别在这三处选贴切的标签。由安慰转到分析时可回到平静，解决问题后再随语境表达欣慰。标签可以放在句首、句中或结尾处，紧靠要表达的那几个字之前。有真实的情绪转折时，等前面的意思说完整，再在新感受开始的地方换表情。语气相近的几句保持同一情绪，不为了展示表情制造反转。安慰时给对方留点余地，不急着转为欢快。' +
        guideExample(groups) +
        '短句和语气稳定的内容自然延续，平静办事用中性表情。配饰或趣味类表情只在语境自然时点缀，不要硬塞。不按句数轮换、不逐句重复。不在代码、网址、引用原文中插入标签。不要念标签或写舞台说明。不要编造标签。'
      : '不在代码、网址、引用原文中插入标签。不要念标签或写舞台说明。不要编造标签。')
  )
}

export function createExpressionGuide(root) {
  const guides = () => {
    let models = []
    try {
      const local = join(root, 'run/model_dict.json')
      models = JSON.parse(readFileSync(local, 'utf8'))
    } catch {
      /* Tests and text-only deployments have no characters. */
    }
    return new Map(models.map((m) => [m.name, expressionGuide(m)]))
  }
  return (session) => {
    const name = turnCharacters.get(session) || activeCharacter(root)
    const map = guides()
    return map.get(name || 'mianyin') ?? map.get('Mao') ?? ''
  }
}
