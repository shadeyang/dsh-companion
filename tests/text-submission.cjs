const assert = require('node:assert/strict')

module.exports = async (page, run, until) => {
  await until('window.testSocket?.readyState===1 && !!document.querySelector("[data-companion-input]")')
  // Keep text frames local to this renderer, including after a reconnect.
  await run(`(() => {
    window.framesSent = []
    const original = TestSocket.prototype.send
    TestSocket.prototype.send = function(raw) {
      const message = JSON.parse(raw)
      if (message.type === 'text-input') framesSent.push(message)
      else original.call(this, raw)
    }
    window.inputBox = () => document.querySelector('[data-companion-anchor] textarea')
    window.draft = value => {
      const el = inputBox()
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el, value)
      el.dispatchEvent(new Event('input', {bubbles:true}))
    }
    window.enter = () => inputBox().dispatchEvent(new KeyboardEvent('keydown', {
      bubbles:true, key:'Enter', cancelable:true
    }))
    window.ack = status => testSocket.dispatchEvent(new MessageEvent('message', {
      data:JSON.stringify({type:'text-receipt', request_id:framesSent.at(-1).request_id, status})
    }))
    window.hint = () => document.querySelector('[data-bubble-title]')?.textContent || ''
  })()`)
  for (const mode of ['pet', 'window']) {
    if (mode === 'window') page.send('mode-changed', mode)
    const selector = mode === 'pet' ? '[data-companion-send]' : 'button[aria-label="发送消息"]'
    const button = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await until('!!inputBox() && !!' + button)
    await run('framesSent.length=0; draft("  "); enter(); draft("长".repeat(4097)); enter()')
    await until('hint().includes("4096")')
    assert.equal(await run('inputBox().value.length'), 4097)
    assert.equal(await run('framesSent.length'), 0)
    await run(`draft("A"); enter(); enter(); ${button}.click(); ${button}.click()`)
    await until('framesSent.length===1')
    // Hold the simulated receipt while probing the real socket across lock/wake.
    await run(`(() => {
      window.sleepSocket=testSocket
      window.woke=false
      const receive=testSocket.onmessage
      testSocket.onmessage=data=>{
        if(JSON.parse(data).type==='connection-ok') window.woke=true
        receive(data)
      }
      window.beforeLock=sentTypes.length
    })()`)
    page.send('companion-locked', true)
    await page.session.closeAllConnections()
    page.send('companion-locked', false)
    page.send('companion-recover')
    await until('woke')
    assert.equal(await run('sleepSocket===testSocket && testSocket.readyState===1'), true)
    assert.equal(await run('sentTypes.slice(beforeLock).includes("interrupt-signal")'), false)
    assert.equal(await run('framesSent.length'), 1)
    await run('draft("B"); ack("accepted")')
    await until('inputBox().value==="B"')
    await run(button + '.click()')
    await until('framesSent.length===2')
    assert.deepEqual(await run('framesSent.map(m=>m.text)'), ['A', 'B'])
    await run('ack("model-changed")')
    await until('hint().includes("当前模型")')
    assert.equal(await run('inputBox().value'), 'B')
    await run('enter()')
    await until('framesSent.length===3')
    await run('ack("accepted")')
    await until('inputBox().value===""')
    await run('window.oldSocket=testSocket; testSocket.close()')
    await until('oldSocket.readyState===3')
    await run('draft("offline"); enter()')
    await until('hint().includes("恢复后")')
    await run('draft("offline edit")')
    await until('testSocket!==oldSocket && testSocket.readyState===1')
    assert.equal(await run('inputBox().value'), 'offline edit')
    assert.equal(await run('framesSent.length'), 3)
    await run('draft("C"); enter()')
    await until('framesSent.length===4')
    await run('window.oldSocket=testSocket; testSocket.close()')
    await until('hint().includes("未收到确认")')
    await until('testSocket!==oldSocket && testSocket.readyState===1')
    assert.equal(await run('inputBox().value'), 'C')
    assert.equal(await run('framesSent.length'), 4)
    assert.equal(await run('hint().includes("未收到确认")'), true)
    console.log('PASS', mode, 'validation, repeated Enter/click, edited draft, rejection, manual retry and reconnect without replay')
    if (mode === 'window') {
      await until('sentTypes.includes("task-status")')
      page.send('show-task-panel')
      const filter = 'document.querySelector(".task-panel button[aria-pressed]")'
      await until(filter + '?.textContent.includes("待核对")')
      await run(filter + '.click()')
      await until(filter + '?.textContent.includes("查看全部")')
      await until('document.querySelector(\'.task-panel li[data-outcome="unknown"]\')?.textContent.includes("缺少接收回执")')
      assert.equal(await run('framesSent.length'), 4)
      await run('document.querySelector(\'[aria-label="关闭任务面板"]\').click()')
      console.log('PASS task panel filters unconfirmed submissions after reconnect without replay')
    }
  }
}
