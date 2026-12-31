import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as zlib from 'node:zlib'
import { speakerSnapshot } from '../plugin/peer.mjs'
import { Dialogue } from '../plugin/agent.mjs'
import { conversations, HistoryIndex, turns } from '../portable/conversations.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'test-history-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const history = join(root, 'run/history')
  const sessions = join(root, 'dsh')
  const dialog = new Dialogue({}, history)
  t.after(() => dialog.close())
  return { root, history, sessions, dialog }
}

test('turn history records input method, submission time and the actual model for each turn', async (t) => {
  const { root, history, sessions, dialog } = fixture(t)
  const t1 = Date.now() - 20000
  dialog.inputId = randomUUID()
  dialog.lastUsed = { provider: 'one', model: 'original', secret: 'never-copy' }
  const speakerInfo = { role: 'member', method: 'voiceprint', name: '小林', alias: '林同学' }
  dialog.remember(
    '语音问题',
    '第一条回复',
    {},
    { timestamp: new Date(t1).toISOString(), kind: 'voice', speakerInfo },
  )
  dialog.inputId = randomUUID()
  dialog.lastUsed = { provider: 'two', model: 'next' }
  dialog.remember(
    '文字问题',
    '第二条回复',
    {},
    { timestamp: new Date(t1 + 5000).toISOString(), kind: 'text' },
  )
  writeFileSync(join(history, 'session-' + randomUUID() + '.json'), '{')
  const { rows, skipped } = await conversations(root, sessions)
  assert.equal(skipped, 1)
  assert.deepEqual(rows[1].speaker, speakerInfo)
  assert.equal(rows[0].speaker, null)
  assert.deepEqual(
    rows.map((r) => [r.start, r.kind, r.model, r.input, r.output]),
    [
      [t1 + 5000, 'text', 'next', '文字问题', '第二条回复'],
      [t1, 'voice', 'original', '语音问题', '第一条回复'],
    ],
  )
  assert(!JSON.stringify(rows).includes('never-copy'))
  assert(rows[1].end > t1)
  await dialog.close()
  dialog.archive(dialog.record.uid)
  assert.equal((await conversations(root, sessions)).rows.length, 0)
  assert.equal((await conversations(root, sessions, true)).rows.length, 2)
})
test('ambiguous old turns never acquire an invented model or input method', () => {
  const row = { text: '继续', model: 'model', start: 12300, end: 12500 }
  const [r] = turns(
    [
      { role: 'human', content: '继续', timestamp: 12500 },
      { role: 'ai', content: '好', timestamp: 12500 },
    ],
    [row, row],
  )
  assert.deepEqual([r.kind, r.start, r.model], ['', 0, ''])
})
test(
  'legacy metadata matches only the same DSH turn, including concatenated frames',
  { skip: !zlib.zstdCompressSync },
  async (t) => {
    const { root, sessions, dialog } = fixture(t)
    dialog.remember('继续', '答案', {})
    const id = dialog.record.uid
    const path = join(sessions, 'workspace', id)
    mkdirSync(path, { recursive: true })
    const start = Date.now() - 4200
    const frame = (a) => zlib.zstdCompressSync(JSON.stringify(a) + '\n')
    const user = {
      type: 'user/message',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: '继续' }] },
    }
    writeFileSync(
      join(path, 'session.v4.jsonl.zstd'),
      Buffer.concat([
        frame({ type: 'session', id }),
        frame({ ...user, time: start - 120000 }),
        frame({ type: 'request/context', data: { model: 'old' } }),
        frame({ type: 'assistant/message', time: start - 110000 }),
        frame({ ...user, time: start }),
        frame({
          type: 'request/header',
          data: { header: { config: { provider: 'real', model: 'verified' } } },
        }),
        frame({ type: 'tool/result', data: { result: 'secret' } }),
        frame({ type: 'assistant/message', time: Date.now() }),
      ]),
    )
    const [r] = (await conversations(root, sessions)).rows
    assert.deepEqual([r.start, r.model, r.provider, r.kind], [start, 'verified', 'real', ''])
    assert(!JSON.stringify(r).includes('secret'))
    assert(!readFileSync(dialog.path(id), 'utf8').includes('verified'))
  },
)

