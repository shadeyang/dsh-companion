import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const ts = require('../desktop/node_modules/typescript')
function load(name, inject = {}) {
  const src = readFileSync(new URL('../desktop/src/' + name, import.meta.url), 'utf8')
  const output = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  Function(
    'require',
    'exports',
    '__dirname',
    output,
  )((id) => inject[id] ?? require(id), exports, '/test/out/main')
  return exports
}
const voice = () => load('renderer/src/utils/audio-manager.ts')
test('10ms envelope closes during rests across TTS and device sample rates', () => {
  const { speechEnvelope, sampleAt } = voice()
  for (const rate of [16000, 22050, 44100, 48000]) {
    const pcm = new Float32Array(rate * 2)
    pcm.fill(0.045, Math.floor(rate * 0.25), Math.floor(rate * 0.7))
    pcm.fill(-0.09, rate, Math.floor(rate * 1.5))
    const { mouth, step } = speechEnvelope(pcm, rate)
    for (const t of [-0.01, 0, 0.15, 0.8, 0.93, 1.6, 2.1]) assert.equal(sampleAt(mouth, step, t), 0)
    for (const t of [0.29, 0.6, 1.17, 1.44]) assert.ok(sampleAt(mouth, step, t) > 0.5)
  }
})

test('audio output clock survives a dropped render frame, interrupt stops the source and closes the mouth', async (t) => {
  let context,
    stops = 0
  class FakeAudio {
    constructor() {
      context = this
    }
    state = 'running'
    currentTime = 0
    outputLatency = 0.15
    baseLatency = 0.005
    async decodeAudioData() {
      return {
        duration: 1,
        sampleRate: 16000,
        getChannelData: () => {
          const pcm = new Float32Array(16000)
          pcm.fill(0.1, 1600, 4800)
          return pcm
        },
      }
    }
    createBufferSource() {
      return {
        connect() {},
        disconnect() {},
        start() {},
        stop() {
          stops++
        },
      }
    }
  }
  const original = globalThis.AudioContext
  globalThis.AudioContext = FakeAudio
  t.after(() => {
    if (original) globalThis.AudioContext = original
    else delete globalThis.AudioContext
  })
  const { audioManager } = voice()
  const started = Promise.withResolvers()
  const task = audioManager.play('AA==', started.resolve)
  await started.promise
  context.currentTime = 0.2
  assert.equal(audioManager.mouthFrame().open, 0)
  context.currentTime = 0.41
  assert.equal(audioManager.mouthFrame().open, 1)
  context.currentTime = 0.82
  assert.equal(audioManager.mouthFrame().open, 0)
  audioManager.stopCurrentAudioAndLipSync()
  assert.equal(await task, false)
  assert.equal(stops, 1)
  assert.equal(audioManager.mouthFrame().open, 0)
  assert.equal(audioManager.mouthFrame(), null)
})

test('microphone goes directly to macOS once, without Companion prompts or opening a camera', async () => {
  let ask = 0,
    status = 'not-determined',
    accept = false,
    prompts = 0
  const listeners = {}
  let invoke, check, request
  const { installMicPolicy, requestMic } = load('main/permissions.ts', {
    './prompt': {
      showPrompt: async () => {
        prompts++
      },
      withPrompt: async (fn) => fn(),
    },
    electron: {
      systemPreferences: {
        getMediaAccessStatus: () => status,
        askForMediaAccess: async (kind) => {
          assert.equal(kind, 'microphone')
          ask++
          status = accept ? 'granted' : 'denied'
          return accept
        },
      },
      ipcMain: {
        handle(_, fn) {
          invoke = fn
        },
        on(name, fn) {
          listeners[name] = fn
        },
      },
    },
  })
  const wc = {
    mainFrame: {},
    on() {},
    isDestroyed: () => false,
    getURL: () => 'file:///test/out/renderer/index.html',
    session: {
      setPermissionCheckHandler(fn) {
        check = fn
      },
      setPermissionRequestHandler(fn) {
        request = fn
      },
    },
  }
  installMicPolicy({ webContents: wc })
  const event = { sender: wc, senderFrame: wc.mainFrame }
  const permit = (mediaTypes) => {
    let result
    request(
      wc,
      'media',
      (ok) => {
        result = ok
      },
      { isMainFrame: true, mediaTypes },
    )
    return result
  }
  assert.equal(ask, 0)
  assert.equal(await invoke({ ...event, senderFrame: {} }), false)
  assert.equal(await invoke(event, true), false)
  assert.equal(ask, 0)
  assert.equal(await invoke(event), false)
  assert.equal(ask, 1)
  assert.equal(permit(['audio']), false)
  for (const block of ['denied', 'restricted', 'unknown']) {
    status = block
    assert.equal(await requestMic(), false)
  }
  assert.equal(ask, 1)
  status = 'not-determined'
  accept = true
  const pending = requestMic()
  assert.equal(requestMic(), pending)
  assert.equal(await pending, true)
  assert.equal(await invoke(event), true)
  assert.equal(ask, 2)
  assert.equal(permit(['audio']), true)
  assert.equal(permit(['audio', 'video']), false)
  assert.equal(permit(['video']), false)
  assert.equal(check(wc, 'media', 'file://', { isMainFrame: false, mediaType: 'audio' }), false)
  listeners['companion-mic-pause'](event)
  assert.equal(permit(['audio']), false)
  assert.equal(await invoke(event, true), true)
  listeners['companion-mic-stop'](event)
  assert.equal(await invoke(event, true), false)
  assert.equal(ask, 2)
  status = 'denied'
  assert.equal(permit(['audio']), false)
  assert.equal(prompts, 0)
})

