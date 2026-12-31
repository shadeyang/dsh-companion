// Only self-contained requests change settings. Quoted examples and instructions
// with other tasks belong to the normal conversation.
export function greetingRequest(input, now) {
  const text = input
    .trim()
    .replace(/[。！!，,\s]+$/u, '')
    .replace(/^(?:麻烦你|请你?|能不能)/u, '')
  const time =
    '(?:(?:今天|明天|后天)?(?:凌晨|早上|上午|中午|下午|晚上)?[零〇一二两三四五六七八九十百\\d]+(?:[点时](?:半|一刻|三刻|[零一二三四五六七八九十\\d]+分?)?|[:：]\\d{2})|[一二两三四五六七八九十半\\d]+(?:分钟|小时|天)(?:后|以后))'
  if (new RegExp('^(?:在?' + time + '[，, ]*(?:请)?提醒我|提醒我[在，, ]*' + time + ')').test(text))
    return { reminder: true, reply: '这次没有创建提醒。请用「20 分钟后提醒我取快递」这样的格式说明时间和内容。' }
  if (
    /^(?:以后|今后|下次起)(?:我)?(?:工作|忙碌)(?:时|的时候)[，, ]*(?:少|尽量别|不要|别)(?:主动)?打扰我?$/.test(
      text,
    )
  )
    return { patch: { focus: true }, reply: '已开启工作时少打扰。键鼠刚有活动时，我会等一等。' }
  if (
    /^(?:以后|今后)?(?:工作时也可以(?:主动)?(?:问候|找我|聊天)|(?:关闭|取消)工作时少打扰)$/.test(
      text,
    )
  )
    return { patch: { focus: false }, reply: '已关闭工作时少打扰，继续按你的问候设置执行。' }
  if (
    /^(?:现在)?(?:可以(?:继续|主动)?(?:聊|说话|问候)了?|恢复(?:主动)?问候|我忙完了|我回来[啦了])$/.test(
      text,
    )
  )
    return { patch: { pauseUntil: 0, paceUntil: 0 }, reply: '已解除暂停，继续按你的问候设置执行。' }
  const pause = text.match(
    /^(今天|今日)?[，, ]*(?:我在忙[，, ]*)?(?:先)?(?:别|不要|不用|不想|先不)(?:再|主动|来)?(?:打扰|问候|聊天|说话|找我|聊了)我?了?$/,
  )
  if (!pause && !/^(?:让我静静|我在忙|等会儿?再聊)$/.test(text)) return
  const until = new Date(now)
  if (pause?.[1]) until.setHours(24, 0, 0, 0)
  else until.setTime(now + 7200000)
  const label =
    (until.getDate() === new Date(now).getDate() ? '今天' : '明天') +
    until.toTimeString().slice(0, 5)
  return {
    patch: { pauseUntil: +until },
    reply: '已暂停主动问候至' + label + '，说“恢复问候”可提前结束。',
  }
}

// Keep only bounded counts, never the words of a reply. A quiet period expires
// even if the owner does not chat again.
export function feedback(state, event, now) {
  const same = state.feedback === event && now - state.feedbackAt < 3 * 86400000
  const streak = same ? Math.min(3, state.streak + 1) : 1
  const patch = { feedback: event, feedbackAt: now, streak }
  if (event === 'reply') {
    patch.paceUntil = 0
    if (streak >= 2) patch.briefUntil = 0
  } else {
    if (event === 'ignored') patch.paceUntil = now + 3 * 3600000
    if (streak >= 2) patch.briefUntil = now + 24 * 3600000
  }
  return patch
}
