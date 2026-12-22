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
  return (
    '当前角色可用表情为 ' +
    labels +
    '。斜线分隔的是同一表情的别名。同一时刻用一个标签，一轮回复可以多次切换。忽略旧角色的标签和个性设定里的固定表情。不使用文字表情符号的偏好不影响角色动作。' +
    '表情跟着正在说的话走。标签可以放在句首、句中或结尾处，紧靠要表达的那几个字之前。有真实的情绪转折时，等前面的意思说完整，再在新感受开始的地方换表情。语气相近的几句保持同一情绪，不为了展示表情制造反转。安慰时给对方留点余地，不急着转为欢快。' +
    '短句和语气稳定的内容自然延续，平静办事用中性表情。不堆叠、不按句数轮换、不逐句重复。不在代码、网址、引用原文中插入标签。不要念标签或写舞台说明。不要编造标签或把配饰开关当成情绪。'
  )
}

export function createExpressionGuide(root) {
  let models = []
  try {
    const local = join(root, 'run/model_dict.json')
    models = JSON.parse(readFileSync(local, 'utf8'))
  } catch {
    /* Tests and text-only deployments have no characters. */
  }
  const guides = new Map(models.map((m) => [m.name, expressionGuide(m)]))
  return (session) => {
    let name = turnCharacters.get(session)
    if (!name) {
      try {
        name = JSON.parse(readFileSync(join(root, 'run/active-pet.json'), 'utf8')).name
      } catch {}
    }
    return guides.get(name || 'mianyin') ?? guides.get('Mao') ?? ''
  }
}
