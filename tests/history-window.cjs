const { BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { join } = require('node:path')

module.exports = async function historyWindow(resources, preview) {
  const win = new BrowserWindow({
    width: 938,
    height: 655,
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  const page = win.webContents
  const run = (script) => page.executeJavaScript(script, true)
  const start = new Date(2026, 11, 23, 10, 24).getTime()
  const row = (i, input, output, speaker, kind = 'text', session = '12345678-a') => ({
    start: start + i * 60000,
    end: start + i * 60000 + 4200,
    input,
    output,
    speaker,
    session,
    kind,
    provider: 'DeepSeek',
    model: 'Flash',
  })
  const rows = [
    row(3, '那我们就从湖边出发吧。', '好，记得带上相机，傍晚的湖面会很漂亮。', {
      role: 'member',
      name: '小林',
      alias: '林同学',
      method: 'auto',
    }),
    row(0, '晚饭吃点什么？', '可以试试番茄意面。', null, 'text', '12345678-b'),
    row(1, '周末去哪里散步？', '可以沿湖走一圈，途中有两处观景台。', {
      role: 'owner',
      method: 'fixed',
    }),
    row(
      2,
      '湖边有适合看夕阳的地方吗？',
      '西岸的木栈道很适合看夕阳，离地铁站也近。',
      { role: 'member', name: '小林', alias: '林同学', method: 'voiceprint' },
      'voice',
    ),
  ]
  const load = async () => {
    await win.loadFile(join(resources, 'companion/history.html'))
    await run('receive(' + JSON.stringify({ rows, skipped: 0 }) + ')')
  }
  const change = (id, value) =>
    run(`$('${id}').value=${JSON.stringify(value)}; $('${id}').dispatchEvent(new Event('input'))`)
  const sizes = () =>
    run(
      `['.content','.item strong'].map(s=>getComputedStyle(document.querySelector(s)).fontSize).concat($('font-value').value)`,
    )
  try {
    await load()
    assert.deepEqual(await sizes(), Array(3).fill('13px'))
    assert.equal(await run("document.querySelectorAll('.item').length"), 2)
    assert.deepEqual(
      await run(
        "Array.from(document.querySelectorAll('.turn .info + .row + .content'), n=>n.textContent)",
      ),
      [rows[2].input, rows[3].input, rows[0].input],
    )
    if (preview) await preview(win)
    await change('search', '林同学')
    assert.equal(await run("document.querySelectorAll('.turn').length"), 3)
    assert.equal(await run("document.querySelector('.match-count').textContent"), '1 / 2')
    await run("document.querySelectorAll('.step')[1].click()")
    assert.match(await run("document.querySelector('.found').textContent"), /自动跟随/)
    await change('kind', 'voice')
    assert.match(await run("document.querySelector('.found').textContent"), /声纹识别/)
    await change('role', 'owner')
    assert.equal(await run("document.querySelectorAll('.item').length"), 0)
    await run("$('reset').click()")
    await change('search', '番茄')
    assert.match(await run("document.querySelector('.found').textContent"), /身份未记录/)
    await run("$('reset').click(); document.querySelector('.item').click()")
    win.setSize(740, 475)
    for (const size of [10, 20, 16]) {
      await change('font-size', size)
      assert.deepEqual(await sizes(), Array(3).fill(size + 'px'))
      assert(
        await run(
          "['footer','header','.thread-body','body'].every(s=>{const n=document.querySelector(s);return n.scrollWidth<=n.clientWidth+1})",
        ),
      )
    }
    await run("$('reset').click()")
    await load()
    assert.deepEqual(await sizes(), Array(3).fill('16px'))
    await run("$('font-default').click()")
    await load()
    assert.deepEqual(await sizes(), Array(3).fill('13px'))
  } finally {
    win.destroy()
  }
}
