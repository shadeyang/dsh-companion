// Exercise the packaged renderer on an isolated socket and muted output.
// A known PCM duration makes the motion independent of model availability.
const assert = require('node:assert/strict')
const { setTimeout: pause } = require('node:timers/promises')
function audio(seconds) {
  const n = seconds * 16000
  const buf = Buffer.alloc(44 + 2 * n)
  buf.write('RIFF')
  buf.writeUInt32LE(buf.length - 8, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(16000, 24)
  buf.writeUInt32LE(32000, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i * 0.1) * 1800), 44 + i * 2)
  return buf.toString('base64')
}
module.exports = async function (page, run, until) {
  const click = (selector) =>
    run('document.querySelector(' + JSON.stringify(selector) + ').click()')
  let streamId = 'caption-demo'
  const frame = async (data) => {
    const json = JSON.stringify({ stream_id: streamId, ...data })
    await run(
      'window.testSocket.dispatchEvent(new MessageEvent("message",{data:' +
        JSON.stringify(json) +
        '}))',
    )
  }
  const start = () => frame({ type: 'control', text: 'conversation-chain-start' })
  const input = () =>
    frame({ type: 'turn-input', input_kind: 'text', text: '周末想去湖边走走，什么时候出发好？' })
  const say = (part, text, seconds, actions) =>
    frame({ type: 'audio', actions, audio: audio(seconds), part, display_text: { text, name: '暖暖' } })
  const group = 'document.querySelector("[data-caption-group]")'
  const line = 'document.querySelector("[data-caption-line]")'
  const strip = 'document.querySelector(".pet-caption-strip")'
  const shift =
    '(' + line + '.getBoundingClientRect().left-' + strip + '.getBoundingClientRect().left)'
  const phase = (name) => until("window.getLAppAdapter().getModel().pose.phase===" + JSON.stringify(name))
  await run(`document.querySelector('textarea').dispatchEvent(new Event('input', {bubbles:true}))`)
  await phase('typing')
  await click('.pet-caption-toggle')
  await start()
  await phase('thinking')
  await frame({ type: 'task-progress', stage: 'tool', count: 1 })
  await phase('executing')
  await frame({ type: 'task-progress', stage: 'done' })
  await phase('thinking')
  await input()
  await until(group + '?.querySelectorAll(".pet-line").length===2')
  assert.equal(await run(line + '.textContent'), '…')
  const height = await run(group + '.offsetHeight')
  await click('.pet-caption-visibility')
  await until('!' + group)
  assert(
    await run(
      '!!document.querySelector("[data-companion-input]") && !document.querySelector("[data-companion-reply], [data-companion-prompt]")',
    ),
  )
  await click('.pet-caption-visibility')
  await until(group + '?.offsetHeight===' + height)
  await say(0, '我会选傍晚。', 1, {
    expressions: [0], motions: ['HeadTilt'],
    expression_cues: [{ at: 0.45, expression: 1 }],
    motion_cues: [{ at: 0.45, motion: 'NodYes' }],
  })
  await until(line + '?.textContent.includes("傍晚")')
  await phase('speaking')
  await until("window.getLAppAdapter().getModel().feedback.kind==='HeadTilt'")
  await until("window.getLAppAdapter().getModel().feedback.kind==='NodYes'")
  console.log('PASS spoken reply changes gestures at the paired cue during playback')
  assert.equal(await run('getComputedStyle(' + line + ').textAlign'), 'left')
  assert(Math.abs(await run(shift)) < 1)
  const next =
    '沿着湖边的小路慢慢走，等太阳落到远处的树梢，湖面就像铺了一层细碎的金光，还能听见水鸟从芦苇丛里飞起来的声音。'
  await say(1, next, 5)
  await until(line + '.textContent.includes("水鸟")')
  assert.equal(await run(line + '.textContent'), next)
  assert(Math.abs(await run(shift)) < 1)
  await until(shift + '>20')
  const before = await run(shift)
  await until(shift + '>' + (before + 35))
  assert.equal(await run(group + '.offsetHeight'), height)
  assert.equal(await run(line + '.clientHeight'), 22)
  await click('.pet-caption-visibility')
  await until('!' + group)
  await pause(240)
  await click('.pet-caption-visibility')
  await until(line + ' && ' + shift + '>' + before)
  await until(
    'Math.abs(' +
      strip +
      '.getBoundingClientRect().right-' +
      line +
      '.getBoundingClientRect().right)<1',
  )
  await say(2, '一会儿见。路上小心！', 2)
  await until(line + '?.textContent==="一会儿见。"')
  assert(Math.abs(await run(shift)) < 1)
  await until(line + '?.textContent==="路上小心！"')
  assert(Math.abs(await run(shift)) < 1)
  await frame({ type: 'stream-reset', reason: 'interrupted' })
  await phase('idle')
  const frozen = await run(shift)
  await pause(300)
  assert(Math.abs((await run(shift)) - frozen) < 1)
  // Text-only replies have no audio clock. Keep the same line as chunks arrive.
  const part = (index, text) =>
    frame({ type: 'reply-text', part: index, display_text: { text, name: '暖暖' } })
  await frame({ type: 'control', text: 'conversation-chain-start', text_only: true })
  await input()
  await frame({ type: 'reply-text', part: 0, display_text: { text: '可以。', name: '暖暖' },
    actions: { expressions: [0], motions: ['NodYes'] } })
  await until("window.getLAppAdapter().getModel().feedback.kind==='NodYes'", 10)
  console.log('PASS text-only reply triggers a paired gesture in the packaged pet')
  await until(line + '?.textContent==="可以。"')
  assert(Math.abs(await run(shift)) < 1)
  await part(1, next)
  await until(line + '.textContent.includes("水鸟")')
  await until(shift + '>30', 30)
  const at = await run(shift)
  await part(2, '最后一段。')
  await frame({ type: 'control', text: 'conversation-chain-end' })
  await phase('complete')
  console.log('PASS Live2D typing, tool, playback, interruption and text completion')
  await until(line + '.textContent.endsWith("最后一段。")')
  assert((await run(shift)) >= at - 1)
  await until(shift + '>' + (at + 15))
  assert.equal(await run(group + '.offsetHeight'), height)
  const endGap = strip + '.getBoundingClientRect().right-' + line + '.getBoundingClientRect().right'
  const wheel = (deltaX, deltaY) =>
    run(line + '.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,deltaX:' +
      deltaX + ',deltaY:' + deltaY + '}))')
  await wheel(0, -5000)
  await pause(350)
  assert(Math.abs(await run(shift)) < 1)
  await click('.pet-caption-visibility')
  await until('!' + group)
  await click('.pet-caption-visibility')
  await until(line + ' && Math.abs(' + endGap + ')<1')
  await wheel(0, -5000)
  await run('window.realNow=Date.now; window.captionNow=Date.now()+290000; Date.now=()=>window.captionNow; void 0')
  try {
    await wheel(5000, 0)
    assert(Math.abs(await run(endGap)) < 1)
    await pause(120)
    await run('window.captionNow+=11000; window.dispatchEvent(new Event("focus"))')
    await pause(100)
    assert(await run('!!' + group))
    await run('window.captionNow+=289000; window.dispatchEvent(new Event("focus"))')
    await until('!' + group)
  } finally {
    await run('Date.now=window.realNow; void 0')
  }
  console.log('PASS text-only caption autoplay, streaming continuity, wheel, trackpad and idle timeout')

  // Exercise the actual timeout hook without sleeping or changing the host clock.
  const advance = async (ms) => {
    await run('window.captionNow+=' + ms + '; window.dispatchEvent(new Event("focus"))')
    await pause(80)
  }
  const field = 'document.querySelector("[data-companion-input]")'
  const draft = (value) =>
    run(`(()=>{
    const t=${field}
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,${JSON.stringify(value)})
    t.dispatchEvent(new Event('input',{bubbles:true}))
  })()`)
  await run(
    'window.realNow=Date.now; window.captionNow=Date.now(); Date.now=()=>window.captionNow; void 0',
  )
  try {
    streamId = 'caption-task'
    await start()
    await input()
    const bar = 'document.querySelector(".pet-tasks")'
    await frame({ type: 'task-progress', stage: 'start' })
    await frame({ type: 'task-progress', stage: 'tool', count: 1, pending: 1 })
    await until('!!' + bar)
    await until(line + '?.textContent==="…"')
    assert(Math.abs(await run(shift)) < 1)
    await advance(299999)
    await draft('未发送的草稿')
    await frame({
      type: 'reply-text',
      part: 0,
      display_text: { name: '暖暖', text: '稍晚的回复。' },
    })
    await until(group + '?.querySelectorAll(".pet-line").length===2')
    assert.equal(await run(line + '.textContent'), '…')
    assert(await run('!!' + bar))
    await advance(1)
    await until('!' + group)
    assert(await run('!' + bar))
    assert.equal(await run(field + '.value'), '未发送的草稿')
    await frame({ type: 'task-progress', stage: 'model', count: 1, pending: 0 })
    await frame({ type: 'task-progress', stage: 'done' })
    assert(await run('!' + bar))
    await say(0, '稍晚的回复。', 0.7)
    await until(line + '?.textContent==="稍晚的回复。"')
    await until(bar + '?.textContent.includes("回复已完成")')
    await frame({ type: 'control', text: 'conversation-chain-end' })
    await until(
      'document.querySelector("[data-companion-progress]")?.textContent.trim()==="已播 5/5"',
    )
    await advance(299999)
    assert.equal(await run(group + '.querySelectorAll(".pet-line").length'), 2)
    assert(await run('!!' + bar))
    await advance(1)
    await until('!' + group)
    assert(await run('!' + bar))
    assert.equal(await run(field + '.value'), '未发送的草稿')
    await draft('')
    streamId = 'caption-next'
    await start()
    await input()
    await until(group + '?.querySelectorAll(".pet-line").length===2')
    await frame({ type: 'control', text: 'conversation-chain-end' })
  } finally {
    await run('Date.now=window.realNow; void 0')
  }
  await click('.pet-caption-toggle')
  await until('!document.querySelector(".pet-caption-visibility")')
  console.log(
    'PASS one sentence at a time, overflow motion, group toggle, interruption, 299999/300000 ms timeout, draft and late reply',
  )
}
