// Test the packaged renderer on the disposable service port, using a silent synthetic microphone.
const { app, BrowserWindow, ipcMain, session } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { readFileSync, writeFileSync } = require('node:fs')
const { setTimeout: pause } = require('node:timers/promises')
const [bundle, home, port] = process.argv.slice(2)
const resources = join(bundle, 'Contents/Resources')
const out = join(resources, 'app.asar/out')
const renderer = join(out, 'renderer')
app.setPath('userData', home)
app.setActivationPolicy('accessory')
const fail = (e) => {
  console.error(e)
  app.exit(1)
}
process.on('uncaughtException', fail)
setTimeout(() => fail(Error('renderer timeout')), 115000)
app
  .whenReady()
  .then(async () => {
    session.defaultSession.setPermissionCheckHandler(() => false)
    session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
    const loaded = new Set()
    session.defaultSession.webRequest.onBeforeRequest((info, done) => {
      if (info.url.startsWith('http://127.0.0.1:12493/'))
        return done({ redirectURL: info.url.replace(':12493/', ':' + port + '/') })
      if (info.url.includes('/libs/')) loaded.add(info.url.split('/').pop())
      done({})
    })
    ipcMain.on('get-pet-display', e => { e.returnValue = 1 })
    let watching = false
    ipcMain.on('pet-dialog-active', (_event, value) => { watching = value })
    ipcMain.on('quick-chat', e => e.sender.send('focus-chat'))
    ipcMain.on('get-pet-mouse', (e) => {
      e.returnValue = false
    })
    ipcMain.on('pet-dialog-settings', (e) => {
      e.returnValue = { visible: true }
    })
    ipcMain.on('get-current-mode', (e) => {
      e.returnValue = 'pet'
    })
    ipcMain.handle('get-platform', () => process.platform)
    ipcMain.handle('get-config-files', () => [])
    ipcMain.handle('get-libs-path', () => join(resources, 'app.asar.unpacked/out/renderer/libs'))
    const { execFileSync } = require('node:child_process')
    const reminderWrites = []
    let reminderStatus = 'denied'
    ipcMain.handle('local-reminder', (_, request) => {
      if (request.op === 'authorize') return reminderStatus === 'denied' ? { status: 'denied' } :
        { status: 'ready', grant: 17, lists: [
          { account: 'Mac', name: '本地', local: true },
          { account: 'iCloud', name: '个人', local: false },
        ] }
      if (request.op !== 'save') throw Error('unexpected reminder request')
      reminderWrites.push(request)
      return { status: reminderStatus }
    })
    ipcMain.handle('local-vision', (_, bytes) => {
      if (!(bytes instanceof Uint8Array)) throw Error('missing image bytes')
      return { text: execFileSync(join(resources, 'companion/voice/recognize'), [],
        { input: Buffer.from(bytes), encoding: 'utf8' }) }
    })
    ipcMain.handle('companion-microphone', () => true)
    const selected = { provider: 'test', model: 'test' }
    ipcMain.handle('chat-models', () => ({
      selected,
      models: [{ ...selected, name: 'Test', providerName: 'Test' }],
      source: 'standalone',
    }))
    // Redirect only the packaged preload's loopback socket. Keep the production
    // bridge fixed to localhost and put the message spy in the test page.
    function testPreload(port) {
      const preload = join(home, `test-preload-${port}.cjs`)
      writeFileSync(preload, `
        const {contextBridge} = require('electron')
        const expose = contextBridge.exposeInMainWorld.bind(contextBridge)
        contextBridge.exposeInMainWorld = (key, value) => expose(key === 'api' ? 'testApi' : key, value)
        const path = require.resolve(${JSON.stringify(join(resources, 'companion/node_modules/ws'))})
        const Socket = require(path)
        require.cache[path].exports = class extends Socket {
          constructor(url, protocol) {
            if (url !== 'ws://127.0.0.1:12493/client-ws?resume=1') throw Error('unexpected endpoint')
            super(url.replace(':12493/', ':${Number(port)}/'), protocol)
          }
        }
        require(${JSON.stringify(join(out, 'preload/index.js'))})
      `)
      return preload
    }
    const preload = testPreload(port)
    const win = new BrowserWindow({
      width: 1400,
      height: 900,
      show: false,
      webPreferences: {
        preload,
        contextIsolation: true,
        sandbox: false,
        backgroundThrottling: false,
      },
    })
    await require('./sleep-task.cjs')(home, testPreload)
    const page = win.webContents
    page.setAudioMuted(true)
    page.on('console-message', (_, d) => {
      if (d.level === 'error') console.error(d.message.slice(0, 170))
    })
    const base = pathToFileURL(renderer + '/').href
    const shim = `<base href="${base}"><script>
    window.sentTypes=[];window.voiceSessions=[];window.presence=[];
    window.WebSocket=class extends WebSocket {
      constructor(){throw Error('task transport must survive Chromium network teardown')}
    }
    window.TestSocket=class {
      readyState=0
      constructor(notify) {
        window.testSocket=this
        this.onmessage=data=>notify('message',data)
        this.transport=testApi.openCompanionSocket((event,data)=>{
          if(event==='message')return this.onmessage?.(data)
          if(event==='open')this.readyState=1
          if(event==='close')this.readyState=3
          notify(event)
        })
      }
      dispatchEvent(event){this.onmessage?.(event.data)}
      close(){this.transport.close()}
      send(raw){
        const message=JSON.parse(raw)
        window.sentTypes.push(message.type)
        if(window.captureText && message.type==='text-input'){
          window.verifiedText=message
          queueMicrotask(()=>this.onmessage(JSON.stringify({type:'text-receipt',request_id:message.request_id,status:'accepted'})))
          return
        }
        if(message.type==='voice-session')window.voiceSessions.push(message.active)
        if(message.type==='presence'){
          window.quiet=message.companionQuiet
          window.presence.push(message.ready)
        }
        if(message.type==='followups'){
          window.planQuery=message
          if(window.fakePlans){
            if(message.action?.op==='remove')window.fakePlans=fakePlans.filter(row=>row.id!==message.action.id)
            queueMicrotask(()=>this.onmessage(JSON.stringify({...message,rows:fakePlans})))
            return
          }
        }
        this.transport.send(raw)
      }
    }
    window.api={...testApi, openCompanionSocket:notify=>new TestSocket(notify)}
    window.fakeInput=new AudioContext();
    navigator.mediaDevices.getUserMedia=async()=>fakeInput.createMediaStreamDestination().stream
  </script>`
    const index = join(home, 'test.html')
    writeFileSync(
      index,
      readFileSync(join(renderer, 'index.html'), 'utf8').replace('<head>', '<head>' + shim),
    )
    await win.loadFile(index)
    const run = (code) => page.executeJavaScript(code, true)
    const until = async (expr, frames = 115) => {
      for (let i = 0; i < frames; i++) {
        if (await run(expr)) return
        await pause(120)
      }
      throw Error('Timed out: ' + expr + '; loaded: ' + [...loaded].join(','))
    }
    for (const role of ['Mao', 'Haru']) {
      if (role === 'Haru') {
        // Only this page sees a sparse manifest. Reload below restores stock Haru.
        await run(`(() => {
          const original = window.fetch
          window.fetch = async (...args) => {
            const url = String(args[0])
            if (url.endsWith('missing.motion3.json')) {
              await new Promise(resolve => setTimeout(resolve, 300))
              return new Response(null, {status:404})
            }
            const response = await original(...args)
            if (!url.endsWith('Haru.model3.json')) return response
            const data = await response.json()
            const refs = data.FileReferences
            delete refs.Expressions
            refs.Motions = { Sample: [refs.Motions.Idle[0], { File: 'missing.motion3.json' }] }
            return Response.json(data)
          }
        })()`)
        page.send('switch-character', 'Haru.yaml')
      }
      await until(
        `(()=>{const m=window.getLive2DManager?.()?.getModel(0);return m?._modelSetting?.getModelFileName()==='${role}.moc3'&&m?._userTimeSeconds>0.6})()`,
      )
      await until('window.getLAppAdapter().getModel().pose.phase==="idle"')
      if (role === 'Mao') {
        const elapsed = 'window.getLive2DManager().getModel(0)._userTimeSeconds'
        await until('presence.length > 0')
        await run('window.presence=[]')
        page.send('companion-render-visible', false)
        await until('presence.at(-1) === false')
        await pause(150)
        const frozen = await run(elapsed)
        const revoked = await run('presence.length')
        await pause(5200)
        if (await run('presence.length') !== revoked) throw Error('hidden presence timer still running')
        if (await run(elapsed) !== frozen) throw Error('hidden avatar still rendering')
        page.send('companion-locked', true)
        page.send('companion-render-visible', true)
        await pause(320)
        if (await run(elapsed) !== frozen) throw Error('locked avatar still rendering')
        page.send('companion-locked', false)
        await until(elapsed + ' > ' + frozen)
        page.send('companion-locked', true)
        page.send('companion-render-visible', false)
        await pause(150)
        const hidden = await run(elapsed)
        page.send('companion-locked', false)
        await pause(250)
        if (await run(elapsed) !== hidden) throw Error('unlock resumed a hidden avatar')
        await run('window.presence=[]')
        page.send('companion-render-visible', true)
        await until(elapsed + ' > ' + hidden)
        await until('presence.length > 0')
        console.log('PASS hidden presence suspended and restored')
        await run('window.beforeProbe = window.testSocket; true')
        await session.defaultSession.closeAllConnections()
        page.send('companion-recover')
        await until("sentTypes.includes('connection-check')")
        await pause(200)
        if (!await run('beforeProbe === window.testSocket')) throw Error('healthy socket replaced')
        console.log('PASS hidden, locked, resumed rendering and live connection probe')
      }
      await run(`(()=>{
        const model = window.getLAppAdapter().getModel()
        if (model.pose === window.lastPose) throw Error('Previous pose reused')
        window.lastPose = model.pose
        const rect = document.querySelector('canvas').getBoundingClientRect()
        document.dispatchEvent(new MouseEvent('mousemove', {
          clientX: rect.left + rect.width * .8, clientY: rect.top + rect.height * .25
        }))
      })()`)
      await until('window.lastPose.x > .05 && window.lastPose.y > .05')
      await run("document.dispatchEvent(new MouseEvent('mouseleave'))")
      await until('Math.abs(window.lastPose.x) + Math.abs(window.lastPose.y) < .02')
      if (role === 'Mao') {
        await run(`(()=>{
          const c = document.getElementById('canvas'), r = c.getBoundingClientRect()
          window.testTap = (u,v,button,detail=1) => {
            for(const type of ['mousedown','mouseup']) c.dispatchEvent(new MouseEvent(type, {
              bubbles:true,button,detail,clientX:r.left+r.width*u,clientY:r.top+r.height*v
            }))
          }
          window.petFeedback = window.getLAppAdapter().getModel().feedback
          // The isolated window uses a desktop offset. Center a real hit area
          // before testing input on the visible model.
          const live = window.getLAppAdapter().getModel()
          const a = live.interactionView.areas(live).find(area=>area.part==='head')
          const m = live._modelMatrix.getArray()
          m[12] = -(a.x+a.w/2)*m[0]
          m[13] = -(a.y+a.h/2)*m[5]
        })()`)
        await pause(300)
        await run('testTap(.5,.5,2);testTap(.01,.01,0)')
        await pause(200)
        if (await run('petFeedback.last.size')) throw Error('False pet hit')
        await run('testTap(.5,.5,0)')
        await until('petFeedback.last.size===1', 15)
        await run('window.inputSubtitle.close()')
        await until('!document.querySelector("[data-chat-input]")', 15)
        await run('testTap(.01,.01,0,2)')
        await pause(200)
        if (await run('!!document.querySelector("[data-chat-input]")')) throw Error('Transparent double click')
        await run('testTap(.5,.5,0,2)')
        await until('document.activeElement.matches("[data-chat-input]")', 15)
        console.log('PASS pet left click, right click, transparent canvas and double-click chat focus')
        const fixture = execFileSync('/usr/bin/swift', [join(__dirname, 'vision-fixture.swift')])
        await run(`(()=>{
          window.captureText=true
          const files=new DataTransfer()
          files.items.add(new File([Uint8Array.from(atob('${fixture.toString('base64')}'),c=>c.charCodeAt(0))],
            'private-file.png',{type:'image/png'}))
          document.querySelector('[data-chat-input]').dispatchEvent(new ClipboardEvent('paste',{clipboardData:files,bubbles:true}))
        })()`)
        await until('document.querySelector(".composer-panel textarea")?.value.includes("8426")', 120)
        await run(`(()=>{
          const change=(el,value)=>{
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value)
            el.dispatchEvent(new Event('input',{bubbles:true}))
          }
          const ocr=document.querySelector('.composer-panel textarea')
          if(!ocr.value.includes('73529') || !ocr.value.includes('连接失败'))throw Error('Vision fixture failed')
          change(ocr,'错误 73529')
          change(document.querySelector('[data-chat-input]'),'怎么处理？')
        })()`)
        await run('document.querySelector("[data-companion-send]").click()')
        await until('!!window.verifiedText && !document.querySelector(".composer-panel img")', 30)
        const frame = await run('window.captureText=false; window.verifiedText')
        if (frame.text !== '怎么处理？\n\n错误 73529' ||
          Object.keys(frame).sort().join(',') !== 'person,request_id,selection,text,type') throw Error('unexpected OCR payload')
        console.log('PASS packaged Vision, edited text only, no image or deleted fields')
        await until('!!window.planQuery && !!document.querySelector(".composer-tools [aria-label=我的约定与专注]")', 40)
        page.send('companion-focus', 'start', 25)
        await until('window.quiet===true', 20)
        await run('document.querySelector(".composer-tools [aria-label=我的约定与专注]").click()')
        await until('document.querySelector(".composer-panel")?.textContent.includes("专注至")', 20)
        if (await run('/收起|设置专注时长/.test(document.querySelector(".composer-panel").textContent)'))
          throw Error('unexpected inline controls')
        page.send('companion-locked', true)
        await until('!document.querySelector(".composer-panel")?.textContent.includes("专注至")', 20)
        page.send('companion-locked', false)
        await until('document.querySelector(".composer-panel")?.textContent.includes("已暂停")', 20)
        page.send('companion-focus', 'end')
        await run('document.querySelector(".composer-tools [aria-label=我的约定与专注]").click()')
        await until('window.quiet===false', 20)
        const reminderButton = label => `Array.from(document.querySelectorAll('.composer-panel button')).find(b=>b.textContent==='${label}')`
        const previewReminder = () => run(`testSocket.onmessage(JSON.stringify({type:'plan-preview', history_uid:planQuery.history_uid,
          kind:'reminder', at:Date.now()+120000, text:'取快递'}))`)
        await previewReminder()
        await until('!!'+reminderButton('授权并检查列表'), 20)
        await run(reminderButton('授权并检查列表')+'.click()')
        await until('document.querySelector(".composer-panel")?.textContent.includes("未创建提醒")', 20)
        if (reminderWrites.length) throw Error('write after denial')
        for (reminderStatus of ['saved', 'unknown']) {
          if (reminderStatus === 'unknown') await previewReminder()
          await until('!!'+reminderButton('授权并检查列表'), 20)
          await run(reminderButton('授权并检查列表')+'.click()')
          await until('!!document.querySelector(".composer-panel select")', 20)
          const saveButton = reminderButton('确认写入一次')
          if (!await run(saveButton+'.disabled')) throw Error('missing list choice')
          await run(`(()=>{
            const select=document.querySelector('.composer-panel select')
            select.value='1'
            select.dispatchEvent(new Event('change',{bubbles:true}))
          })()`)
          await until('!!document.querySelector(".private-list input")', 20)
          if (!await run(saveButton+'.disabled')) throw Error('unconfirmed sync list')
          await run('document.querySelector(".private-list input").click()')
          await until('!'+saveButton+'.disabled',20)
          await run(`(()=>{const save=${saveButton};save.click();save.click()})()`)
          const expected = reminderStatus === 'saved' ? '已添加到提醒事项' : '写入结果未知'
          await until(`document.querySelector(".composer-panel")?.textContent.includes('${expected}')`, 20)
          if (!await run('document.querySelector(".composer-panel").textContent.includes("iCloud / 个人")'))
            throw Error('missing receipt destination')
          await run(reminderButton('关闭')+'.click()')
        }
        if (reminderWrites.length !== 2 || reminderWrites.some(r=>r.grant!==17 || r.index!==1 ||
          !r.privateList || r.text!=='取快递' || r.at%60000 || !r.zone)) throw Error('wrong reminder write')
        console.log('PASS owner controls, focus quiet, lock pause, reminder denial, confirmation and unknown receipt')
        const visible = '!!document.querySelector("[data-chat-input]")'
        page.send('pet-dialog-mode', { visible: false, auto: true })
        await until('!' + visible, 15)
        page.send('companion-focus', 'custom')
        await until('document.activeElement.matches("dialog.focus-dialog[open] input")', 20)
        if (await run(visible)) throw Error('duration editor opened chat')
        const setDuration = n => run(`(()=>{
          const input=document.querySelector(".focus-dialog input")
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'${n}')
          input.dispatchEvent(new Event('input',{bubbles:true}))
        })()`)
        await setDuration(181)
        await until('document.querySelector(".focus-dialog button[type=submit]").disabled', 10)
        await setDuration(1)
        await run('document.querySelector(".focus-dialog button[type=submit]").click()')
        await until('!document.querySelector(".focus-dialog") && quiet', 20)
        await run('window.realClock=Date.now; Date.now=()=>realClock()+61000; true')
        page.send('companion-focus', 'pause')
        await until('document.querySelector("[data-plan-bubble=focus]")?.textContent==="继续专注结束"', 20)
        await run('Date.now=realClock; delete window.realClock')
        if (await run(visible)) throw Error('focus expiry opened chat')
        const clickAction = text => run(`(()=>{
          const button=[...document.querySelectorAll('[data-plan-bubble] button')].find(b=>b.textContent==='${text}')
          const {x,y,width,height}=button.getBoundingClientRect()
          if(document.elementFromPoint(x+width/2,y+height/2)!==button)throw Error('unreachable: ${text}')
          button.click()
        })()`)
        await run(`window.fakePlans=['练琴','唱歌','游泳'].map((text,i)=>({id:String(i),text,at:i+1}))
          testSocket.onmessage(JSON.stringify({...planQuery,rows:fakePlans}))`)
        const due = 'document.querySelector("[data-plan-bubble=followup]")?.textContent==="回复改天结束忽略"'
        await until(due, 20)
        await until('document.querySelectorAll("[data-plan-bubble]").length===2', 15)
        await pause(550)
        await clickAction('结束')
        await until('!document.querySelector("[data-plan-bubble=focus]") && ' + due, 15)
        console.log('PASS separate duration dialog, validation and concurrent focus and followup bubbles')
        if (await run(visible)) throw Error('followup opened chat')
        await pause(550)
        await clickAction('改天')
        await until('document.querySelector(".composer-panel")?.textContent.includes("确认保存") && !document.querySelector("[data-plan-bubble]")', 20)
        await run(reminderButton('取消') + '.click()')
        await until(due, 15)
        await run('window.inputSubtitle.close()')
        await until('!' + visible, 15)
        await pause(550)
        await clickAction('忽略')
        await until('document.querySelector("[data-plan-bubble]")?.closest("[data-bubble-toast]").textContent.includes("唱歌")', 20)
        await pause(550)
        await clickAction('结束')
        await until('fakePlans.length===2 && document.querySelector("[data-plan-bubble]")?.closest("[data-bubble-toast]").textContent.includes("游泳")', 20)
        if (await run(visible)) throw Error('dismissal opened chat')
        await pause(550)
        await clickAction('回复')
        await until(`document.activeElement.matches("[data-chat-input]") && document.activeElement.value==="" &&
          document.querySelector('[aria-label="正在回复约定"] p')?.textContent==="游泳" &&
          document.querySelector("[data-companion-send]")?.disabled`, 20)
        await run(`(()=>{
          window.captureText=true
          delete window.verifiedText
          const el=document.activeElement
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'游了半小时')
          el.dispatchEvent(new Event('input',{bubbles:true}))
        })()`)
        await run('document.querySelector("[data-companion-send]").click()')
        await until(`!!window.verifiedText && !document.querySelector('[aria-label="正在回复约定"]')`, 25)
        const response = await run('window.captureText=false; delete window.fakePlans; window.verifiedText')
        if (response.text!=='游了半小时' || response.followup?.text!=='游泳' || response.followup.id!=='2')
          throw Error('followup question was sent as user input or lost')
        console.log('PASS reply quotes only the selected question, starts empty and sends the answer separately')
        await run('window.inputSubtitle.close()')
        await until('!' + visible, 15)
        console.log('PASS followup bubble reschedules, ignores, ends and opens chat only on request')
        page.send('pet-hover', true)
        await pause(100)
        if (await run(visible)) throw Error('Hover opened the dialog')
        await run('testTap(.5,.5,0)')
        await until(visible, 15)
        await run('window.dispatchEvent(new Event("blur"))')
        page.send('pet-hover', false)
        await pause(530)
        if (!(await run(visible)) || !watching) throw Error('Lost dialog on blur')
        await run(`window.fakePlans=[]
          testSocket.onmessage(JSON.stringify({type:'plan-preview', history_uid:planQuery.history_uid,
            kind:'followup', text:'练琴了吗？'}))`)
        const timeControl = label => `document.querySelector('.plan-time [aria-label="${label}"]')`
        await until('!!' + timeControl('选择日期'), 20)
        await run(timeControl('选择日期') + '.click()')
        await until('!!' + timeControl('下个月'), 20)
        await run(timeControl('下个月') + '.click(); window.dispatchEvent(new Event("blur"))')
        await pause(550)
        if (!(await run(visible)) || !watching) throw Error('Calendar dismissed focus-following dialog')
        await run(`(()=>{
          const day = document.querySelector('.plan-calendar button[aria-pressed]:enabled')
          window.plannedDate = day.getAttribute('aria-label')
          day.click()
        })()`)
        for (const [field, value] of [['时','9'],['分','08']]) {
          await run(`(()=>{
            const input = ${timeControl(field)}
            input.focus()
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'${value}')
            input.dispatchEvent(new Event('input',{bubbles:true}))
            input.blur()
          })()`)
        }
        await run(reminderButton('确认保存') + '.click()')
        await until('planQuery.action?.op==="create" && planQuery.action.at===new Date(plannedDate+"T09:08").getTime()', 20)
        await run('delete window.fakePlans; delete window.plannedDate')
        console.log('PASS focus-following appointment calendar, month navigation and exact local save time')
        await run('document.querySelector("[data-chat-input]").click()')
        if (!(await run(visible))) throw Error('Lost dialog on input click')
        page.send('pet-dialog-dismiss')
        await until('!' + visible, 15)
        await run('testTap(.5,.5,0)')
        await until(visible, 15)
        await run('window.inputSubtitle.close()')
        await until('!' + visible, 15)
        await run('testTap(.5,.5,0)')
        await until(visible, 15)
        await run('testTap(.01,.01,0)')
        await until('!' + visible, 15)
        page.send('focus-chat')
        await until('document.activeElement.matches("[data-chat-input]")', 15)
        page.send('pet-dialog-dismiss')
        await until('!' + visible, 15)
        page.send('pet-dialog-mode', { visible: true })
        await until(visible, 15)
        console.log('PASS pet focus mode uses clicks, ignores hover and keyboard blur, preserves quick chat')
        await run(`(() => {
          const live = window.getLAppAdapter().getModel()
          const blink = live._eyeBlink
          const original = blink.updateParameters
          window.blinkFrames = 0
          blink.updateParameters = function (...args) {
            window.blinkFrames++
            return original.apply(this, args)
          }
          // Mao's sixth expression raises ParamCheek while TapBody #1 keeps it at zero.
          const info = { interaction: { actions: {}, bindings: { hand: { group: 'TapBody', index: 0 } } },
            emotionMap: { joy: 5 } }
          petFeedback.touch(live, 'hand', info, 0, 0)
          if (live._motionManager.getCurrentPriority() !== 3) throw Error('Touch motion missing')
          const p = live._model.getModel().parameters
          const cheek = p.ids.indexOf('ParamCheek')
          const samples = []
          window.touchDone = false
          requestAnimationFrame(function sample() {
            samples.push(p.values[cheek])
            if (live._motionManager.getCurrentPriority() !== 1) return requestAnimationFrame(sample)
            blink.updateParameters = original
            const peak = samples.indexOf(Math.max(...samples))
            window.faded = samples[peak] > .9 && samples.slice(peak).some(v => v > .1 && v < .9)
              && samples.at(-1) < .1
            window.touchDone = true
          })
        })()`)
        await until('window.touchDone', 65)
        if (await run('!window.faded || window.blinkFrames')) throw Error('Abrupt touch transition')
        console.log('PASS touch expression fade and uninterrupted return to idle')
        const saved = join(home, '.dsh-companion/run/active-pet.json')
        if (JSON.parse(readFileSync(saved)).name !== '演示·小猫 01')
          throw Error('Renderer replaced the saved Unicode character on startup')
      }
      if (role === 'Haru') {
        await run(`(() => {
          const model = window.getLAppAdapter().getModel()
          const idle = model.idleMotions.next()
          if (model._modelSetting.getExpressionCount() || idle?.group !== 'Sample' || idle.index !== 0 ||
              model._motionManager.getCurrentPriority() !== 1) throw Error('Sparse motion fallback failed')
        })()`)
        console.log('PASS one playable motion, missing file, no Idle group or expressions')
      }
      console.log('PASS renderer', role)
    }
    await run("localStorage.setItem('companion.character', 'Mao')")
    await win.loadFile(index)
    await until(`window.getLive2DManager?.()?.getModel(0)?._modelSetting?.getModelFileName()==='Haru.moc3'`)
    console.log('PASS character switch survives renderer restart with stale local storage')
    await until('document.querySelector("[data-voice-state]")?.dataset.voiceState==="off"')
    await run('document.querySelector("[data-voice-state]").click()')
    await until('document.querySelector("[data-voice-state]")?.dataset.voiceState==="listening"')
    console.log('PASS VAD', [...loaded].join(','))
    // Send a clipped syllable through the isolated service. The real handler
    // must render a notice without a transcript, interrupt or mic state change.
    await until('window.testSocket?.readyState===1')
    await run(`(()=>{
      window.sentTypes.length=0;
      window.testSocket.send(JSON.stringify({type:'mic-audio-data',audio:Array(1600).fill(0.03)}));
      window.testSocket.send(JSON.stringify({type:'mic-audio-end'}));
    })()`)
    await until(`document.querySelector('[data-bubble-title]')?.textContent.includes('语音太短')`)
    if (
      !(await run(`document.querySelector('[data-voice-state]')?.dataset.voiceState==='listening' &&
        !window.sentTypes.includes('interrupt-signal') &&
        !window.sentTypes.includes('text-input')`))
    )
      throw Error('Rejected speech changed the microphone or submitted a message')
    const layers = await run(`(() => {
      const z = selector => {
        let el = document.querySelector(selector)
        while (el && getComputedStyle(el).zIndex === 'auto') el = el.parentElement
        return el && Number(getComputedStyle(el).zIndex)
      }
      return [z('[data-pet-layer]'), z('[data-bubble-toast]'), z('[data-dialog-layer]')]
    })()`)
    if (!(layers.every(Number.isFinite) && layers[0] < layers[1] && layers[1] < layers[2]))
      throw Error('Incorrect pet, bubble and dialog order: ' + JSON.stringify(layers))
    console.log('PASS pet, bubble and dialog layers', layers)
    console.log('PASS short input bubble and continued listening')
    await until('voiceSessions.at(-1) === true')
    page.send('end-voice-session')
    await until('voiceSessions.at(-1) === false')
    console.log('PASS microphone session prewarm and release signals')
    const historyUid = 'session-' + require('node:crypto').randomUUID()
    const previousUid = await run("sessionStorage.getItem('companion-active')")
    const saved = require('node:events').once(ipcMain, 'history-saved')
    await run(`window.testSocket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({type:'history-saved', history_uid:'${historyUid}'})
    }))`)
    await until(`sessionStorage.getItem('companion-active') === '${historyUid}'`)
    const [saveEvent, savedUid] = await saved
    if (saveEvent.sender !== page || savedUid !== historyUid) throw Error('History save was not forwarded to the main process')
    // Reconnect tests must not try to resume this fictional session.
    await run(previousUid === null
      ? "sessionStorage.removeItem('companion-active')"
      : `sessionStorage.setItem('companion-active', ${JSON.stringify(previousUid)})`)
    console.log('PASS history save reaches the main process with the session ID')
    if (process.env.COMPANION_TEST_NATURAL) {
      const base = 'http://127.0.0.1:' + port
      const headers = { authorization: 'Bearer ' + process.env.COMPANION_KEY }
      const health = async () => (await fetch(base + '/health', { headers })).json()
      for (let i = 0; i < 400 && (await health()).voiceEngine !== 'serena'; i++) await pause(160)
      if ((await health()).voiceEngine !== 'serena') throw Error('Serena warmup failed')
      await run('document.querySelector(".pet-caption-toggle").click()')
      await until('localStorage.getItem("companion.caption-line")==="true"')
      const result = await fetch(base + '/say', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: '[joy]你回来啦！今天是不是有点累了？' }),
      })
      if (result.status !== 202) throw Error('speech request failed')
      await until("window.sentTypes.includes('frontend-playback-complete')", 240)
      await until(
        'document.querySelector("[data-caption-line]")?.textContent==="今天是不是有点累了？"',
      )
      if (
        !(await run(
          '(()=>{const row=document.querySelector("[data-caption-line]");return row.offsetHeight===22 && row.scrollWidth<=row.clientWidth && row.scrollHeight<=row.clientHeight})()',
        ))
      )
        throw Error('caption overflows its line')
      await run('document.querySelector(".pet-caption-toggle").click()')
      await until(
        '!document.querySelector("[data-caption-line]") && document.querySelector("[data-companion-reply]")?.textContent.includes("你回来啦！今天是不是有点累了？")',
      )
      console.log('PASS one-line subtitle toggle and restored full reply')
      await pause(220)
      const status = await health()
      if (!(
        status.naturalChunks > 1 &&
        status.naturalUtterances === 1 &&
        status.playStarts === 1 &&
        status.played === 1 &&
        !status.naturalFailures &&
        !status.busy
      ))
        throw Error(
          'stream, playback or acknowledgement failed ' +
            JSON.stringify([
              status.naturalChunks,
              status.naturalUtterances,
              status.playStarts,
              status.played,
              status.busy,
            ]),
        )
      if (!(status.lastSpeech?.generationMs > 0 && status.lastSpeech.firstPlayMs > 0))
        throw Error('missing synthesis or first playback measurement')
      console.log('PASS speech timing', status.lastSpeech)
      console.log(
        'PASS streamed Serena',
        status.naturalChunks,
        'chunks, one actual muted playback and acknowledgement',
      )
    }
    if (process.env.COMPANION_TEST_MELO) {
      const base = 'http://127.0.0.1:' + port
      const headers = { authorization: 'Bearer ' + process.env.COMPANION_KEY }
      await run(`(() => {
        window.sentTypes.length=0
        window.seenExpressions=[]
        const adapter=window.getLAppAdapter()
        const set=adapter.setExpression.bind(adapter)
        adapter.setExpression=name=>{window.seenExpressions.push(name);return set(name)}
      })()`)
      const result = await fetch(base + '/say', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: '[neutral]我先检查了一下今天的情况。刚开始有点担心会再失败，没想到你一次就过了！现在终于可以放心了。',
        }),
      })
      if (result.status !== 202) throw Error('Melo request failed')
      await until("window.sentTypes.includes('frontend-playback-complete')", 300)
      const changes = await run('new Set(window.seenExpressions).size')
      if (changes < 3) throw Error('Too few live reactions: ' + changes)
      console.log('PASS multiple Live2D reactions with one initial tag, MeloTTS', changes)
      await run(`(() => {
        window.probe = []
        const start = AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start = function (...args) {
          window.probe.push(this.playbackRate.value)
          return start.apply(this, args)
        }
      })()`)
      page.send('reading-control', 'speed', 1.2)
      page.send('reading-control', 'preview')
      await until('window.probe.some(rate => Math.abs(rate - 1.2) < 0.001)')
      page.send('reading-control', 'stop')
      page.send('reading-control', 'speed', 1)
      await run('window.sentTypes.length=0')
      const say = async (text) => {
        const response = await fetch(base + '/say', {
          method: 'POST', headers, body: JSON.stringify({ text }),
        })
        if (response.status !== 202) throw Error('Melo playback test failed')
      }
      await say('先停一下朗读。第二句不应继续播报。第三句也应该保留。')
      await until("sentTypes.includes('audio-play-start')")
      const busy = await fetch(base + '/restart-tts', { method: 'POST', headers })
      if (busy.status !== 409) throw Error('active playback restart was not blocked')
      await run('document.querySelector("[data-stop-reading]").click()')
      await until("sentTypes.includes('stop-reading')")
      await until(`document.querySelector('[data-companion-reply]')?.textContent.includes('第三句')`)
      if (await run("sentTypes.includes('frontend-playback-complete')")) throw Error('false receipt')
      await say('下一轮恢复朗读。')
      await until("sentTypes.includes('frontend-playback-complete')", 160)
      console.log('PASS MeloTTS speed preview, stop during playback and next reply recovery')
    }
    await run('window.beforeProbe = window.testSocket; window.testSocket.close()')
    await until('beforeProbe.readyState === 3')
    page.send('companion-recover')
    await until('window.testSocket !== beforeProbe && window.testSocket.readyState === 1')
    console.log('PASS recovery after socket loss')
    await run('window.beforeProbe = window.testSocket; beforeProbe.onmessage = null')
    page.send('companion-recover')
    await until('window.testSocket !== beforeProbe && window.testSocket.readyState === 1')
    console.log('PASS recovery when an open socket stops responding')
    await require('./caption-line.cjs')(page, run, until)
    await require('./text-submission.cjs')(page, run, until)
    await win.loadFile(index)
    ipcMain.handle('reading-visible', () => true)
    await require('./reading.cjs')(win, index, run, until)
    ipcMain.removeHandler('reading-visible')
    await require('./approval-card.cjs')(win)
    await require('./storage-window.cjs')(home, resources)
    await require('./characters-window.cjs')(home, resources, port)
    await require('./history-window.cjs')(resources)
    win.destroy()
    app.exit(0)
  })
  .catch(fail)