test('returning to pet mode restores floating level across spaces without covering native panels', () => {
  const { WindowManager } = load('main/window-manager.ts', {
    './window-layer': load('main/window-layer.ts'),
    electron: {
      app: { getPath: () => '/test/no-profile' },
      ipcMain: { on() {} },
      screen: { getPrimaryDisplay: () => ({ workArea: { width: 1200, height: 800 } }) },
    },
    '@electron-toolkit/utils': { is: { dev: false } },
  })
  const manager = new WindowManager()
  manager.save = () => {}
  let layer, spaces
  manager.contentWindow = {
    isDestroyed: () => false,
    isFullScreen: () => false,
    isMaximized: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 900, height: 600 }),
    setAlwaysOnTop: (...args) => {
      layer = args
    },
    setVisibleOnAllWorkspaces: (...args) => {
      spaces = args
    },
    webContents: { send() {}, isDestroyed: () => false },
    setBounds() {},
    setBackgroundColor() {},
    setOpacity() {},
    setWindowButtonVisibility() {},
    setFocusable() {},
    setIgnoreMouseEvents() {},
    setMenuBarVisibility() {},
    setSkipTaskbar() {},
    setMovable() {},
    setResizable() {},
  }
  manager.setWindowMode('pet')
  assert.deepEqual(layer, [true, 'floating', 0])
  if (process.platform === 'darwin') assert.deepEqual(spaces, [true, { visibleOnFullScreen: true }])
  manager.setWindowMode('window')
  assert.deepEqual(layer, [false])
  manager.setWindowMode('pet')
  assert.deepEqual(layer, [true, 'floating', 0])
  const release = manager.suspendPetForPrompt()
  manager.setWindowMode('window')
  release()
  assert.deepEqual(layer, [false])
})

test('pending sheets lower the pet and ignore delayed hover and mouse events until the last release', () => {
  const { WindowManager } = load('main/window-manager.ts', {
    './window-layer': load('main/window-layer.ts'),
    electron: { app: { getPath: () => '/test/no-profile' }, ipcMain: { on() {} } },
    '@electron-toolkit/utils': { is: { dev: false } },
  })
  const manager = new WindowManager()
  const state = {}
  manager.contentWindow = {
    isDestroyed: () => false,
    setFocusable: (value) => {
      state.focusable = value
    },
    setAlwaysOnTop: (value, level, offset) => {
      state.top = value
      state.layer = [level, offset]
    },
    setIgnoreMouseEvents: (value, options) => {
      state.ignore = value
      state.forward = options?.forward
    },
  }
  manager.updateComponentHover('input', true)
  assert.equal(state.ignore, false)
  const end = manager.suspendPetForPrompt(),
    second = manager.suspendPetForPrompt()
  manager.setIgnoreMouseEvents(false)
  manager.updateComponentHover('input', true)
  end()
  end()
  assert.equal(state.ignore, true)
  assert.equal(state.top, false)
  assert.equal(state.focusable, false)
  second()
  assert.equal(state.ignore, true)
  assert.equal(state.forward, true)
  assert.equal(state.top, true)
  assert.deepEqual(state.layer, ['floating', 0])
  manager.updateComponentHover('input', true)
  assert.equal(state.ignore, false)
  manager.forcedPassthrough = true
  manager.suspendPetForPrompt()()
  manager.updateComponentHover('input', true)
  assert.equal(state.ignore, true)
})

