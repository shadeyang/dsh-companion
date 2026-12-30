const assert = require('node:assert/strict')

module.exports = async function (win, index, run, until) {
  const ready = 'window.testSocket?.readyState===1 && !!document.querySelector("[data-companion-input]")'
  const pref = "JSON.parse(localStorage.getItem('companion.reading'))"
  const control = (...args) => win.webContents.send('reading-control', ...args)
  await until(ready)
  control('speed', 1.2)
  control('volume', 40)
  control('mute', 30)
  await until(pref + '?.until>Date.now()+29*60000')
  const stored = await run(pref)
  await win.loadFile(index)
  await until(ready)
  assert.deepEqual(await run(pref), stored)
  assert.equal(stored.speed, 1.2)
  assert.equal(stored.volume, 40)
  await run(`
    window.outgoing = []
    testSocket.send = raw => outgoing.push(JSON.parse(raw))
    window.frameFor = (stream_id, data) => testSocket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({stream_id, ...data})
    }))
    window.startReply = (id, text_only = false) => {
      frameFor(id, {type:'control', text:'conversation-chain-start', text_only})
      frameFor(id, {type:'force-new-message'})
      frameFor(id, {type:'reply-text', part:0, display_text:{text:'你好。', name:'暖暖'}})
    }
    window.endReply = id => frameFor(id, {type:'control', text:'conversation-chain-end'})
    window.complete = id => frameFor(id, {type:'backend-synth-complete'})
    window.active = true
    Object.defineProperty(document, 'hidden', {get:()=>!window.active, configurable:true})
    window.dispatchEvent(new Event('focus'))
  `)
  await until("outgoing.some(m=>m.type==='reading-mode' && m.text_only)")
  await run("startReply('visible', true); complete('visible'); complete('visible')")
  await until("outgoing.some(m=>m.stream_id==='visible')")
  assert.deepEqual(await run("outgoing.filter(m=>m.stream_id==='visible').map(m=>m.type)"),
    ['frontend-text-displayed'])
  await run("endReply('visible'); window.active=false; startReply('hidden',true); complete('hidden')")
  await until("outgoing.some(m=>m.stream_id==='hidden' && m.type==='frontend-playback-failed')")
  await run(`
    endReply('hidden')
    window.active=true
    const now = Date.now
    Date.now = () => now() + 31*60000
    window.dispatchEvent(new Event('focus'))
    Date.now = now
    void 0
  `)
  await until(pref + ".until===0 && outgoing.some(m=>m.type==='reading-mode' && !m.text_only)")
  console.log('PASS persistent mute and preferences, expiry and visible-only text receipts')
  await run("startReply('speech')")
  await until('!!document.querySelector("[data-stop-reading]:enabled")')
  await run(`
    document.querySelector('[data-stop-reading]').click()
    frameFor('speech', {type:'audio', audio:'invalid', part:0, display_text:{text:'你好。'}})
    frameFor('speech', {type:'reply-text', part:1, display_text:{text:'工具完成。', name:'暖暖'}})
    complete('speech')
  `)
  await until('document.querySelector("[data-companion-reply]")?.textContent.includes("你好。工具完成。")')
  assert.deepEqual(await run("outgoing.filter(m=>m.stream_id==='speech').map(m=>m.type)"),
    ['stop-reading'])
  assert.equal(await run("outgoing.some(m=>m.type==='interrupt-signal')"), false)
  await run("endReply('speech'); localStorage.removeItem('companion.reading')")
  const panel = "document.querySelector('.task-panel')"
  const bar = "document.querySelector('.pet-dialog > .pet-tasks:first-child')"
  const idleDialog = "!!document.querySelector('.pet-dialog') && !document.querySelector('.pet-tasks')"
  await until(idleDialog)
  const click = (selector) => run('document.querySelector(' + JSON.stringify(selector) + ').click()')
  await run(`
    startReply('pet-a', true)
    frameFor('pet-a', {type:'turn-input', input_kind:'text', text:'查看进度'})
    frameFor('pet-a', {type:'task-progress', stage:'start', history_uid:'task-test'})
    frameFor('pet-a', {type:'task-progress', stage:'tool', category:'read', count:1, pending:1})
  `)
  await until(bar + "?.textContent.includes('读取文件')")
  await until("document.querySelector('[data-companion-reply]')?.textContent.includes('你好。')")
  const reopen = async () => {
    await run("window.inputSubtitle.close()")
    await until("!document.querySelector('.pet-dialog') && !!document.querySelector('[data-bubble-toast=progress] button')")
    await click('[data-bubble-toast=progress] button')
    await until(bar + "?.textContent.includes('读取文件') && !!document.querySelector('[data-companion-input]')")
    assert(await run('!' + panel))
  }
  await reopen()
  assert(await run("!!document.querySelector('[data-companion-prompt]') && !!document.querySelector('[data-companion-reply]')"))
  await click('.pet-caption-toggle')
  await until("!!document.querySelector('[data-caption-group]')")
  await click('.pet-caption-visibility')
  await until("!document.querySelector('[data-caption-group]')")
  assert(await run(bar + "?.textContent.includes('读取文件')"))
  await reopen()
  assert(await run("!document.querySelector('[data-caption-group], [data-companion-prompt], [data-companion-reply]')"))
  await click('.pet-task-bar button')
  await until(bar + "?.querySelector('li')?.textContent.includes('进行中 1 项')")
  await click('.pet-caption-visibility')
  await until("!!document.querySelector('[data-caption-group]')")
  await click('.pet-caption-toggle')
  await until("!document.querySelector('[data-caption-group]')")
  await run(`
    frameFor('pet-a', {type:'task-progress', stage:'model', count:1, pending:0})
    frameFor('pet-a', {type:'task-progress', stage:'done'})
    endReply('pet-a')
  `)
  await until(bar + "?.querySelector('strong')?.textContent === '回复已完成'")
  assert(await run("!!document.querySelector('[data-companion-reply]')"))
  await run('window.petNow = Date.now; Date.now = () => petNow() + 300001; window.dispatchEvent(new Event("focus"))')
  try {
    await until("!document.querySelector('[data-companion-reply]')")
    assert(await run(idleDialog))
  } finally {
    await run('Date.now = window.petNow; void 0')
  }
  await run(`
    startReply('pet-b', true)
    frameFor('pet-b', {type:'task-progress', stage:'start', history_uid:'task-test'})
    frameFor('pet-b', {type:'task-progress', stage:'model', count:0})
  `)
  await until("!!document.querySelector('[data-reading-id=pet-b]')")
  assert(await run(idleDialog))
  await run("frameFor('pet-b', {type:'task-progress', stage:'approval'})")
  await until(bar + "?.textContent.includes('等待授权')")
  await until(bar + "?.querySelector('button')?.getAttribute('aria-expanded') === 'false'")
  await click('.pet-task-bar button')
  await until(bar + "?.querySelector('ol')?.textContent.includes('回复已完成')")
  await run(`
    frameFor('pet-b', {type:'task-progress', stage:'model'})
    frameFor('pet-b', {type:'task-progress', stage:'done'})
    endReply('pet-b')
  `)
  await until(bar + "?.querySelector('strong')?.textContent === '回复已完成'")
  await run("startReply('pet-chat', true)")
  await until("!!document.querySelector('[data-reading-id=pet-chat]')")
  assert(await run(idleDialog))
  await run(`
    frameFor('pet-chat', {type:'task-progress', stage:'start'})
    frameFor('pet-chat', {type:'task-progress', stage:'done'})
    endReply('pet-chat')
  `)
  await until(idleDialog)
  console.log('PASS pet tasks follow reply visibility, retain results and stay hidden on plain chat turns')
  win.webContents.send('mode-changed', 'window')
  await until('!!document.querySelector(\'[aria-label="中断任务"]\')')
  await run(`
    startReply('tool-a')
    window.taskFrame = (id, stage, more={}) => frameFor(id, {type:'task-progress', stage, ...more})
    taskFrame('tool-a', 'start', {history_uid:'task-test'})
    taskFrame('tool-a', 'tool', {category:'read', count:1, pending:1})
  `)
  await until(`!!document.querySelector('[data-bubble-toast="progress"] button')`)
  await run(`document.querySelector('[data-bubble-toast="progress"] button').click()`)
  await until(panel + "?.textContent.includes('读取文件')")
  assert.deepEqual(await run(`(() => {
    const style = getComputedStyle(${panel})
    return [style.position, style.right, style.bottom, !!document.querySelector('.pet-tasks')]
  })()`), ['fixed', '12px', '70px', false])
  await run(`
    document.querySelector('[aria-label="关闭任务面板"]').click()
    taskFrame('tool-a', 'model', {count:1, pending:0, errors:1})
    taskFrame('tool-a', 'done')
    endReply('tool-a')
    startReply('tool-b')
    taskFrame('tool-b', 'start', {history_uid:'task-test'})
    taskFrame('tool-a', 'done')
    frameFor('tool-a', {type:'stream-reset', reason:'failed'})
  `)
  await until('!' + panel)
  win.webContents.send('show-task-panel')
  await until(panel + "?.textContent.includes('工具报错') && " + panel + ".textContent.includes('执行中')")
  await run("document.querySelector('.task-cancel').click()")
  await until("outgoing.some(m=>m.type==='interrupt-signal' && m.stream_id==='tool-b')")
  await until(panel + "?.textContent.includes('已请求取消')")
  await run(`
    frameFor('tool-b', {type:'stream-reset', reason:'interrupted'})
    endReply('tool-b')
    taskFrame('tool-b','done')
  `)
  await until(panel + "?.textContent.includes('本轮已中断') && !document.querySelector('.task-cancel')")
  await run(`
    startReply('tool-c')
    taskFrame('tool-c', 'start', {history_uid:'task-test'})
    window.taskClock = Date.now
    void (Date.now = () => window.taskClock() + 31000)
  `)
  await until(panel + "?.textContent.includes('没有新进展')")
  await run(`
    Date.now = window.taskClock
    frameFor('tool-c', {type:'stream-reset', reason:'disconnected'})
    endReply('tool-c')
    taskFrame('tool-c', 'done')
  `)
  await until(panel + "?.textContent.includes('连接断开') && " + panel + ".textContent.includes('结果未知')")
  await run(`
    startReply('tool-d')
    taskFrame('tool-d', 'start', {history_uid:'task-test'})
    taskFrame('tool-d', 'done')
    endReply('tool-d')
  `)
  await until(panel + "?.querySelector('li strong')?.textContent === '回复已完成' && !document.querySelector('.task-cancel')")
  await run("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))")
  await until('!' + panel)
  console.log('PASS task panel reopens, retains tool errors, ignores late events and interrupts only the active turn')
  await run("startReply('window-task')")
  await until('!!document.querySelector(\'[data-reading-id="window-task"]\')')
  await run('document.querySelector(\'[aria-label="中断任务"]\').click()')
  await until("outgoing.some(m=>m.type==='interrupt-signal' && m.stream_id==='window-task')")
  console.log('PASS stop reading keeps later text, rejects stale audio and does not interrupt the task')
}
