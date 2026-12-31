import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const ts = require('../desktop/node_modules/typescript')
function load(file, imports, environment = {}) {
  const js = ts.transpileModule(readFileSync('desktop/src/' + file + '.ts', 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText
  const exports = {}
  Function(
    'exports',
    'require',
    ...Object.keys(environment),
    js,
  )(exports, (key) => imports[key] ?? require(key), ...Object.values(environment))
  return exports
}

test('only a visible main frame can capture and temporary pixels are removed on every result', async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'companion-vision-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  let handler,
    finish,
    permission = 'denied',
    visible = false
  const sender = { mainFrame: {} }
  const event = { sender, senderFrame: sender.mainFrame }
  const calls = []
  const { installVision } = load('main/vision', {
    electron: {
      app: { getPath: () => temp },
      systemPreferences: { getMediaAccessStatus: () => permission },
      ipcMain: {
        handle: (_, fn) => {
          handler = fn
        },
      },
    },
    'node:child_process': {
      execFile(command, args, options, callback) {
        calls.push([command, args.slice(0, -1)])
        writeFileSync(args.at(-1), 'fixture')
        callback(finish)
      },
    },
  })
  installVision({ webContents: sender, isVisible: () => visible })
  assert.ok((await handler(event, null)).error)
  visible = true
  assert.ok((await handler({ ...event, senderFrame: {} }, null)).error)
  assert.ok((await handler(event, new Uint8Array(16 * 1024 * 1024 + 1))).error)
  assert.deepEqual(calls, [])
  finish = Error('user denied')
  assert.match((await handler(event, null)).error, /权限/)
  assert.deepEqual(readdirSync(temp), [])
  permission = 'granted'
  assert.match((await handler(event, null)).error, /取消/)
  assert.deepEqual(readdirSync(temp), [])
  finish = null
  assert.equal((await handler(event, null)).bytes.toString(), 'fixture')
  assert.deepEqual(readdirSync(temp), [])
  assert.equal(calls.length, 3)
  assert.deepEqual(calls[0], ['/usr/sbin/screencapture', ['-i', '-s', '-x', '-t', 'png']])
})

test('drop and paste protect the current draft against late OCR, removal and speaker changes', async () => {
  const { createStore } = require('../desktop/node_modules/zustand/vanilla')
  let speaker, complete
  const calls = [],
    revoked = []
  const { useDraft, prepareImage, removeImage, imageHandlers, canSend, content } = load(
    'renderer/src/services/composer',
    {
      zustand: { create: createStore },
      '@/components/ui/speaker-picker': {
        onSpeakerChange: (fn) => {
          speaker = fn
        },
      },
      '@/components/ui/bubble-toast': { showBubbleToast() {} },
    },
    {
      URL: {
        createObjectURL: () => 'blob:test',
        revokeObjectURL: (url) => revoked.push(url),
      },
      window: {
        electron: {
          ipcRenderer: {
            invoke(name, bytes) {
              calls.push(name)
              if (bytes === null) return { error: '已取消框选' }
              return new Promise((resolve) => {
                complete = resolve
              })
            },
          },
        },
      },
    },
  )
  const state = useDraft.getState
  useDraft.setState({ question: '问题' })
  await prepareImage()
  assert.equal(content(state()), '问题')
  const file = new File(['fixture'], 'private.jpg', { type: 'image/jpeg' })
  const drop = (files) => imageHandlers.onDrop({ dataTransfer: { files }, preventDefault() {} })
  drop([file, file])
  drop([new File(['invalid'], 'a.gif', { type: 'image/gif' })])
  assert.equal(state().image, undefined)
  drop([file])
  assert.equal(canSend(state()), false)
  await new Promise(setImmediate)
  imageHandlers.onPaste({
    clipboardData: { files: [file] },
    preventDefault() {},
  })
  removeImage()
  complete({ text: 'removed' })
  await new Promise(setImmediate)
  assert.equal(content(state()), '问题')
  const pending = prepareImage(file)
  await new Promise(setImmediate)
  speaker({ choice: 'visitor' }, { choice: 'owner' })
  complete({ text: 'private' })
  await pending
  assert.equal(content(state()), '')
  assert.equal(state().image, undefined)
  const current = prepareImage(file)
  await new Promise(setImmediate)
  complete({ text: '' })
  await current
  assert.equal(canSend(state()), false)
  assert.match(state().image.error, /手动输入/)
  speaker({ choice: 'owner' }, { choice: 'visitor' })
  assert.deepEqual(revoked, ['blob:test'])
  assert.deepEqual(calls, Array(4).fill('local-vision'))
})
