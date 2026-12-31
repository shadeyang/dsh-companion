const { app, BrowserWindow, clipboard } = require('electron')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { setTimeout: pause } = require('node:timers/promises')

const start = new Date(2026, 11, 23, 10, 24).getTime()
function messages(i, input, output, speakerInfo, inputKind = 'text') {
  const timestamp = start + i * 60000
  return [
    {
      role: 'human',
      content: input,
      timestamp,
      speakerInfo,
      inputKind,
      provider: 'DeepSeek',
      model: 'Flash',
    },
    { role: 'ai', content: output, timestamp: timestamp + 4200 },
  ]
}

async function fixture(resources, test) {
  const { attachHistory } = await import('../portable/history-panel.mjs')
  const root = mkdtempSync(join(tmpdir(), 'history-window-'))
  const dir = join(root, 'run/history')
  mkdirSync(dir, { recursive: true })
  const save = (uid, messages, archived = false) =>
    writeFileSync(
      join(dir, uid + '.json' + (archived ? '.archived' : '')),
      JSON.stringify({ uid, messages }),
    )
  const folder = resources ? join(resources, 'companion') : root
  if (!resources) {
    require('node:child_process').execFileSync('bash', ['scripts/build-history', folder], {
      cwd: join(__dirname, '..'),
    })
  }
  const win = new BrowserWindow({
    width: 938,
    height: 655,
    show: false,
    webPreferences: {
      partition: 'history-window-' + randomUUID(),
      backgroundThrottling: false,
      preload: join(folder, 'history-preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const page = win.webContents
  // The desktop denies web clipboard permission. Only the main process may write.
  page.session.setPermissionCheckHandler(() => false)
  page.session.setPermissionRequestHandler((_, __, done) => done(false))
  const transfers = []
  // Measure JSON payload bytes before IPC serialization, excluding the application shell.
  const channel = {
    ipc: {
      handle: (name, handler) =>
        page.ipc.handle(name, async (...args) => {
          const data = await handler(...args)
          transfers.push({ name, bytes: Buffer.byteLength(JSON.stringify(data)) })
          return data
        }),
    },
    isDestroyed: () => page.isDestroyed(),
    once: (...args) => page.once(...args),
    send: (...args) => page.send(...args),
  }
  let exported
  const notify = attachHistory(
    channel,
    root,
    join(root, 'dsh'),
    (id, text) => {
      exported = { id, text }
      return true
    },
    async (text) => {
      if (process.argv.includes('--system-clipboard')) {
        await clipboard.writeText(text)
        assert.equal(await clipboard.readText(), text)
      }
      void page.executeJavaScript('window.copied = ' + JSON.stringify(text))
    },
  )
  const run = (script) => page.executeJavaScript(script, true)
  async function until(expr) {
    for (let i = 0; i < 300; i++) {
      if (await run(expr)) return
      await pause(10)
    }
    throw Error(
      'history timeout ' + expr + ' ' + (await run('document.body.innerText.slice(0,250)')),
    )
  }
  const load = async () => {
    await win.loadFile(join(folder, 'history.html'))
    await until("!!document.querySelector('.turn')")
  }
  const change = (id, value) =>
    run(`$('${id}').value=${JSON.stringify(value)};
    $('${id}').dispatchEvent(new Event('${['search', 'font-size'].includes(id) ? 'input' : 'change'}'))`)
  const click = (selector) => run(`document.querySelector('${selector}').click()`)
  try {
    await test({
      win,
      save,
      saveGreetings: (state) =>
        writeFileSync(join(root, 'run/proactive-state.json'), JSON.stringify(state)),
      notify,
      run,
      until,
      load,
      change,
      click,
      transfers,
      exported: () => exported,
    })
  } finally {
    win.destroy()
    rmSync(root, { recursive: true, force: true })
  }
}

module.exports = async function historyWindow(resources, preview) {
  await fixture(resources, async ({ win, save, run, until, load }) => {
    const uid = 'session-' + randomUUID()
    const rows = Array.from({ length: 45 }, (_, i) => {
      const pair = messages(i, '重复提交', '测试回复 ' + i)
      pair[0].id = 'input-' + i
      return pair
    }).flat()
    save(uid, rows)
    await load()
    win.webContents.send('history-locate', { uid, inputId: 'input-41' })
    await until("document.querySelector('.turn.found')?.dataset.turn === '41'")
    assert(await run("document.querySelector('.turn.found').textContent.includes('测试回复 41')"))
    console.log('PASS history opens the exact task turn despite identical text')
  })

  await fixture(
    resources,
    async ({ win, save, notify, run, until, load, change, click, exported, transfers }) => {
      const a = 'session-' + randomUUID(),
        b = 'session-' + randomUUID()
      const member = { role: 'member', name: '小林', alias: '林同学' }
      const rows = [
        ...messages(1, '周末去哪里散步？', '## 观景台\n可以沿湖走一圈，途中有两处**观景台**。\n\n- 提醒\n\n```js\nlet x = 1\n```\n\n|位置|\n|---|\n|西岸|\n\n<img src=x onerror=alert(1)>\n\n![预览](https://example.org/x) [链接](javascript:alert(1))', {
          role: 'owner',
          method: 'fixed',
        }),
        ...messages(
          2,
          '湖边有适合看夕阳的地方吗？',
          '西岸的木栈道很适合看夕阳，离地铁站也近。',
          { ...member, method: 'voiceprint' },
          'voice',
        ),
        ...messages(3, '那我们就从湖边出发吧。', '好，记得带上相机，傍晚的**湖面**会很漂亮。', {
          ...member,
          method: 'auto',
        }),
      ]
      save(a, rows)
      save(b, messages(0, '晚饭吃点什么？', '可以试试番茄意面。'))
      save('session-' + randomUUID(), messages(0, '旧会话', '只读归档', null, ''), true)
      const sizes = () =>
        run(
          `['.content','.item strong'].map(s=>getComputedStyle(document.querySelector(s)).fontSize).concat($('font-value').value)`,
        )
      await load()
      assert.deepEqual(await sizes(), Array(3).fill('13px'))
      assert.equal(await run("document.querySelectorAll('.item').length"), 2)
      assert.deepEqual(
        await run(
          "Array.from(document.querySelectorAll('.turn .info + .row + .content'), n=>n.textContent)",
        ),
        [rows[0].content, rows[2].content, rows[4].content],
      )
      assert(await run(`['h2', 'strong', 'ul li', 'pre code', 'table td', '.md-link']
        .every(selector => document.querySelector('.content ' + selector)) &&
        !document.querySelector('.content img, .content [href], .content [onerror]')`))
      await change('search', '湖面')
      await until("document.querySelector('.found .content strong mark')?.textContent === '湖面'")
      await change('search', '')
      await until("!document.querySelector('.content mark')")
      console.log('PASS history formats Markdown, highlights matches and keeps embedded content inert')
      if (preview) await preview(win)
      await change('search', '林同学')
      await until("document.querySelector('.match-count')?.textContent === '1 / 2'")
      assert.equal(await run("document.querySelectorAll('.turn').length"), 3)
      await click('.step:last-of-type')
      await until("document.querySelector('.found')?.textContent.includes('自动跟随')")
      await click('.found .row .copy')
      await until('window.copied === ' + JSON.stringify(rows[4].content))
      await click('.found .content + .row .copy')
      await until('window.copied === ' + JSON.stringify(rows[5].content))
      await click('.found .info .copy')
      await until("window.copied.startsWith('输入')")
      assert(!(await run("window.copied.includes('观景台')")))
      await click('.tools button')
      await until("window.copied.includes('木栈道')")
      assert(!(await run("window.copied.includes('观景台')")))
      await click('.tools button:nth-child(2)')
      await until("window.copied.includes('观景台')")
      await until("document.querySelector('.tools button:nth-child(2)').textContent === '已复制'")
      assert.equal(transfers.filter((t) => t.name === 'history-copy').length, 5)
      await click('.tools button:last-child')
      await until("document.querySelector('.tools button:last-child').textContent === '已导出'")
      assert.equal(exported().id, a.slice(8))
      assert.match(exported().text, /观景台[\s\S]*木栈道[\s\S]*相机/)
      await change('kind', 'voice')
      await until("document.querySelector('.found')?.textContent.includes('声纹识别')")
      await change('role', 'owner')
      await until("!document.querySelector('.item')")
      await click('#reset')
      await change('search', '番茄')
      await until("document.querySelector('.found')?.textContent.includes('身份未记录')")
      await click('#reset')
      await until("document.querySelectorAll('.item').length === 2")
      await click('.item')
      await until("document.querySelectorAll('.turn').length === 3")
      win.setSize(740, 475)
      for (const size of [10, 20, 16]) {
        await change('font-size', size)
        assert.deepEqual(await sizes(), Array(3).fill(size + 'px'))
        assert(
          await run(
            "['footer','header','.thread-body','body','.thread-head'].every(s=>{const n=document.querySelector(s);return n.scrollWidth<=n.clientWidth+1})",
          ),
        )
      }
      await load()
      assert.deepEqual(await sizes(), Array(3).fill('16px'))
      await click('#font-default')
      await load()
      assert.deepEqual(await sizes(), Array(3).fill('13px'))
      await change('search', '湖')
      await until("!!document.querySelector('.found')")
      const pos = await run(
        "document.querySelector('.thread-body').scrollTop=95;document.querySelector('.thread-body').scrollTop",
      )
      assert(pos > 0)
      const bodies = () => transfers.filter((t) => t.name === 'history-body').length
      const before = bodies()
      save(b, messages(5, '湖岸', '新消息'))
      await notify(b)
      await until("document.querySelectorAll('.item').length === 2")
      assert.equal(bodies(), before)
      assert.equal(await run("document.querySelector('.thread-body').scrollTop"), pos)
      await click('.step:last-of-type')
      await until("document.querySelector('.match-count')?.textContent === '2 / 3'")
      await run("document.querySelector('.thread-body').scrollTop=" + pos)
      save(a, [...rows, ...messages(6, '再去湖边', '继续')])
      await notify(a)
      await until("document.querySelectorAll('.turn').length === 4")
      assert.equal(await run("document.querySelector('.thread-body').scrollTop"), pos)
      assert.equal(await run("$('search').value"), '湖')
      const revision = await run('visible.revision')
      await click('#refresh')
      await until('visible.revision !== ' + revision)
      await until("document.querySelector('.thread-body').scrollTop === " + pos)
      await click('#reset')
      await change('scope', 'archived')
      await until("document.querySelector('.turn')?.textContent.includes('只读归档')")
      const count = transfers.length
      await notify(a)
      assert.equal(transfers.length, count)
      assert.match(await run("document.querySelector('.turn').textContent"), /身份未记录/)
    },
  )
  await fixture(
    resources,
    async ({ save, saveGreetings, load, change, until, click, run, exported }) => {
      save('session-' + randomUUID(), messages(1, '普通对话', '普通回复'))
      const log = [
        { at: start, reason: '空闲问候已送达' },
        { at: start + 5000, reason: '未收到送达确认' },
      ]
      saveGreetings({ log })
      await load()
      await change('kind', 'proactive')
      await until(
        "$('count').textContent === '1 条问候匹配' && document.querySelector('.found time')",
      )
      assert.equal(await run("document.querySelector('.turn').textContent"), '2026-12-23 10:24:00')
      assert.equal(await run("document.querySelectorAll('.item').length"), 1)
      const at = start + 60000
      saveGreetings({
        log: [...log, { at, reason: '定时问候已送达' }],
        recent: [{ time: at, text: '湖边早安', topic: '不应展示' }],
      })
      await until(
        "document.querySelectorAll('.turn').length === 2 && document.querySelector('.found')?.textContent.includes('湖边早安')",
      )
      assert.doesNotMatch(
        await run("$('detail').innerText"),
        /普通对话|不应展示|未收到送达确认|未记录/,
      )
      await click('.found .copy')
      await until("window.copied === '湖边早安'")
      await change('search', '湖边')
      await until("document.querySelector('.found mark')?.textContent === '湖边'")
      await click('.tools button')
      await until("window.copied === '2026-12-23 10:25:00\\n湖边早安'")
      await click('.tools button:nth-child(2)')
      await until("window.copied.endsWith('10:24:00')")
      await click('.tools button:last-child')
      await until("document.querySelector('.tools button:last-child').textContent === '已导出'")
      assert.match(exported().text, /已送达的主动问候[\s\S]*湖边早安[\s\S]*10:24:00/)
      console.log('PASS delivered greetings in history dropdown, live refresh, copy and export')
    },
  )
}

async function benchmark(size) {
  await fixture(null, async ({ win, save, notify, load, run, change, click, until, transfers }) => {
    const uid = 'session-' + randomUUID()
    let first
    for (let i = 0; i < size; i++) {
      const rows = Array.from({ length: 40 }, (_, j) =>
        messages(
          i * 40 + j,
          '会话' +
            i +
            ' 第' +
            j +
            '轮 ' +
            (i === 0 && [1, 39].includes(j) ? '远处的灯塔' : '周末去哪里散步？'),
          '可以沿湖走一圈，途中有两处观景台。'.repeat(4),
        ),
      ).flat()
      if (!i) first = rows
      save(!i ? uid : 'session-' + randomUUID(), rows)
    }
    const begin = performance.now()
    await load()
    const open = performance.now() - begin
    const bytes = transfers.reduce((sum, t) => sum + t.bytes, 0)
    assert.deepEqual(
      transfers.map((t) => t.name),
      ['history-list', 'history-body'],
    )
    assert.equal(await run("document.querySelectorAll('.turn').length"), 20)
    assert(!(await run("document.body.innerText.includes('灯塔')")))
    const searchStart = performance.now()
    for (const q of ['远', '远处', '远处的灯塔']) await change('search', q)
    await until("document.querySelector('.match-count')?.textContent === '1 / 2'")
    const search = performance.now() - searchStart
    assert.equal(transfers.length, 4)
    await click('.step:last-of-type')
    await until("document.querySelector('.found')?.dataset.turn === '39'")
    await click('.tools button')
    await until("window.copied?.includes('第39轮')")
    assert.equal(await run("window.copied.split('输入\\n').length - 1"), 2)
    await click('.tools button:nth-child(2)')
    await until("window.copied.split('输入\\n').length === 41")
    const before = transfers.length
    save(uid, [...first, ...messages(size * 40, '再去远处的灯塔', '出发')])
    await notify(uid)
    await until("document.querySelector('.match-count')?.textContent === '2 / 3'")
    assert.equal(await run("document.querySelector('.found').dataset.turn"), '39')
    const update = transfers.slice(before)
    assert.deepEqual(
      update.map((t) => t.name),
      ['history-list', 'history-body'],
    )
    win.setSize(740, 475)
    await change('font-size', 20)
    await until('innerWidth === 740')
    assert(
      await run(
        "['.thread-head','.thread-body','.actions','#pages','aside'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1})",
      ),
    )
    await click('.pager button:last-child')
    await until("document.querySelector('.turn')?.dataset.turn === '40'")
    await click('#reset')
    await until(
      "document.querySelectorAll('#pages button').length === 2 && !!document.querySelector('.pager')",
    )
    await click('#pages button:last-child')
    await until(
      "result.page === 1 && document.querySelector('.turn')?.textContent.includes('会话' + " +
        (size - 30) +
        " + ' 第0轮')",
    )
    await click('#pages button')
    await until(
      "result.page === 0 && document.querySelector('.turn')?.textContent.includes('会话0 第0轮')",
    )
    await click('#font-default')
    console.log({ size, openMs: Math.round(open), bytes, searchMs: Math.round(search), update })
  })
}

if (process.argv[1]?.endsWith('history-window.cjs')) {
  setTimeout(() => {
    console.error('History test timeout')
    app.exit(1)
  }, 45000).unref()
  const home = mkdtempSync(join(tmpdir(), 'history-electron-'))
  app.setPath('userData', home)
  app.on('window-all-closed', () => {})
  app.setActivationPolicy('accessory')
  app
    .whenReady()
    .then(async () => {
      await module.exports()
      if (process.argv.includes('--bench')) for (const size of [50, 500]) await benchmark(size)
      console.log('History window checks passed')
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => {
      rmSync(home, { recursive: true, force: true })
      app.exit(process.exitCode || 0)
    })
}
