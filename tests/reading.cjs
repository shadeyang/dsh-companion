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
  win.webContents.send('mode-changed', 'window')
  await until('!!document.querySelector(\'[aria-label="中断任务"]\')')
  await run("startReply('window-task')")
  await until('!!document.querySelector(\'[data-reading-id="window-task"]\')')
  await run('document.querySelector(\'[aria-label="中断任务"]\').click()')
  await until("outgoing.some(m=>m.type==='interrupt-signal' && m.stream_id==='window-task')")
  console.log('PASS stop reading keeps later text, rejects stale audio and does not interrupt the task')
}
