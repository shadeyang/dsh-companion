import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Keep prompts scoped to the exact pet that submitted the turn (several clients can coexist).
export const turnCharacters = new WeakMap()

export function rememberCharacter(root, name) {
  const file = join(root, 'run/active-pet.json')
  writeFileSync(file + '.tmp', JSON.stringify({ name }), { mode: 0o600 })
  renameSync(file + '.tmp', file)
}

export function expressionGuide(model) {
  const groups = new Map()
  for (const [key, index] of Object.entries(model?.emotionMap || {})) {
    if (!/^[a-zA-Z_0-9-]{1,28}$/.test(key) || !Number.isInteger(index) || index < 0) continue
    if (!groups.has(index)) groups.set(index, [])
    groups.get(index).push('[' + key + ']')
  }
  if (!groups.size) return ''
  const labels = Array.from(groups.values(), (tags) => tags.join('/')).join('、')
  const map = model.emotionMap
  const arc = [
    ['fear', 'sadness', 'nervous'],
    ['surprise', 'surprised'],
    ['love', 'joy', 'smile'],
  ].map((keys) => keys.find((k) => Number.isInteger(map[k]) && map[k] >= 0))
  const example =
    arc.every(Boolean) && new Set(arc.map((k) => map[k])).size === 3
      ? '例如「[' +
        arc[0] +
        ']刚才还替你捏了把汗，[' +
        arc[1] +
        ']没想到你一次就过了！[' +
        arc[2] +
        ']这下可以安心休息了。」只参考标签的位置，不复用例句。'
      : ''
  return (
    '当前角色可用表情为 ' +
    labels +
    '。斜线分隔的是同一表情的别名。同一时刻用一个标签，一轮回复的标签数量没有上限。忽略旧角色的标签和个性设定里的固定表情。不使用文字表情符号的偏好不影响角色动作。' +
    '先辨认每个意思的情绪。每次情绪转折都在对应短语前插入该角色支持的标签，不能只在开头标一次就沿用整段。比如先担忧、再意外、最后释然，应分别在这三处选贴切的标签。由安慰转到分析时可回到平静，解决问题后再随语境表达欣慰。标签可以放在句首、句中或结尾处，紧靠要表达的那几个字之前。有真实的情绪转折时，等前面的意思说完整，再在新感受开始的地方换表情。语气相近的几句保持同一情绪，不为了展示表情制造反转。安慰时给对方留点余地，不急着转为欢快。' +
    example +
    '短句和语气稳定的内容自然延续，平静办事用中性表情。不堆叠、不按句数轮换、不逐句重复。不在代码、网址、引用原文中插入标签。不要念标签或写舞台说明。不要编造标签或把配饰开关当成情绪。'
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
    let name = turnCharacters.get(session)
    if (!name) {
      try {
        name = JSON.parse(readFileSync(join(root, 'run/active-pet.json'), 'utf8')).name
      } catch {}
    }
    const map = guides()
    return map.get(name || 'mianyin') ?? map.get('Mao') ?? ''
  }
}
