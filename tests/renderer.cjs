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
setTimeout(() => fail(Error('renderer timeout')), 60000)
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
    ipcMain.handle('companion-microphone', () => true)
    const selected = { provider: 'test', model: 'test' }
    ipcMain.handle('chat-models', () => ({
      selected,
      models: [{ ...selected, name: 'Test', providerName: 'Test' }],
      source: 'standalone',
    }))
    const win = new BrowserWindow({
      width: 1400,
      height: 900,
      show: false,
      webPreferences: {
        preload: join(out, 'preload/index.js'),
        contextIsolation: true,
        sandbox: false,
        backgroundThrottling: false,
      },
    })
    const page = win.webContents
    page.setAudioMuted(true)
    page.on('console-message', (_, d) => {
      if (d.level === 'error') console.error(d.message.slice(0, 170))
    })
    const base = pathToFileURL(renderer + '/').href
    const shim = `<base href="${base}"><script>
    window.WebSocket=class extends WebSocket {
      constructor(url,protocols){super(url.replace(':12493/',':${Number(port)}/'),protocols)}
    }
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
    const until = async (expr) => {
      for (let i = 0; i < 115; i++) {
        if (await run(expr)) return
        await pause(120)
      }
      throw Error('Timed out: ' + expr + '; loaded: ' + [...loaded].join(','))
    }
    for (const role of ['Mao', 'Haru']) {
      if (role === 'Haru') page.send('switch-character', 'Haru.yaml')
      await until(
        `(()=>{const m=window.getLive2DManager?.()?.getModel(0);return m?._modelSetting?.getModelFileName()==='${role}.moc3'&&m?._userTimeSeconds>0.6})()`,
      )
      console.log('PASS renderer', role)
    }
    await until('document.querySelector("[data-voice-state]")?.dataset.voiceState==="off"')
    await run('document.querySelector("[data-voice-state]").click()')
    await until('document.querySelector("[data-voice-state]")?.dataset.voiceState==="listening"')
    console.log('PASS VAD', [...loaded].join(','))
    win.destroy()
    app.exit(0)
  })
  .catch(fail)
