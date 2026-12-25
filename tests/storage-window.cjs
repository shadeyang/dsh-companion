const assert = require('node:assert/strict')
const { join } = require('node:path')
const { readFileSync, mkdirSync, writeFileSync, renameSync, existsSync } = require('node:fs')
const ts = require('../desktop/node_modules/typescript')
const { BrowserWindow } = require('electron')
const { setTimeout: pause } = require('node:timers/promises')
module.exports = async (home, resources) => {
  const root = join(home, 'cleanup-fixture'),
    payload = join(resources, 'companion')
  const asr = join(root, 'voice/asr')
  mkdirSync(asr, { recursive: true })
  writeFileSync(join(asr, '.verified.json'), '{}')
  writeFileSync(join(asr, 'model.int8.onnx'), 'sample')
  let window,
    locked = false,
    restored = false
  const modules = {
    electron: {
      BrowserWindow: class extends BrowserWindow {
        show() {
          window = this
        }
      },
      shell: {
        trashItem: async (p) => {
          assert.equal(p, asr)
          renameSync(p, join(root, 'mock-trash'))
        },
      },
    },
    './window-layer': { setCompanionLayer() {} },
    '../../../portable/storage.mjs': await import('../portable/storage.mjs'),
    '../../../portable/trash.mjs': await import('../portable/trash.mjs'),
  }
  const src = readFileSync('desktop/src/main/storage.ts', 'utf8')
  const compiled = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const output = {}
  Function(
    'require',
    'exports',
    'fetch',
    compiled,
  )(
    (id) => modules[id] || require(id),
    output,
    async () => ({ ok: true, json: async () => ({ busy: false }) }),
  )
  await output.openStorage(root, payload, {
    available: () => !locked,
    lock: (v) => (locked = v),
    download: () => {
      restored = true
    },
  })
  const run = (code) => window.webContents.executeJavaScript(code, true)
  assert(await run('document.querySelector("#submit").disabled'))
  await run('document.querySelector("input").click();document.querySelector("#submit").click()')
  assert(existsSync(asr))
  assert(await run('document.querySelector("#submit").textContent==="移入废纸篓"'))
  await run('document.querySelector("#submit").click()')
  for (let i = 0; i < 80 && !(await run('!!document.querySelector("label button")')); i++)
    await pause(50)
  assert(!existsSync(asr))
  await run('document.querySelector("label button").click();true')
  for (let i = 0; i < 30 && !restored; i++) await pause(50)
  assert(restored && !locked)
  console.log('PASS storage review, isolated move and restore')
}