test('confirmation cards do not lower the pet or take focus, and fail closed on errors, abort and timeout', async () => {
  const { EventEmitter } = await import('node:events')
  const app = new EventEmitter()
  let holds = 0,
    action,
    instance
  class Owner extends EventEmitter {
    constructor(options) {
      super()
      instance = this
      assert.equal(options.webPreferences.nodeIntegration, false)
      assert.equal(options.webPreferences.sandbox, true)
      assert.equal(options.show, false)
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler() {},
        executeJavaScript: async (script) => {
          if (script !== 'window.result') return 155
          if (action === 'error') throw Error('failed')
          if (action === 'close') this.emit('closed')
          if (action === 'timeout') return new Promise(() => {})
          return 0
        },
      })
    }
    getBounds() {
      return { x: 0, y: 0, width: 400, height: 155 }
    }
    setBounds() {}
    setAlwaysOnTop(...args) {
      this.layer = args
    }
    setVisibleOnAllWorkspaces() {}
    async loadURL() {}
    showInactive() {
      this.shown = true
    }
    isDestroyed() {
      return this.dead
    }
    destroy() {
      this.dead = true
      this.emit('closed')
    }
  }
  const display = () => ({ workArea: { x: 0, y: 0, width: 900, height: 700 } })
  const api = load('main/prompt.ts', {
    './window-layer': load('main/window-layer.ts'),
    electron: {
      app,
      BrowserWindow: Owner,
      screen: { getDisplayMatching: display, getDisplayNearestPoint: display },
    },
  })
  const parent = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    getContentBounds: () => display().workArea,
    getBounds: () => display().workArea,
    webContents: Object.assign(new EventEmitter(), {
      executeJavaScript: async () => null,
      getZoomFactor: () => 1,
    }),
  })
  api.installPromptGuard(() => {
    holds++
    return () => {
      holds--
    }
  }, parent)
  const opts = { message: 'mock', buttons: ['申请', '取消'], cancelId: 1 }
  for (action of ['close', 'timeout', 'error', 'accept']) {
    const result = await api.showPrompt(opts, 30)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(result.response, action === 'accept' ? 0 : 1)
    assert.equal(instance.dead, true)
    assert.equal(instance.shown, true)
    assert.deepEqual(instance.layer, [true, 'floating', 1])
    assert.equal(holds, 0)
  }
  assert.equal((await api.showPrompt({ ...opts, signal: AbortSignal.abort() })).response, 1)
  await assert.rejects(
    api.withPrompt(async () => {
      assert.equal(holds, 1)
      throw Error('denied')
    }),
  )
  assert.equal(holds, 0)
})

test('a deliberate provider change commits once without a second approval and ignores unknown routes', async (t) => {
  const original = globalThis.fetch
  t.after(() => {
    globalThis.fetch = original
  })
  let prompts = 0,
    posts = 0,
    invoke
  const deep = { provider: 'deepseek-account', model: 'a', name: 'A', providerName: 'D' }
  const other = { provider: 'other', model: 'a', name: 'A', providerName: 'O' }
  globalThis.fetch = async (url, options) => {
    if (options.method === 'POST') posts++
    return {
      ok: true,
      json: async () => ({
        models: [deep, other],
        selected: posts ? other : deep,
        source: 'desktop',
      }),
    }
  }
  const { ChatModels } = load('main/chat-models.ts', {
    electron: {
      ipcMain: {
        handle(_, fn) {
          invoke = fn
        },
        removeHandler() {},
      },
      BrowserWindow: { getAllWindows: () => [] },
    },
    './prompt': {
      showPrompt: async () => {
        prompts++
        return { response: 0 }
      },
    },
  })
  const main = new ChatModels(() => {})
  await main.refresh()
  assert.deepEqual((await invoke({}, { ...other, model: 'missing' })).selected, deep)
  assert.equal(posts, 0)
  assert.deepEqual((await invoke({}, other)).selected, other)
  assert.deepEqual((await invoke({}, other)).selected, other)
  assert.equal(prompts, 0)
  assert.equal(posts, 1)
  assert.equal(main.menu().submenu.filter((i) => i.checked).length, 1)
  main.dispose()
})

