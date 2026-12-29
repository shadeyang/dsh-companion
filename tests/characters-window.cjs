const assert = require('node:assert/strict')
const { join } = require('node:path')
const { mkdirSync, renameSync, existsSync, readFileSync, writeFileSync } = require('node:fs')
const ts = require('../desktop/node_modules/typescript')
const { BrowserWindow, nativeImage } = require('electron')
const { setTimeout: pause } = require('node:timers/promises')
module.exports = async (home, resources, port) => {
  const root = join(home, '.dsh-companion'),
    payload = join(resources, 'companion')
  const trash = join(home, '.Trash')
  mkdirSync(trash, { recursive: true })
  const previousHome = process.env.HOME
  process.env.HOME = home
  let window
  const open = { canceled: true, file: '' }
  const modules = {
    electron: {
      BrowserWindow: class extends BrowserWindow {
        show() {
          window = this
        }
      },
      dialog: {
        showSaveDialog: async () => ({ canceled: true }),
        showOpenDialog: async () =>
          open.canceled ? { canceled: true } : { canceled: false, filePaths: [open.file] },
        showMessageBox: async () => ({ response: 1 }),
      },
      shell: {
        trashItem: async (path) => {
          const target = join(trash, path.split('/').pop())
          renameSync(path, target)
          return target
        },
        showItemInFolder: () => {},
      },
      app: { getPath: () => join(home, 'Downloads') },
      nativeImage,
    },
    './window-layer': { setCompanionLayer() {} },
    '../../../portable/characters.mjs': await import('../portable/characters.mjs'),
    '../../../portable/character-package.mjs': await import('../portable/character-package.mjs'),
    '../../../portable/trash.mjs': await import('../portable/trash.mjs'),
  }
  const { rememberActive } = modules['../../../portable/characters.mjs']
  const src = readFileSync('desktop/src/main/characters.ts', 'utf8')
  const compiled = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const output = {}
  Function('require', 'exports', compiled)(
    (id) => modules[id] || require(id),
    output,
  )
  try {
    // The pet may have switched to Haru while rendering; name Mao so that
    // Haru can be removed without hitting the in-use guard.
    mkdirSync(join(root, 'run'), { recursive: true })
    writeFileSync(join(root, 'run/active-pet.json'), JSON.stringify({ name: 'Mao' }))
    await output.openCharacters(root, payload, {
      available: () => true,
      install: async () => ({ ok: true }),
      switchTo: (name) => {
        rememberActive(root, name)
      },
      preview: {
        bundle: join(resources, 'app.asar/out/preview/preview.js'),
        core: join(resources, 'app.asar.unpacked/out/renderer/libs/live2dcubismcore.js'),
      },
    })
    const run = (code) => window.webContents.executeJavaScript(code, true)
    window.webContents.on('console-message', (details) => {
      if (details.level === 'error' || details.level === 'warning')
        console.error('[char]', details.level, String(details.message).slice(0, 300))
    })
    const until = async (code, tries = 80) => {
      for (let i = 0; i < tries; i++) {
        if (await run(code)) return true
        await pause(50)
      }
      const note = await run('document.getElementById("info")?.textContent')
      throw Error('timeout: ' + code + ' | ' + note)
    }
    assert((await run('document.querySelectorAll(".row").length')) >= 2)
    assert(await run('!!document.querySelector("input.pick")'))
    assert(await run('!!document.querySelector("#canvas")'))
    assert(await run('document.querySelector(".group").textContent.includes("公共角色")'))
    console.log('PASS character list, source groups and the live preview stage')

    // The chat tags are the expressions the model itself has, not a fixed
    // emotion list picked in the window.
    const spec = JSON.parse(
      readFileSync(join(root, 'assets/live2d-models/Mao/Mao.model3.json'), 'utf8'),
    )
    const names = (spec.FileReferences.Expressions || []).map((item) => item.Name)
    assert(names.length > 0)
    const { listCharacters } = modules['../../../portable/characters.mjs']
    const maoRow = listCharacters(root, payload).find((entry) => entry.name === 'Mao')
    assert.deepEqual(maoRow.model.expressions, names)
    for (const [index, name] of names.entries())
      assert.equal(maoRow.model.emotionMap[name.toLowerCase()], index)
    const row = await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Mao"))continue;return row.querySelector(".status").textContent}return ""})()',
    )
    assert(row.includes(names.length + ' 个表情'))
    assert(row.includes('2 个动作'))
    console.log('PASS chat tags follow the expressions of the model')

    // A completed import must also unlock the window, not only a cancelled one.
    const { exportCharacter } = modules['../../../portable/character-package.mjs']
    const maoModel = JSON.parse(readFileSync(join(root, 'assets/model_dict.json'), 'utf8')).find(
      (m) => m.name === 'Mao',
    )
    const zip = join(root, 'Mao-package.zip')
    await exportCharacter({
      dir: join(root, 'assets/live2d-models/Mao'),
      name: 'Mao',
      out: zip,
      model: maoModel,
    })
    open.canceled = false
    open.file = zip
    const beforeImport = await run('document.querySelectorAll(".row").length')
    await run('document.getElementById("import").click()')
    await until('document.getElementById("info").textContent.startsWith("已导入角色")')
    assert((await run('document.querySelectorAll(".row").length')) > beforeImport)
    assert(await run('document.getElementById("info").textContent.includes("Mao-2")'))
    open.canceled = true
    console.log('PASS a completed import leaves the window usable')

    // A cancelled import must not leave the window locked.
    await run('document.getElementById("import").click()')
    await pause(400)
    assert((await run('document.getElementById("info").textContent')) !== '正在处理…')
    const usable = await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Haru"))continue;for(const b of row.querySelectorAll("button"))if(b.textContent==="切换"){b.click();return true}}return false})()',
    )
    assert(usable)
    await until('document.getElementById("info").textContent.includes("已切换到")')
    console.log('PASS a cancelled import leaves the window usable')
    await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Mao"))continue;for(const b of row.querySelectorAll("button"))if(b.textContent==="切换"){b.click();return true}}return false})()',
    )
    await until(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Mao"))continue;return !!row.querySelector(".tag.live")}return false})()',
    )

    // The preview renders the character in use without joining the session.
    await until('!!window.CompanionPreview', 200)
    // Polling the page every few milliseconds keeps the renderer too busy to
    // finish loading the model, so the check waits between calls.
    let loaded = false
    for (let attempt = 0; attempt < 60 && !loaded; attempt++) {
      loaded = await run('window.CompanionPreview.status().ready===true')
      if (!loaded) await pause(250)
    }
    assert(loaded)
    const shown = await run('window.CompanionPreview.status().url')
    assert(shown.endsWith('/live2d-models/Mao/Mao.model3.json'))
    const health = await (
      await fetch('http://127.0.0.1:' + port + '/health', {
        headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
      })
    ).json()
    assert.equal(health.clients, 1)
    console.log('PASS the preview shows the character in use and opens no second peer')

    // The canvas must stay square and end above the expression buttons, even
    // when the window is as small as it can get.
    const geometry = () =>
      run(
        '(()=>{const c=document.getElementById("canvas").getBoundingClientRect();const b=document.getElementById("stage-expr").getBoundingClientRect();return {cw:c.width,ch:c.height,cb:c.bottom,et:b.top}})()',
      )
    for (const [width, height] of [
      [1020, 700],
      [860, 520],
    ]) {
      window.setSize(width, height)
      await pause(300)
      const box = await geometry()
      assert(box.ch > 0, 'canvas has a size at ' + width + 'x' + height)
      assert(Math.abs(box.cw - box.ch) <= 1, 'canvas stays square at ' + width + 'x' + height)
      assert(box.cb <= box.et + 1, 'canvas ends above the expression list at ' + width + 'x' + height)
    }
    window.setSize(1020, 700)
    await pause(300)
    console.log('PASS the preview canvas stays square and above the expression buttons')

    // The wheel zooms, dragging pans and reset returns to the fitted view.
    const rect = await run(
      '(()=>{const r=document.getElementById("canvas").getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height}})()',
    )
    await run(
      `(()=>{const c=document.getElementById("canvas");c.dispatchEvent(new WheelEvent("wheel",{deltaY:-400,clientX:${rect.left + rect.width * 0.3},clientY:${rect.top + rect.height * 0.3},bubbles:true,cancelable:true}))})()`,
    )
    const zoomed = await run('window.CompanionPreview.view()')
    assert(zoomed.zoom > 1.2, 'wheel zooms in: ' + JSON.stringify(zoomed))
    const x0 = rect.left + rect.width / 2
    const y0 = rect.top + rect.height / 2
    await run(
      `(()=>{const c=document.getElementById("canvas");
        c.dispatchEvent(new MouseEvent("mousedown",{button:0,clientX:${x0},clientY:${y0},bubbles:true,cancelable:true}));
        c.dispatchEvent(new MouseEvent("mousemove",{clientX:${x0 + 60},clientY:${y0 + 30},bubbles:true,cancelable:true}));
        c.dispatchEvent(new MouseEvent("mouseup",{button:0,clientX:${x0 + 60},clientY:${y0 + 30},bubbles:true,cancelable:true}));})()`,
    )
    const panned = await run('window.CompanionPreview.view()')
    assert(
      panned.panX !== zoomed.panX || panned.panY !== zoomed.panY,
      'drag pans the view: ' + JSON.stringify(panned),
    )
    await run('document.getElementById("viewReset").click()')
    const reset = await run('window.CompanionPreview.view()')
    assert.deepEqual(reset, { zoom: 1, panX: 0, panY: 0 })
    await run('document.getElementById("viewIn").click()')
    assert((await run('window.CompanionPreview.view().zoom')) > 1)
    await run('document.getElementById("viewReset").click()')
    console.log('PASS the preview can zoom and pan, and reset to fit')

    // Choosing an expression of the character on stage plays it in the preview.
    const chips = await run('document.querySelectorAll("#stage-expr button").length')
    assert(chips > 0)
    await run('document.querySelector("#stage-expr button").click()')
    let played = ''
    for (let attempt = 0; attempt < 40 && !played; attempt++) {
      played = await run('window.CompanionPreview.status().expression || ""')
      if (!played) await pause(100)
    }
    assert(played.length > 0)
    assert(
      (await run('document.getElementById("stage-note").textContent')).includes('正在预览表情'),
    )
    console.log('PASS choosing an expression plays it on the preview stage')

    // Motion groups are listed under the expressions and play in the preview.
    const motionButtons = await run('document.querySelectorAll("#stage-motions button").length')
    assert(motionButtons > 0)
    const firstMotion = await run('document.querySelector("#stage-motions button").textContent')
    await run('document.querySelector("#stage-motions button").click()')
    let playedMotion = ''
    for (let attempt = 0; attempt < 40 && !playedMotion; attempt++) {
      playedMotion = await run('window.CompanionPreview.status().motion || ""')
      if (!playedMotion) await pause(100)
    }
    assert.equal(playedMotion, firstMotion)
    assert(
      (await run('document.getElementById("stage-note").textContent')).includes('正在播放动作'),
    )
    console.log('PASS choosing a motion plays it on the preview stage')

    await run('document.getElementById("edit-areas").click()')
    await pause(400)
    const count = await run('document.querySelectorAll("#areas div").length')
    assert(count > 0, 'preview highlights native or estimated regions')
    await run(`(()=>{
      const get=id=>document.getElementById(id), c=get('canvas'), r=c.getBoundingClientRect()
      get('target').value='hand'
      get('target').onchange()
      get('entry').selectedIndex=1
      get('entry').onchange()
      get('try-entry').click()
      window.tapSample=(type,u,v)=>c.dispatchEvent(new MouseEvent(type,{button:0,
        clientX:r.left+r.width*u,clientY:r.top+r.height*v,bubbles:true,cancelable:true}))
    })()`)
    const readNote = () => run('document.getElementById("stage-note").textContent')
    assert.match(await readNote(), /正在试播/)
    await run(`document.getElementById('mark').click()
      tapSample('mousedown',.32,.22);tapSample('mousemove',.68,.72);tapSample('mouseup',.68,.72)`)
    assert.match(await readNote(), /已标注手部/)
    assert.equal(await run('window.CompanionPreview.view().panX'), 0)
    await run("tapSample('mousedown',.5,.45);tapSample('mouseup',.5,.45)")
    await pause(650)
    assert.match(await readNote(), /手部（手工标注）.*#1/)
    await run("tapSample('mousedown',.01,.01);tapSample('mouseup',.01,.01)")
    await pause(650)
    assert.match(await readNote(), /未命中/)
    await run('document.getElementById("save-areas").click()')
    await pause(500)
    const notice = await run('document.getElementById("info").textContent')
    assert.match(notice, /已保存点击区域/)
    const saved = JSON.parse(readFileSync(join(root,'assets/model_dict.json'),'utf8')).find(m=>m.name==='Mao')
    assert.equal(saved.interaction.zones[0].part,'hand')
    assert.equal(saved.interaction.bindings.hand.index,0)
    console.log('PASS preview highlights, marks, tries, hits and saves a region and ignores transparency')

    const switched = await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Haru"))continue;for(const b of row.querySelectorAll("button"))if(b.textContent==="切换"){b.click();return true}}return false})()',
    )
    assert(switched)
    await until(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Haru"))continue;return !!row.querySelector(".tag.live")}return false})()',
    )
    const live = await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(row.querySelector(".tag.live"))return row.querySelector(".name").textContent}return ""})()',
    )
    assert(live.startsWith('Haru'))
    assert.equal(await run('document.querySelectorAll(".tag.live").length'), 1)
    console.log('PASS the in-use marker follows the character that was switched to')

    // Hand the in-use marker back so that Haru can be removed below.
    await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Mao"))continue;for(const b of row.querySelectorAll("button"))if(b.textContent==="切换"){b.click();return true}}return false})()',
    )
    await until(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Mao"))continue;return !!row.querySelector(".tag.live")}return false})()',
    )

    await run(
      '(()=>{const s=document.getElementById("search");s.value="Haru";s.dispatchEvent(new Event("input"))})()',
    )
    assert.equal(await run('document.querySelectorAll(".row").length'), 1)
    await run(
      '(()=>{const s=document.getElementById("search");s.value="";s.dispatchEvent(new Event("input"))})()',
    )
    assert((await run('document.querySelectorAll(".row").length')) >= 2)
    await run(
      '(()=>{const s=document.getElementById("sort");s.value="size";s.dispatchEvent(new Event("change"))})()',
    )
    assert(await run('document.querySelectorAll(".row").length >= 2'))
    console.log('PASS search and sort')

    await run('document.querySelector("input.pick").click()')
    assert(!(await run('document.getElementById("bulkRemove").disabled')))
    assert(!(await run('document.getElementById("bulkExport").disabled')))
    console.log('PASS batch actions follow the selection')

    const dir = join(root, 'assets/live2d-models/Haru')
    assert(existsSync(dir))
    const clicked = await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Haru"))continue;for(const b of row.querySelectorAll("button"))if(b.textContent==="删除"){b.click();return true}}return false})()',
    )
    assert(clicked)
    await until('!!document.querySelector(".trash")')
    assert(!existsSync(dir))
    assert(await run('document.querySelector(".trash .line").textContent.includes("Haru")'))
    console.log('PASS removal is recorded in the recycle bin')

    // A character that is no longer installed shows an empty stage.
    const emptied = await run(
      '(()=>{for(const row of document.querySelectorAll(".row")){if(!row.querySelector(".name").textContent.startsWith("Haru"))continue;row.click();return true}return false})()',
    )
    assert(emptied)
    await until('document.getElementById("stage").classList.contains("empty")')
    assert(await run('getComputedStyle(document.getElementById("canvas")).visibility==="hidden"'))
    assert(
      await run('document.getElementById("stage-note").textContent.includes("还没装到本机")'),
    )
    console.log('PASS a character that is not installed shows an empty stage')

    await run('document.querySelector(".trash button").click()')
    await until('!document.querySelector(".trash")')
    assert(existsSync(join(dir, 'Haru.model3.json')))
    console.log('PASS a removed character is restored from the trash')
  } finally {
    process.env.HOME = previousHome
  }
}
