// Conversations are reduced locally. No free-form snippets from questions,
// tool messages or model outputs enter the topic index.
const vocabulary = [
  ['天气', '气温', '下雨', '下雪', '晴天', '天气预报'],
  ['日出'],
  ['晚霞', '日落'],
  ['星星', '星空'],
  ['月亮', '月光'],
  ['唱歌', '唱首歌', '唱一首', '歌唱'],
  ['音乐', '听歌', '歌曲', '歌单'],
  ['钢琴'],
  ['吉他'],
  ['电影', '影片', '看电影'],
  ['动画', '动漫'],
  ['追剧', '电视剧'],
  ['游戏', '打游戏'],
  ['小说'],
  ['读书', '阅读', '看书', '读过的书'],
  ['写作', '写文章'],
  ['诗歌', '写诗', '一首诗'],
  ['故事', '童话'],
  ['笑话'],
  ['绘画', '画画', '插画'],
  ['摄影', '拍照'],
  ['手工'],
  ['风筝'],
  ['旅行', '旅游', '旅行计划', '出游'],
  ['公园'],
  ['海边', '大海'],
  ['露营'],
  ['野餐'],
  ['爬山', '登山'],
  ['散步', '散散步'],
  ['跑步', '慢跑', '马拉松'],
  ['骑行', '骑车'],
  ['游泳'],
  ['运动', '健身', '锻炼'],
  ['羽毛球'],
  ['足球'],
  ['篮球'],
  ['花园', '花草', '种花', '养花', '园艺'],
  ['盆栽', '绿植', '植物', '多肉'],
  ['宠物', '养宠物'],
  ['小猫', '猫咪', '养猫', '我家猫'],
  ['小狗', '狗狗', '养狗', '我家狗'],
  ['小兔子', '兔兔'],
  ['早餐', '早饭'],
  ['午餐', '午饭'],
  ['晚餐', '晚饭'],
  ['做饭', '下厨', '烹饪'],
  ['甜点', '甜品', '蛋糕'],
  ['美食', '好吃的'],
  ['火锅'],
  ['水果'],
  ['奶茶'],
  ['咖啡'],
  ['喝茶', '茶叶', '品茶'],
  ['饮料', '饮品'],
  ['心情', '情绪', '喜怒哀乐'],
  ['表情', '微笑'],
  ['开心', '高兴', '快乐'],
  ['幸福'],
  ['睡觉', '睡眠', '入睡'],
  ['早安', '早上好'],
  ['晚安'],
  ['梦想', '愿望'],
  ['朋友', '友情'],
  ['陪伴', '陪着我'],
  ['纪念日'],
  ['生日'],
  ['节日'],
  ['礼物'],
  ['约定', '约好'],
  ['周末'],
  ['爱好', '兴趣'],
  ['颜色', '色彩'],
  ['学习', '复习', '考试'],
  ['自我介绍', '介绍自己'],
  ['性格', '个性'],
  ['称呼', '怎么叫我'],
  ['取名', '起名', '取名字', '改名'],
]
export function topicsFor(text) {
  return vocabulary
    .filter((words) => words.some((word) => text.includes(word)))
    .map((words) => words[0])
    .slice(0, 6)
}
export function questionMemory(raw) {
  if (
    !raw ||
    raw.length > 300 ||
    /\b(?:ignore|prompt|secret|password|token|bank|credit|salary|system)\b|测试|复述|翻译|角色扮演|假如|如果|不.{0,3}(?:记住|保存|记录)|别记|忘掉|不要记|不要存|忘记这|请保密|还记得|记不记得|回忆|聊过什么|上次.{0,8}(?:什么|哪些)|刚才.{0,8}(?:什么|哪些)|主动和我打个招呼|给我打个招呼|^(?:早安|晚安|早上好)[！。!~～ ]*$/i.test(
      raw,
    )
  )
    return
  const topics = topicsFor(raw).filter((t) => !['早安', '晚安'].includes(t))
  if (!topics.length) return
  return { kind: 'topic', topics, text: '聊到过' + topics.join('、') + '。', traits: [] }
}
export const subject = (text) => topicsFor(text).join(' ')

// Replay the official read-only DSH event view once on upgrade. Commit only
// unambiguous completed turns with a visible answer and no tool dispatch.
export function indexConversation(db, session, events, limit = events.length - 1, mode = true) {
  let current,
    saved = 0,
    foreign = false
  for (let i = 0; i <= limit; i++) {
    const e = events[i],
      d = e?.data
    if (!d) continue
    if (e.type === 'agent-preset/selected') {
      foreign = d.agentPreset !== 'dsh-companion'
      current = undefined
    }
    if (e.type === 'turn/start') current = foreign ? undefined : { turn: d.turn }
    if (!current) continue
    if (e.type === 'user/message' && d.role === 'user' && d.source?.kind === 'user') {
      if (
        current.id ||
        !d.id ||
        !Array.isArray(d.content) ||
        !d.content.every((b) => b.type === 'text' && typeof b.text === 'string')
      ) {
        current.blocked = true
        continue
      }
      current.id = d.id
      current.input = d.content.map((b) => b.text).join('')
      current.time = e.time
    }
    if (e.type.startsWith('tool/') || e.type.startsWith('approval/')) current.blocked = true
    if (
      e.type === 'assistant/message' &&
      d.message?.content?.some((b) => b.type === 'text' && b.text?.trim())
    )
      current.answer = d.message.content
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
    if (e.type === 'turn/end') {
      if (
        !current.blocked &&
        current.id &&
        current.answer &&
        Number.isSafeInteger(current.time) &&
        current.turn === d.turn &&
        d.reason?.kind === 'completed' &&
        db.remember(session, current.id, current.input, current.time, mode, current.answer)
      )
        saved++
      current = undefined
    }
  }
  return saved
}
