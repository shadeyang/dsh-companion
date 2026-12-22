// Speech-only hints. MeloTTS accepts text, not pinyin or SSML. Use one
// unambiguous syllable with the same tone per source character, so cue offsets,
// playback spans and the model's length limit are unchanged.
import { segment } from 'pinyin-pro'

const words = new Intl.Segmenter('zh-CN', { granularity: 'word' })
const hints = {
  行: { hang2: '航' },
  长: { chang2: '常' },
  重: { chong2: '崇' },
  乐: { yue4: '月' },
  还: { huan2: '环' },
  调: { tiao2: '条' },
  弹: { tan2: '谈' },
  觉: { jiao4: '叫' },
  角: { jue2: '绝' },
  差: { chai1: '拆', cha1: '插' },
  数: { shu3: '鼠' },
  量: { liang2: '梁' },
  模: { mu2: '木' },
  率: { shuai4: '帅' },
  藏: { zang4: '葬' },
  处: { chu3: '楚' },
  薄: { bo2: '博' },
  应: { ying4: '硬' },
  转: { zhuan4: '撰' },
  兴: { xing4: '姓' },
  教: { jiao1: '交' },
}
const targets = new RegExp('[' + Object.keys(hints).join('') + ']')

// Well-covered phrases in the bundled MeloTTS vocabulary. Keep native
// segmentation and tones intact instead of respelling every known word.
const nativeWords = new Set(
  '处理 处于 处置 处方 高兴 出差 差异 差距 响应 应用 转动 睡觉 角色 兴奋 率领 测量 薄弱 模样 西藏'.split(
    ' ',
  ),
)

// Reject single-character defaults and matches that cross a word boundary
// (e.g. 在行 inside 在行走). The local synthesizer keeps its own fallback.
function dictionary(text, out) {
  const boundaries = new Set([text.length])
  for (const word of words.segment(text)) boundaries.add(word.index)
  let at = 0
  for (const { origin, result } of segment(text, { toneType: 'num', toneSandhi: false })) {
    const start = at
    at += origin.length
    if (origin.length < 2 || !boundaries.has(start) || !boundaries.has(at)) continue
    if (nativeWords.has(origin) || !targets.test(origin) || text.slice(start, at) !== origin)
      continue
    const syllables = result.match(/[a-zü]+[0-5]/gu)
    if (syllables?.length !== origin.length) continue
    for (let i = 0; i < origin.length; i++) {
      const hint = hints[origin[i]]?.[syllables[i]]
      if (hint) out[start + i] = hint
    }
  }
}