test('duplex rejects delayed speaker PCM but admits a different voice', () => {
  const { playbackMatch } = voice()
  let seed = 13
  const noise = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647 - 0.5
  }
  const pcm = Float32Array.from({ length: 16000 }, noise)
  const echo = pcm.slice(8500, 9012).map((x) => 0.04 * x + noise() * 0.002)
  assert(playbackMatch(echo, pcm, 12000))
  assert(
    !playbackMatch(
      echo.map((x) => x + noise() * 0.2),
      pcm,
      12000,
    ),
  )
  assert(!playbackMatch(new Float32Array(512), pcm, 12000))
})

test('the subtitle clock stops in silence, follows the device and reserves completion for drain', () => {
  const { speechClock, speechEnvelope } = voice()
  const samples = new Float32Array(32000)
  samples.fill(0.1, 0, 8000)
  samples.fill(0.1, 20000, 28000)
  const clock = speechClock(speechEnvelope(samples, 16000))
  assert.equal(clock(-1), 0)
  assert.equal(clock(0.75), clock(1.1))
  assert.ok(clock(1.6) > clock(1.1))
  assert.ok(clock(2.1) < 1 && clock(2.1) > 0.99)
})

test('a turn shows the received ASR input and reveals only played prefixes, including multiple packets per caption', () => {
  const { SpokenTurn } = load('renderer/src/utils/spoken-turn.ts')
  const turn = new SpokenTurn()
  turn.begin('a')
  turn.receive('a', '刚才说到哪里了？', 'voice')
  turn.receive('old', '上个问题', 'text')
  turn.add('a', 0, '第一段。第二段！')
  turn.add('a', 0, '重复')
  turn.add('a', 2, '[第三段](https://example.org) 🎉')
  const first = turn.bind('a', 0, '', 0, 0.5)
  const next = turn.bind('a', 0, '', 0.5, 1)
  assert.equal(turn.snapshot().input, '刚才说到哪里了？')
  assert.equal(turn.snapshot().total, 9)
  assert.equal(turn.snapshot().reply, '')
  first(0.5)
  assert.equal(turn.snapshot().reply, '第')
  first(1)
  first(1)
  assert.equal(turn.snapshot().reply, '第一段。')
  assert.equal(turn.snapshot().played, 3)
  next(1)
  turn.bind('a', 2)(1, true)
  turn.finish('a')
  assert.equal(turn.snapshot().reply, '第一段。第二段！[第三段](https://example.org) 🎉')
  assert.equal(turn.snapshot().played, 6)
  assert.equal(turn.snapshot().missed, true)
})

test('same-ID retries, interruptions, old packets and silent tails cannot inflate playback counts', () => {
  const { SpokenTurn } = load('renderer/src/utils/spoken-turn.ts')
  const turn = new SpokenTurn()
  turn.begin('a')
  turn.receive('a', '问题', 'text')
  const stale = turn.bind('a', 0, '这句会被重试')
  stale(0.4)
  turn.retry('a')
  const active = turn.bind('a', 0, '本轮回复')
  stale(1)
  assert.equal(turn.snapshot().input, '问题')
  assert.equal(turn.snapshot().reply, '')
  active(0.5)
  turn.interrupt()
  const before = turn.snapshot()
  active(1)
  turn.finish('a')
  turn.add('a', 1, '旧队列')
  assert.equal(turn.snapshot(), before)
  assert.equal(before.reply, '本轮')
  assert.equal(before.played, 2)
  assert.equal(before.interrupted, true)
  turn.begin('b')
  active(1)
  assert.equal(turn.snapshot().input, '')
  turn.add('b', 0, '你好')
  turn.finish('b')
  assert.equal(turn.snapshot().reply, '你好')
  assert.equal(turn.snapshot().played, 0)
  turn.begin()
  assert.equal(turn.snapshot(), undefined)
})

