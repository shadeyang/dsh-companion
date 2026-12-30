import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const require = createRequire(import.meta.url)
const ts = require('../desktop/node_modules/typescript')
function load(file, mocks = {}, window, localStorage) {
  const source = readFileSync('desktop/src/' + file + '.ts', 'utf8')
  const api = {}
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  Function('exports', 'require', '__dirname', 'window', 'localStorage', outputText)(
    api, name => mocks[name] ?? require(name), '.', window, localStorage,
  )
  return api
}
const actions = load('main/desktop-actions')

test('shortcuts start disabled, retry only failed registrations and unregister owned keys', () => {
  const keys = new Map()
  let blocked = true
  const calls = []
  const shortcuts = new actions.DesktopShortcuts({
    register(key, fn) {
      if (blocked && key.endsWith('I')) return false
      if (blocked && key.endsWith('S')) throw Error('unavailable')
      assert(!keys.has(key))
      keys.set(key, fn)
      return true
    },
    unregister(key) { assert(keys.delete(key)) },
  }, action => calls.push(action), () => {})
  assert.deepEqual(shortcuts.settings(), [])
  shortcuts.restore(['chat', 'toggle', 'stop', 'unknown'])
  assert.equal(keys.size, 1)
  assert.equal(shortcuts.rows()[0].failed, true)
  shortcuts.toggle('stop')
  shortcuts.toggle('stop')
  blocked = false
  shortcuts.retry()
  assert.equal(shortcuts.rows().some(row => row.failed), false)
  for (const fn of keys.values()) fn()
  assert.deepEqual(calls, ['toggle', 'chat', 'stop'])
  const original = keys.get('CommandOrControl+Alt+I')
  shortcuts.retry()
  assert.equal(keys.size, 3)
  assert.notEqual(keys.get('CommandOrControl+Alt+I'), original)
  for (const row of shortcuts.rows().filter(item => item.enabled)) shortcuts.toggle(row.action)
  assert.equal(keys.size, 0)
  assert.equal(shortcuts.rows().length, 3)
})

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'companion-display-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const prefs = join(root, 'pet-window.json')
  const primary = { id: 1, scaleFactor: 2, workArea: { x: 0, y: 25, width: 1440, height: 860 } }
  const other = { id: 2, scaleFactor: 1, workArea: { x: -1080, y: -240, width: 1080, height: 1880 } }
  const displays = [primary, other]
  const screen = Object.assign(new EventEmitter(), {
    getPrimaryDisplay: () => primary, getAllDisplays: () => displays,
  })
  const app = Object.assign(new EventEmitter(), { getPath: () => root, focus() {} })
  const ipcMain = new EventEmitter()
  const keys = new Map()
  const sent = []
  class BrowserWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      send: (...args) => sent.push(args), isDestroyed: () => false, setWindowOpenHandler() {},
    })
    loadFile() {}
    isDestroyed() { return false }
    setBounds(value) { this.bounds = { ...value } }
    setIgnoreMouseEvents(value) { this.ignore = value }
    setFocusable(value) { this.focusable = value }
    setAlwaysOnTop() {}
    isFocused() { return this.focused }
    focus() { this.focused = this.focusable }
    isMinimized() { return false }
    isVisible() { return this.visible }
    hide() { this.visible = false }
    show() { this.visible = true }
  }
  const globalShortcut = { register(key, fn) { keys.set(key.at(-1), fn); return true } }
  const { WindowManager } = load('main/window-manager', {
    electron: { app, ipcMain, BrowserWindow, screen, globalShortcut },
    '@electron-toolkit/utils': { is: {} }, './desktop-actions': actions,
    './window-layer': { setCompanionLayer() {} },
  })
  function start() {
    ipcMain.removeAllListeners()
    const manager = new WindowManager(() => {})
    const win = manager.createWindow({})
    const send = (channel, ...args) => {
      const event = { sender: win.webContents }
      ipcMain.emit(channel, event, ...args)
      return event.returnValue
    }
    return { manager, win, send }
  }
  return { prefs, primary, other, displays, screen, keys, sent, start }
}