// Resolve against the original text, never against an earlier substitution.
// Natural voices retain semantic context except for ambiguous adjustment verbs.
function contextual(char, left, right, natural) {
  if (char === '调') {
    // Protect 调用 even when the previous word is 重新. Preserve words whose
    // established pronunciation the engine handles well (调整, 空调, 语调).
    if (natural && left.endsWith('重')) return char
    if (/^[用度动取研查拨配任离换转遣岗入出往走令集运阅派]/.test(right)) return char
    if (/^[整试节和音色味教理皮准解制]/.test(right)) return char
    if (/(?:语音|声音|录音|低音|高音|音色)$/.test(left) && /^[大小高低快慢成到回好]/.test(right))
      return '条'
    if (/[强音声语腔格低高色曲论步单基变跑民情回空升降]$/.test(left)) return char
    if (
      /(?:重新|再|怎么|帮我|手动|微|细|重|需要|可以|得|去|来|想|要|能|好好|调一)$/.test(left) ||
      /^(?:一调|一下|一点|一遍|个音|大|小|高|低|快|慢|亮|暗|好|成|到|为|回|参数|音量|音色|语速|速度|大小|位置)/.test(
        right,
      )
    )
      return '条'
  }
  if (natural) return
  switch (char) {
    case '重':
      if (/^(?:[新复庆启播量点心要视力度大型任病伤金]|装部队)/.test(right)) return char
      if (/[严体负尊看注慎沉稳侧着权承]$/.test(left)) return char
      if (
        /^(?:[试置做写连跑建绘排发放读构算开登传编设选刷签来调]|命名|装(?:系统|软件|应用|程序|一下|一遍|这个|桌宠))/.test(
          right,
        )
      )
        return '崇'
      break
    case '行':
      if (/单$/.test(left) && /^道/.test(right)) return char
      if (
        /(?:同|随)$/.test(left) &&
        /^(?:去|回|前往|前进|出发|前来|的人|的朋友|的伙伴)/.test(right)
      )
        return '形'
      if (/[执运进通履出步可旅飞先发推实例举]$/.test(left)) return char
      if (
        /(?:[银分支换单多隔每]|命令|第[一二三四五六七八九十百零千两\d]+)$/.test(left) ||
        /^(?:长|业|列|号|距|首|尾|数|内代码)/.test(right)
      )
        return '航'
      if (
        /[上下这那首尾一二两三四五六七八九十几\d]$/.test(left) &&
        /^(?:代码|文本|文字|字|字幕|输出|输入|内容|数据|日志|显示|命令|空白|为空|开始|结束)/.test(
          right,
        )
      )
        return '航'
      break
    case '长':
      if (/^(?:辈|者|进|胖)/.test(right)) return char
      if (
        /^(?:时间|按|任务|句|文本|回复|对话|链接|列表|距离|消息|视频|文档|语音|文件名)/.test(
          right,
        ) ||
        /(?:运行|执行|时|时间)$/.test(left)
      )
        return '常'
      if (/^(?:大|高|成|肉|牙|出|得|着|相)/.test(right) && !/^大(?:衣|桥)/.test(right)) return char
      if (/[校家队组师院局成增生部首市县店站班科团兄行董事馆]$/.test(left)) return char
      if (
        /^(?:期|度|短|发|篇|达|久|途|城|江|安|沙|大衣|大桥|方形|一点|一些|长的)/.test(right) ||
        /(?:太|很|较|更|最|多|过|超|偏|延|漫|擅|这么|那么|有点|长)$/.test(left)
      )
        return '常'
      break
    case '还':
      if (/^(?:钱|款|债|贷|清欠款|清贷款|书给)/.test(right)) return '环'
      if (/[归偿返退交奉]$/.test(left)) return '环'
      if (/^(?:是|有|能|没|要|会|好|得|想|可以)/.test(right)) return char
      break
    case '弹':
      if (/^(?:窗|出|起|回|开|奏|钢琴|吉他|琴|一下)/.test(right)) return '谈'
      if (/^(?:幕|药|夹|道|头)/.test(right)) return char
      break
    case '乐':
      if (/[快欢玩取可娱喜]$/.test(left)) return char
      if (/(?:音|声|器|民|弦|交响|奏)$/.test(left) || /^[器谱曲章团队手理坛]/.test(right))
        return '月'
      break
  }
}

export function pronounce(text, voice = 'melo') {
  const natural = voice !== 'melo'
  if (natural ? !text.includes('调') : !targets.test(text)) return text
  const out = text.split('')
  if (!natural) dictionary(text, out)
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (!Object.hasOwn(hints, char)) continue
    const left = text.slice(Math.max(0, i - 6), i)
    const right = text.slice(i + 1, i + 7)
    out[i] = contextual(char, left, right, natural) ?? out[i]
  }
  return out.join('')
}

// Keep adjacent Chinese context together at a length-based stream break.
// Move the break earlier instead of waiting for more model tokens. Explicit
// punctuation, non-Han tokens and code are handled by the stream parser.
export function speechBreak(text, cut) {
  if (!/[\u3400-\u9fff]/u.test(text[cut - 1]) || !/[\u3400-\u9fff]/u.test(text[cut])) return cut
  const run = text.slice(Math.max(0, cut - 12), cut).match(/[\u3400-\u9fff]+$/u)[0]
  const start = cut - run.length
  const context = run + text.slice(cut, cut + 6)
  const nearby = text.slice(cut - 3, cut + 1)
  // Do not strand the prefix of a multi-character command (命令行).
  const protect = targets.test(nearby) || /(?:命令|第[一二三四五六七八九十])$/.test(nearby)
  const boundary = protect ? Math.max(0, run.length - 4) : run.length
  const word = words.segment(context).containing(boundary)
  const candidate = start + (word?.index ?? boundary)
  // Preserve the preceding year/unit through numeric normalization.
  if (/[0-9０-９]/.test(text[candidate - 1]) && /[年月日号时点分秒]/.test(text[candidate]))
    return Math.min(cut, candidate + 1)
  return candidate
}