test('short subtitle lead never drives the played counter, repeats text, or leaks buffered phrases', () => {
  const { SpokenTurn } = load('renderer/src/utils/spoken-turn.ts')
  const turn = new SpokenTurn()
  turn.begin('lead')
  const tick = turn.bind('lead', 0, '一二三四五六七八九十。')
  turn.add('lead', 1, '下一句。')
  tick(0, false, 0.2)
  assert.equal(turn.snapshot().reply, '一二')
  assert.equal(turn.snapshot().played, 0)
  tick(0.2, false, 0.9)
  assert.equal(turn.snapshot().reply, '一二三四五')
  assert.equal(turn.snapshot().played, 2)
  tick(0.4, false, 0.4)
  assert.equal(turn.snapshot().reply, '一二三四五')
  assert.equal(turn.snapshot().played, 4)
  tick(0.85, false, 0.999999)
  assert.equal(turn.snapshot().reply, '一二三四五六七八九十。')
  assert.equal(turn.snapshot().played, 8)
  tick(1)
  assert.equal(turn.snapshot().played, 10)
  assert.equal(turn.snapshot().total, 13)
  const second = turn.bind('lead', 1)
  second(0.34, false, 0.7)
  turn.interrupt()
  second(1)
  assert.equal(turn.snapshot().reply, '一二三四五六七八九十。下一')
  assert.equal(turn.snapshot().played, 11)
})

test('lookahead stays in its own audio span and silent fallback does not claim previewed letters', () => {
  const { SpokenTurn } = load('renderer/src/utils/spoken-turn.ts')
  const turn = new SpokenTurn()
  turn.begin('span')
  const a = turn.bind('span', 0, '一二三四五六七。', 0, 0.55)
  a(0.4, false, 0.99999)
  assert.equal(turn.snapshot().reply, '一二三')
  a(1)
  const b = turn.bind('span', 0, '', 0.55, 1)
  b(0.1, false, 0.89)
  assert.equal(turn.snapshot().played, 4)
  b(1, true)
  turn.finish('span')
  assert.equal(turn.snapshot().reply, '一二三四五六七。')
  assert.equal(turn.snapshot().played, 4)
  assert.equal(turn.snapshot().missed, true)
})

test('progressive output schedules chunks contiguously and cancels every outstanding source', async (t) => {
  const { audioManager, AudioFeed } = voice()
  const original = globalThis.AudioContext
  const starts = [],
    stops = []
  globalThis.AudioContext = class {
    state = 'running'
    currentTime = 0
    async decodeAudioData() {
      return {
        duration: 0.64,
        sampleRate: 16000,
        getChannelData: () => new Float32Array(10240).fill(0.07),
      }
    }
    createBufferSource() {
      return {
        connect() {},
        disconnect() {},
        start(t) {
          starts.push(t)
        },
        stop() {
          stops.push(1)
        },
      }
    }
  }
  t.after(() => {
    globalThis.AudioContext = original
  })
  const feed = new AudioFeed(3)
  const playback = audioManager.play('AA==', () => {}, undefined, feed)
  feed.push('AA==')
  feed.push('AA==')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(starts.length, 3)
  assert.equal(starts[1], starts[0] + 0.64)
  assert.equal(starts[2], starts[1] + 0.64)
  audioManager.stopCurrentAudioAndLipSync()
  assert.equal(await playback, false)
  feed.push('AA==')
  assert.equal(stops.length, 3)
  assert.equal(audioManager.mouthFrame().open, 0)
})

test('reaction holds across packets, superseded cues and interrupted turns never flash', () => {
  const { ExpressionPacer } = load('renderer/src/utils/expression-pacer.ts')
  const actor = new ExpressionPacer()
  assert.equal(actor.update('a', 0, 0), 0)
  assert.equal(actor.update('a', 300, 2), undefined)
  assert.equal(actor.update('a', 900, 1), undefined)
  assert.equal(actor.update('a', 1799), undefined)
  assert.equal(actor.update('a', 1800), 1)
  assert.equal(actor.update('a', 2300, 3), undefined)
  assert.equal(actor.update('a', 2700, 1), undefined)
  assert.equal(actor.update('a', 4000), undefined)
  assert.equal(actor.update('a', 4300, 2), 2)
  assert.equal(actor.update('a', 4400, 3), undefined)
  assert.equal(actor.update('b', 4450, 0), 0)
  assert.equal(actor.update('b', 8000), undefined)
})

test('only a fresh live audio feed reserves initial time for late packets', () => {
  const { AudioFeed } = voice()
  const feed = new AudioFeed(5)
  const now = performance.now()
  assert(feed.startupDelay(now) > 0.3)
  assert.equal(feed.startupDelay(now + 500), 0.025)
  feed.push('second packet')
  assert.equal(feed.startupDelay(now), 0.025)
  const done = new AudioFeed(1)
  done.push(undefined, true)
  assert.equal(done.startupDelay(), 0.025)
})
