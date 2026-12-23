import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as zlib from 'node:zlib'
import { speakerSnapshot } from '../plugin/peer.mjs'
import { Dialogue } from '../plugin/agent.mjs'
import { conversations, turns } from '../portable/conversations.mjs'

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
  const management = build('management', {})
  management.setManager(
    () => {},
    () => {},
    'DSH',
    () => [
      { id: 'pet-character', label: '角色资源' },
      { id: 'pet-voice', label: '播报音色' },
      { label: '存储管理…' },
    ],
  )
  const { MenuManager } = build('menu-manager', {
    electron: { Menu: { buildFromTemplate: (items) => items }, app: { getVersion: () => 'test' } },
    './management': management,
    './identity': { identityMenu: () => ({ label: '分身与记忆', submenu: [] }) },
    './history': { openHistory: () => opened++ },
  })
  const settings = Object.create(management.Management.prototype)
  settings.items = () => [
    { label: 'DSH 权限', submenu: [] },
    { label: '工具授权' },
    { label: '群聊记忆' },
  ]
  const menu = Object.assign(Object.create(MenuManager.prototype), {
    currentMode: 'pet',
    management: settings,
    models: { menu: () => ({ label: '对话模型' }) },
  })
  const items = menu.buildTrayMenu()
  items.find((x) => x.label === '查询对话历史…').click()
  assert.equal(opened, 1)
  assert.equal(menu.currentMode, 'pet')
  for (const [section, label] of [
    ['桌宠与窗口', '角色资源'],
    ['语音与主动交流', '播报音色'],
    ['资源与更新', '存储管理…'],
    ['DSH 权限', '工具授权'],
    ['分身与记忆', '群聊记忆'],
  ]) {
    assert(items.find((x) => x.label === section).submenu.some((x) => x.label === label))
    assert(!items.some((x) => x.label === label))
  }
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