test('tray opens the history browser without changing mode and keeps settings grouped', async () => {
  const { createRequire } = await import('node:module')
  const ts = createRequire(import.meta.url)('../desktop/node_modules/typescript')
  const build = (name, deps) => {
    const js = ts.transpileModule(readFileSync('desktop/src/main/' + name + '.ts', 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText
    const api = {}
    Function('require', 'exports', js)((key) => deps[key] || {}, api)
    return api
  }
  let opened = 0
  const management = build('management', {
    '../../../portable/diagnostics.mjs': await import('../portable/diagnostics.mjs'),
  })
  management.setManager(
    () => {},
    () => {},
    'DSH',
    () => [
      { id: 'pet-character', label: '角色资源' },
      { id: 'pet-voice', label: '播报音色' },
      { label: '存储管理…' },
    ],
    () => false,
  )
  const sent = []
  const webContents = {
    getURL: () => 'file:///renderer/index.html',
    send: (...args) => sent.push(args),
  }
  const { MenuManager } = build('menu-manager', {
    electron: {
      Menu: { buildFromTemplate: (items) => items },
      app: { getVersion: () => 'test' },
      BrowserWindow: { getAllWindows: () => [{ webContents }] },
    },
    './management': management,
    './identity': { identityMenu: () => ({ label: '分身与记忆', submenu: [] }) },
    './history': { openHistory: () => opened++ },
  })
  const settings = new management.Management(() => {})
  settings.items = () => [
    { label: 'DSH 权限', submenu: [] },
    { label: '工具授权' },
    { label: '群聊记忆' },
  ]
  const menu = Object.assign(Object.create(MenuManager.prototype), {
    reading: { textOnly: false, until: 0, volume: 100, speed: 1 },
    currentMode: 'pet',
    management: settings,
    configFiles: [{ name: 'Mao', filename: 'Mao.yaml' }],
    windows: {
      desktopMenu: () => [],
      shortcutMenuItem: () => ({ label: '全局快捷键…' }),
      dialogMenu: () => ({ label: '桌宠对话框' }),
      getWindow: () => ({ webContents, isVisible: () => true, isMinimized: () => false }),
    },
    models: { menu: () => ({ label: '对话模型' }) },
  })
  const items = menu.buildTrayMenu()
  assert(!items.some(item => item.label === '快速聊天'))
  items.find((x) => x.label === '查询对话历史…').click()
  assert.equal(opened, 1)
  assert.equal(menu.currentMode, 'pet')
  for (const [section, label] of [
    ['桌宠与窗口', '角色资源'],
    ['桌宠与窗口', '桌宠对话框'],
    ['桌宠与窗口', '切换角色'],
    ['语音与朗读', '临时静音'],
    ['资源与更新', '存储管理…'],
    ['DSH 权限', '工具授权'],
    ['分身与记忆', '群聊记忆'],
  ]) {
    assert(items.find((x) => x.label === section).submenu.some((x) => x.label === label))
    assert(!items.some((x) => x.label === label))
  }

  const voiceMenu = (tray) => tray.find((x) => x.label === '语音与朗读').submenu
  const labels = (list) => list.map((item) => item.label).filter(Boolean)
  const group = (list, name) => list.find((item) => item.label === name).submenu
  const voice = voiceMenu(items)
  assert.deepEqual(labels(voice), [
    '停止本轮朗读',
    '仅文字',
    '临时静音',
    '音色与播放',
    '语音输入与声纹',
  ])
  const playback = group(voice, '音色与播放')
  assert.deepEqual(labels(playback), ['播报音色', '试听当前音色', '朗读音量', '朗读语速'])
  const input = group(voice, '语音输入与声纹')
  assert.deepEqual(labels(input), ['全双工语音打断', '声纹与称呼…', '系统设置 · 麦克风…'])
  assert(labels(items).includes('全局快捷键…'))
  assert(labels(items).includes('隐藏桌宠'))
  assert(!labels(items).includes('显示桌宠'))
  group(group(items, '桌宠与窗口'), '切换角色')[0].click()
  assert.deepEqual(sent.pop(), ['switch-character', 'Mao.yaml'])
  menu.windows.getWindow = () => ({ isVisible: () => false })
  menu.currentMode = 'window'
  menu.approvals = new Set()
  menu.attention = { speaker: 'owner', uid: 'a', unread: false }
  let tooltip
  menu.tray = { setTitle() {}, setToolTip(value) { tooltip = value }, setContextMenu() {} }
  const marked = () => labels(menu.buildTrayMenu()).filter(label => label?.includes('待处理')).length
  const other = menu.pendingApproval('owner', 'b')
  assert.equal(marked(), 0)
  const clear = menu.pendingApproval('owner', 'a')
  assert.match(tooltip, /待处理/)
  assert.equal(marked(), 1)
  menu.attention.speaker = 'unknown'
  assert.equal(marked(), 0)
  menu.attention.speaker = 'owner'
  menu.attention.unread = true
  assert.equal(marked(), 1)
  clear()
  clear()
  assert.equal(marked(), 1)
  menu.attention.unread = false
  other()
  assert.doesNotMatch(tooltip, /待处理/)
  assert.equal(marked(), 0)
  menu.tray = null
  const hidden = menu.buildTrayMenu()
  assert(labels(hidden).includes('显示桌宠'))
  assert(!labels(hidden).includes('隐藏桌宠'))
  assert(!labels(group(hidden, '桌宠与窗口')).includes('桌宠对话框'))
  assert(labels(hidden).includes('全局快捷键…'))
  const greetings = group(items, '主动问候')
  assert.deepEqual(labels(greetings).slice(0, 4), [
    '允许主动问候',
    '也向成员和访客问候（仅公共话题）',
    '问候记录 · 等待服务',
    '设置天气城市…',
  ])
  settings.greetings = {
    count: 1, limit: 3, calls: 6, budget: 6, status: '今日调用预算已用完', log: [],
    pause: '明天 00:00', retry: '16:30', focus: true,
  }
  assert.deepEqual(labels(settings.greetingItem().submenu).slice(0, 5), [
    '今日调用预算已用完',
    '今日模型调用 6/6 · 已送达 1/3',
    '暂停至 明天 00:00 · 可说“恢复问候”',
    '最早于 16:30 再判断',
    '工作时少打扰已开启',
  ])
  assert.equal(playback[1].enabled, true)
  playback[1].click()
  group(playback, '朗读音量')[1].click()
  group(playback, '朗读语速')[3].click()
  input[0].click({ checked: false })
  greetings[0].click({ checked: true })
  voice[2].submenu[0].click()
  menu.reading = { textOnly: true, until: Date.now() + 1800000, volume: 40, speed: 1.1 }
  const updated = voiceMenu(menu.buildTrayMenu())
  assert.equal(updated[1].checked, true)
  assert.match(updated[2].label, /^临时静音至 /)
  assert.equal(updated[2].submenu.at(-1).label, '解除临时静音')
  updated[2].submenu.at(-1).click()
  const current = group(updated, '音色与播放')
  assert.equal(current[1].enabled, false)
  assert.equal(group(current, '朗读音量')[1].checked, true)
  assert.equal(group(current, '朗读语速')[3].checked, true)
  assert.deepEqual(sent, [
    ['reading-control', 'preview', undefined],
    ['reading-control', 'volume', 40],
    ['reading-control', 'speed', 1.1],
    ['companion-feature', 'duplex', false],
    ['companion-feature', 'proactive', true],
    ['reading-control', 'mute', 30],
    ['reading-control', 'mute', 0],
  ])
})

test('record only the resolved identity and the selection method, never biometric data', () => {
  const id = randomUUID()
  const match = { id, vector: [1, 2], voiced: 12345 }
  for (const [person, input, last, enrolled, role, method] of [
    [id, { match }, id, true, 'member', 'voiceprint'],
    ['unknown', { match }, 'unknown', true, 'visitor', 'unmatched'],
    ['unknown', { match }, 'unknown', false, 'visitor', 'unenrolled'],
    ['unknown', { match: { reason: 'service' } }, 'unknown', true, 'visitor', 'unavailable'],
    ['owner', {}, id, true, 'owner', 'default'],
    [id, { person: id }, undefined, true, 'member', 'fixed'],
    [id, { person: 'auto' }, id, true, 'member', 'auto'],
    ['unknown', { person: 'auto' }, 'unknown', true, 'visitor', 'auto-guest'],
    ['unknown', { person: 'auto' }, undefined, true, 'visitor', 'auto-empty'],
    ['unknown', { person: id }, id, true, 'visitor', 'expired'],
  ]) {
    const display = { name: '小林', alias: '林同学' }
    assert.deepEqual(
      speakerSnapshot({ id: person, ...display, vector: [0, 1] }, input, last, enrolled),
      { ...display, role, method },
    )
  }
})

test('history pages search the full scope and limit copies to matching turns in one thread', async (t) => {
  const { root, history, sessions } = fixture(t)
  const index = new HistoryIndex(root, sessions)
  const id = randomUUID()
  const date = new Date(2026, 11, 23, 12).getTime()
  const save = (id, messages) => {
    const uid = 'session-' + id
    writeFileSync(join(history, uid + '.json'), JSON.stringify({ uid, messages }))
  }
  const rows = []
  for (let i = 0; i < 42; i++) {
    const hit = [2, 41].includes(i)
    rows.push(
      {
        role: 'human',
        id: 'source-' + Math.max(1, i),
        content: 'Question ' + i,
        timestamp: date + i * 1000,
        model: 'Flash',
        provider: 'DS',
        inputKind: 'voice',
        speakerInfo: { role: hit ? 'member' : 'visitor', method: 'voiceprint' },
      },
      { role: 'ai', content: 'Answer ' + i, timestamp: date + i * 1000 + 100 },
    )
  }
  rows.push({
    role: 'ai',
    content: 'more\r\n![x](https://example.invalid/x)',
    timestamp: date + 41900,
  })
  save(id, rows)
  for (let i = 0; i < 30; i++) {
    save(randomUUID(), [
      { role: 'human', content: 'later', timestamp: date + 60000, model: 'other' },
    ])
  }
  await index.load()
  const first = index.list()
  assert.equal(first.pages, 2)
  assert.equal(first.items.length, 30)
  assert(!first.items.some((r) => r.id === id))
  assert.equal(index.list({ preferred: id }).page, 1)
  const filter = {
    query: 'ANSWER',
    day: '2026-12-23',
    model: 'DS / Flash',
    role: 'member',
    kind: 'voice',
  }
  const found = index.list({ filter })
  assert.equal(found.count, 2)
  assert.equal(found.items[0].id, id)
  assert(!JSON.stringify(found).includes('Answer'))
  const request = { ...found.items[0], filter }
  assert.deepEqual(index.body(request).hits, [2, 41])
  assert.equal(index.body(request).rows.length, 20)
  const located = index.body({ ...request, inputId: 'source-41' })
  assert.equal(located.turn, 41)
  assert.equal(located.offset, 40)
  assert.doesNotMatch(JSON.stringify(located), /source-41/)
  assert.throws(() => index.body({ ...request, inputId: 'source-1' }))
  assert.throws(() => index.body({ ...request, inputId: 'missing' }))
  const last = index.body({ ...request, turn: 41 })
  assert.equal(last.offset, 40)
  assert.deepEqual(
    last.rows[1].replies.map((r) => r.at),
    [date + 41100, date + 41900],
  )
  const single = { ...request, turn: 41 }
  assert.equal(index.copy({ ...single, part: 'input' }), 'Question 41')
  assert.equal(index.copy({ ...single, part: 'reply', reply: 0 }), 'Answer 41')
  assert.equal(index.copy({ ...single, part: 'reply', reply: 1 }), rows.at(-1).content)
  assert.throws(() => index.copy({ ...single, part: 'reply', reply: 2 }), /HISTORY_REPLY/)
  assert.throws(() => index.copy({ ...request, turn: -1 }), /HISTORY_TURN/)
  assert.match(index.copy(single), /^输入\nQuestion 41[\s\S]*Answer 41[\s\S]*more/)
  const copy = index.copy({ ...request, onlyMatches: true })
  assert.match(copy, /Answer 2[\s\S]*Answer 41[\s\S]*more/)
  assert.doesNotMatch(copy, /Question 0|Answer 40/)
  assert.throws(
    () => index.copy({ ...request, filter: { query: 'absent' }, onlyMatches: true }),
    /NO_MATCHES/,
  )
  assert.match(index.copy(request), /Question 0[\s\S]*Answer 40/)
  assert.match(index.markdown(request), /## 第 42 轮[\s\S]*\n    !\[x\]/)
})

test('saves only replace the named live session and reject stale reads and unsafe files', async (t) => {
  const { root, history, sessions } = fixture(t)
  const index = new HistoryIndex(root, sessions)
  rmSync(history, { recursive: true })
  await index.load()
  assert.equal(index.list().total, 0)
  mkdirSync(history)
  const uid = 'session-' + randomUUID(),
    other = 'session-' + randomUUID()
  function save(uid, content, ext = '') {
    writeFileSync(
      join(history, uid + '.json' + ext),
      JSON.stringify({ uid, messages: [{ role: 'human', content }] }),
    )
  }
  save(uid, 'initial')
  save(other, 'unchanged')
  save(uid, 'archive', '.archived')
  assert.equal(await index.saved('../' + uid), false)
  await index.saved(uid)
  await index.saved(other)
  const request = index.list({ filter: { query: 'initial' } }).items[0]
  save(uid, 'edited')
  save(other, 'external')
  await index.saved(uid)
  assert.throws(() => index.body(request), /HISTORY_CHANGED/)
  assert.throws(() => index.copy(request), /HISTORY_CHANGED/)
  assert.throws(() => index.markdown(request), /HISTORY_CHANGED/)
  assert.equal(index.list({ filter: { query: 'unchanged' } }).total, 1)
  assert.equal(index.list({ filter: { query: 'initial' } }).total, 0)
  assert.equal(index.list({ filter: { query: 'edited' } }).total, 1)
  await index.load(true)
  assert.equal(await index.saved(uid), false)
  assert.equal(index.list().items[0].title, 'archive')
  writeFileSync(join(history, uid + '.json'), '{')
  const source = join(root, 'external.json')
  writeFileSync(
    source,
    JSON.stringify({ uid: other, messages: [{ role: 'human', content: 'outside' }] }),
  )
  rmSync(join(history, other + '.json'))
  symlinkSync(source, join(history, other + '.json'))
  await index.load()
  assert.equal(index.list().skipped, 2)
  assert.equal(index.list().total, 0)
})

test('active history combines only delivered greetings and keeps time-only entries distinct', async (t) => {
  const { root, history, sessions } = fixture(t)
  mkdirSync(history, { recursive: true })
  const path = join(root, 'run/proactive-state.json')
  const at = new Date(2026, 11, 29, 9, 11, 57).getTime()
  const state = {
    log: [
      { at, reason: '空闲问候已送达' },
      { at, reason: '空闲问候已送达' },
      { at: at + 1000, reason: '未收到送达确认' },
      { at: at + 2000, reason: '内容重复或未通过筛选' },
      { at: at + 3000, reason: '定时问候已送达' },
      { at: -1, reason: '定时问候已送达' },
    ],
    recent: [
      { time: at - 86400000, text: '昨天的问候' },
      { time: at + 3000, text: '今天早安', topic: 'private', subjects: ['private'] },
    ],
    context: { time: at, text: 'private' },
  }
  writeFileSync(path, JSON.stringify(state))
  const index = new HistoryIndex(root, sessions)
  await index.load()
  const filter = { kind: 'proactive' }
  const list = index.list({ filter })
  assert.equal(list.count, 3)
  assert.equal(list.total, 1)
  const [request] = list.items
  assert.equal(request.title, '已送达的主动问候')
  assert.equal(index.list({ filter: { ...filter, day: '2026-12-29' } }).count, 2)
  assert.equal(index.list({ filter: { ...filter, role: 'owner' } }).count, 0)
  assert.equal(index.list({ filter: { ...filter, query: 'private' } }).count, 0)
  assert.equal(index.list({ filter: { kind: 'text' } }).count, 0)
  const body = index.body(request)
  assert.deepEqual(
    body.rows.map((r) => r.replies[0].content),
    ['今天早安', '', '昨天的问候'],
  )
  assert.equal(index.copy({ ...request, turn: 1 }), '2026-12-29 09:11:57')
  assert.equal(
    index.copy({ ...request, onlyMatches: true, filter: { query: '早安' } }),
    '2026-12-29 09:12:00\n今天早安',
  )
  assert.doesNotMatch(
    JSON.stringify([list, body, index.markdown(request), index.copy(request)]),
    /private|未收到|未通过筛选/,
  )
  assert.doesNotMatch(index.markdown(request), /未记录|输入|回复/)
  assert.equal(await index.saved('greetings'), false)
  writeFileSync(path, '{}')
  assert.equal(await index.saved('greetings'), true)
  assert.throws(() => index.copy(request), /HISTORY_CHANGED/)
  writeFileSync(path, JSON.stringify(state))
  await index.load(true)
  assert.equal(await index.saved('greetings'), false)
  assert.equal(index.list().count, 0)
  writeFileSync(path, '{')
  await index.load()
  assert.equal(index.list().skipped, 1)
})