test('negative origins, mixed DPI, disconnect, restart, reconnect and reset keep separate dialog positions', t => {
  const { prefs, primary, other, displays, screen, start } = setup(t)
  const position = { x: 11, y: 12, width: 1440, height: 860 }
  writeFileSync(prefs, JSON.stringify({ dialog: { visible: true, position } }))
  const { manager, win, send } = start()
  manager.desktopMenu().find((item) => item.label === '移到显示器').submenu[1].click()
  assert.deepEqual(win.bounds, other.workArea)
  assert.equal(send('pet-dialog-settings').position, undefined)
  const secondary = { ...position, x: -72 }
  send('pet-dialog-settings', { visible: true, position: secondary }, 2)
  other.scaleFactor = 1.5
  other.workArea.width = 720
  screen.emit('display-metrics-changed')
  assert.equal(win.bounds.width, 720)
  displays.pop()
  screen.emit('display-removed')
  assert.deepEqual(win.bounds, primary.workArea)
  assert.deepEqual(send('pet-dialog-settings', { visible: false }, 2), { visible: true, position })
  win.emit('closed')
  assert.equal(screen.listenerCount('display-removed'), 0)
  const restarted = start()
  assert.equal(restarted.send('get-pet-display'), 1)
  displays.push(other)
  screen.emit('display-added')
  assert.deepEqual(restarted.win.bounds, other.workArea)
  assert.deepEqual(restarted.send('pet-dialog-settings').position, secondary)
  restarted.manager.desktopMenu().find((item) => item.label === '恢复桌宠与对话框位置和大小').click()
  assert.deepEqual(restarted.send('pet-dialog-settings'), { visible: true, position: undefined })
  restarted.manager.desktopMenu().find((item) => item.label === '移到显示器').submenu[0].click()
  assert.deepEqual(restarted.send('pet-dialog-settings').position, position)
  assert.deepEqual(actions.fitWindow({ x: -2000, y: 999, width: 900, height: 900 }, primary.workArea),
    { x: 0, y: 25, width: 900, height: 860 })
})

test('forced passthrough blocks mouse chat, allows keyboard recovery and respects prompts', t => {
  const { prefs, keys, sent, start } = setup(t)
  writeFileSync(prefs, JSON.stringify({ mouse: true, shortcuts: ['chat', 'toggle', 'stop'] }))
  const { manager, win, send } = start()
  manager.updateComponentHover('live2d-model', true)
  send('quick-chat')
  assert.equal(sent.length, 0)
  keys.get('I')()
  assert.equal(win.focused && win.ignore && win.visible, true)
  assert.deepEqual(sent.pop(), ['focus-chat'])
  keys.get('P')()
  assert.equal(win.visible, false)
  manager.show()
  assert.equal(win.visible, true)
  keys.get('S')()
  assert.deepEqual(sent.pop(), ['reading-control', 'stop'])
  const release = manager.suspendPetForPrompt()
  keys.get('I')()
  assert.equal(sent.length, 0)
  release()
  send('toggle-force-ignore-mouse')
  send('quick-chat')
  assert.deepEqual(sent.pop(), ['focus-chat'])
})

test('model positions migrate once and stay local to a display, preserving scale and click settings', () => {
  const storage = new Map([['companion.model.Mao', '{"position":{"x":1,"y":0},"scale":0.8}']])
  const ipcRenderer = new EventEmitter()
  const { modelPrefs, saveModel } = load('renderer/src/utils/pet-settings', {}, {
    api: { petDisplay: () => 1 }, electron: { ipcRenderer }, dispatchEvent() {},
  }, { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) })
  saveModel('Mao', { pointerInteractive: false })
  ipcRenderer.emit('pet-desktop', {}, 2, false)
  assert.equal(modelPrefs('Mao').position, undefined)
  saveModel('Mao', { position: { x: -1, y: -1 } })
  saveModel('Mao', { position: undefined, scale: 1 })
  assert.equal(modelPrefs('Mao').position, undefined)
  ipcRenderer.emit('pet-desktop', {}, 1, false)
  assert.deepEqual(modelPrefs('Mao'), { position: { x: 1, y: 0 }, scale: 1, pointerInteractive: false })
})

