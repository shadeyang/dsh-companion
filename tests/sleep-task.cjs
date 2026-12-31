const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { join } = require('node:path')
const { BrowserWindow } = require('electron')
const { WebSocketServer } = require('ws')

// Exercise a real Peer and the packaged preload. Only the model response is held.
module.exports = async (home, testPreload) => {
  const { Peer } = await import('../plugin/peer.mjs')
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  const started = Promise.withResolvers()
  const answer = Promise.withResolvers()
  let calls = 0
  let connections = 0
  let peer
  server.on('connection', (ws) => {
    connections++
    assert.ok(ws.protocol === 'dsh.' + process.env.COMPANION_KEY)
    peer = new Peer(ws, {
      root: join(home, 'sleep-task'),
      ctx: new EventEmitter(),
      streaming: true,
      assets: { characters: [{ name: 'Mao', model: {}, speaker: { name: 'Mao' } }] },
      choice: { selected: {} },
      stats: { turns: 0, errors: 0 },
    })
    peer.textOnly = true
    peer.dialogue.request = (_, signal) => {
      calls++
      started.resolve(signal)
      return answer.promise
    }
  })
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      partition: 'sleep-task',
      sandbox: false,
      contextIsolation: true,
      preload: testPreload(server.address().port),
    },
  })
  const page = win.webContents
  const run = (code) => page.executeJavaScript(code)
  try {
    await win.loadURL('data:text/html,ok')
    await run(`
      window.events=[]
      window.receipt=Promise.withResolvers()
      window.probe=Promise.withResolvers()
      window.reportRows=Promise.withResolvers()
      window.client=testApi.openCompanionSocket((event,data)=>{
        if(event==='open')client.send(JSON.stringify({
          type:'text-input',text:'test',request_id:'sleep',person:'owner',selection:{}
        }))
        if(event!=='message')return
        const frame=JSON.parse(data)
        events.push(frame.type)
        if(frame.type==='text-receipt')receipt.resolve(frame.status)
        if(frame.type==='connection-ok')probe.resolve(true)
        if(frame.type==='task-status')reportRows.resolve(frame.tasks)
      })
      true
    `)
    const signal = await started.promise
    assert.equal(await run('receipt.promise'), 'accepted')
    page.send('end-voice-session')
    page.send('companion-locked', true)
    page.debugger.attach()
    await page.debugger.sendCommand('Page.setWebLifecycleState', { state: 'frozen' })
    page.session.enableNetworkEmulation({ offline: true })
    await page.session.closeAllConnections()
    assert.equal(peer.busy, true)
    assert.equal(signal.aborted, false)
    page.session.disableNetworkEmulation()
    await page.debugger.sendCommand('Page.setWebLifecycleState', { state: 'active' })
    page.send('companion-locked', false)
    await run("client.send(JSON.stringify({type:'connection-check'})); probe.promise")
    assert.equal(signal.aborted, false)
    answer.resolve('finished')
    await peer.enqueue(() => {})
    const query = { type: 'task-status', query: 1, history_uid: peer.dialogue.record.uid, person: 'owner' }
    const rows = await run(`client.send(JSON.stringify(${JSON.stringify(query)})); reportRows.promise`)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].outcome, 'completed')
    assert.equal(await run("events.filter(type=>type==='history-saved').length"), 1)
    assert.equal(calls, 1)
    assert.equal(connections, 1)
    console.log('PASS running task survives renderer freeze, offline and wake probe without replay')
  } finally {
    answer.resolve('finished')
    win.destroy()
    for (const ws of server.clients) ws.terminate()
    server.close()
  }
}
