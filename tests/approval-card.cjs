// Render the real approval panel without putting a live prompt on the user's desktop.
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { setTimeout: pause } = require('node:timers/promises')
const { BrowserWindow, app, screen } = require('electron')
const ts = require('../desktop/node_modules/typescript')

module.exports = async (parent) => {
  const ready = Promise.withResolvers()
  const modules = {
    electron: {
      app,
      screen,
      BrowserWindow: class extends BrowserWindow {
        showInactive() {
          ready.resolve(this)
        }
      },
    },
  }
  function load(name) {
    const src = readFileSync('desktop/src/main/' + name + '.ts', 'utf8')
    const compiled = ts.transpileModule(src, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText
    const output = {}
    Function('require', 'exports', compiled)((id) => modules[id] || require(id), output)
    modules['./' + name] = output
    return output
  }
  load('window-layer')
  const prompt = load('prompt')
  prompt.installPromptGuard(() => () => {}, parent)
  const { reviewDSH } = load('tool-approval')
  const cwd = '/tmp/companion/work'
  const reason = '核对当前工作区的示例文件'
  const command = 'cat example.txt\n' + 'echo "<strong>示例</strong>"\n'.repeat(45)
  const options = reviewDSH(
    {
      cwd,
      nonce: randomUUID(),
      session: 'session-' + randomUUID(),
      approval: randomUUID(),
      tool: 'bash',
      speakerId: 'owner',
      speakerScope: 'owner',
      preset: 'workspace-write',
      args: { command },
      reason,
    },
    cwd,
  )
  const controller = new AbortController()
  const reply = prompt.showPrompt({ ...options, signal: controller.signal }, 10000)
  try {
    const card = await Promise.race([
      ready.promise,
      reply.then(() => {
        throw Error('Approval panel did not open')
      }),
    ])
    const run = (code) => card.webContents.executeJavaScript(code)
    const inspect = async () =>
      await run(
        "({text:document.body.innerText,open:document.querySelector('#toggle').getAttribute('aria-expanded'),bottom:document.querySelector('footer').getBoundingClientRect().bottom,height:innerHeight,buttons:Array.from(document.querySelectorAll('footer button'),b=>b.innerText)})",
      )
    const collapsed = await inspect()
    assert.equal(collapsed.open, 'false')
    assert.ok(collapsed.text.includes(reason))
    assert.doesNotMatch(collapsed.text, /cat example|只需在一处选择/)
    assert.deepEqual(collapsed.buttons, ['拒绝', '仅允许这一次', '当前会话允许'])
    assert.ok(collapsed.bottom <= collapsed.height + 1)
    for (const open of [true, false]) {
      await run("document.getElementById('toggle').click()")
      for (let i = 0; i < 30; i++) {
        await pause(50)
        const height = card.getBounds().height
        if (open ? height > collapsed.height : height === collapsed.height) break
      }
      const state = await inspect()
      assert.equal(state.open, String(open))
      assert.ok(state.text.includes(reason))
      assert.equal(state.text.includes('只需在一处选择'), open)
      assert.ok(state.bottom <= state.height + 1)
      if (open) {
        assert.ok(state.height > collapsed.height)
        assert.equal(
          await run("document.querySelector('#args').textContent"),
          options.disclosure.code,
        )
        assert.ok(
          await run(
            "!document.querySelector('strong') && document.querySelector('#payload').scrollHeight>document.querySelector('#payload').clientHeight",
          ),
        )
      } else assert.equal(state.height, collapsed.height)
    }
    console.log('PASS approval details expand and collapse, reason and buttons remain visible')
  } finally {
    controller.abort()
    assert.equal((await reply).response, -1)
  }
}