test('shortcut edits preserve enabled state and roll back duplicates and OS conflicts', () => {
  const registered = new Map()
  const create = () => new actions.DesktopShortcuts({
    register(key, fn) {
      if (key === 'Alt+X' || registered.has(key)) return false
      registered.set(key, fn)
      return true
    },
    unregister(key) { assert(registered.delete(key)) },
  }, () => {}, () => {})
  const shortcuts = create()
  const edit = key => shortcuts.replace('chat', key)
  assert.equal(actions.shortcutKey({ code: 'KeyA', shift: true }), undefined)
  assert.equal(actions.shortcutKey({ code: 'KeyA', alt: true, shift: true }), 'Alt+Shift+A')
  assert.equal(actions.shortcutKey({ code: 'Digit2', alt: true }), 'Alt+2')
  assert.equal(actions.shortcutKey({ code: 'F4', alt: true }), 'Alt+F4')
  assert.match(edit('A'), /有效/)
  assert.match(edit('CommandOrControl+Alt+P'), /显示或隐藏桌宠/)
  assert.equal(edit('Alt+Shift+A'), '')
  assert.equal(registered.size, 0)
  shortcuts.toggle('chat')
  assert.match(edit('Alt+X'), /不可用/)
  assert.deepEqual([...registered.keys()], ['Alt+Shift+A'])
  assert.equal(edit('Alt+2'), '')
  assert.deepEqual([...registered.keys()], ['Alt+2'])
  registered.clear()
  const restarted = create()
  restarted.restore(shortcuts.settings(), shortcuts.keySettings())
  assert.deepEqual([...registered.keys()], ['Alt+2'])
  assert.equal(restarted.keySettings().chat, 'Alt+2')
  assert.equal(restarted.reset('chat'), '')
  assert.equal(restarted.keySettings().chat, 'CommandOrControl+Alt+I')
})

test('follow focus persists the mode and dialog position but never transient hover', t => {
  const { sent, start } = setup(t)
  const { manager, send, win } = start()
  const position = { x: 40, y: -30, width: 1000, height: 700 }
  send('pet-dialog-settings', { visible: false, position }, 1)
  assert.equal(manager.dialogMenu().submenu[2].checked, true)
  manager.dialogMenu().submenu[1].click()
  const settings = { visible: false, auto: true, position }
  assert.deepEqual(sent.pop(), ['pet-dialog-mode', settings])
  manager.updateComponentHover('live2d-model', true)
  manager.updateComponentHover('input-subtitle', true)
  manager.updateComponentHover('live2d-model', false)
  manager.updateComponentHover('input-subtitle', false)
  assert.deepEqual(sent, [])
  assert.equal(manager.shortcutMenuItem().label, '全局快捷键…')
  assert.equal(manager.shortcutMenuItem().submenu, undefined)
  win.show()
  win.getNativeWindowHandle = () => Buffer.alloc(8)
  let outside
  manager.watchOutside = (_handle, cb) => { outside = cb }
  send('pet-dialog-active', true)
  win.emit('blur')
  assert.deepEqual(sent, [])
  if (process.platform === 'darwin') {
    const stale = outside
    outside()
    assert.deepEqual(sent.pop(), ['pet-dialog-dismiss'])
    assert.equal(outside, undefined)
    send('pet-dialog-active', true)
    stale()
    assert.deepEqual(sent, [])
    send('pet-dialog-active', false)
    assert.equal(outside, undefined)
  }
  assert.deepEqual(send('pet-dialog-settings'), settings)
  const restarted = start()
  assert.equal(restarted.manager.dialogMenu().submenu[1].checked, true)
  restarted.manager.dialogMenu().submenu[0].click()
  assert.deepEqual(restarted.send('pet-dialog-settings'), { visible: true, position })
})
