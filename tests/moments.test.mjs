import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  readFileSync,
  statSync,
  renameSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Soul } from '../plugin/soul.mjs'
import { indexConversation } from '../plugin/moments.mjs'
import {
  changeMemory,
  describe,
  toggle,
  collect,
  saveIdentity,
  readIdentity,
  replaceIdentity,
  decode,
  encode,
  recover,
} from '../portable/identity.mjs'

function fresh(t) {
  const root = mkdtempSync(join(tmpdir(), 'soul-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const db = new Soul(root)
  mkdirSync(db.folder, { recursive: true })
  writeFileSync(
    db.seed,
    JSON.stringify({
      version: 1,
      asOf: '2026-12-16',
      persona: '角色小蓝',
      cards: [{ id: 'b'.repeat(20), date: '2026-10-16', text: '看了枫叶。', topics: ['枫叶'] }],
    }),
  )
  return { root, db }
}
const time = Date.parse('2026-12-16T03:00:00Z')
function turn(id, text, extra = [], reason = 'completed') {
  return [
    { type: 'turn/start', data: { turn: id } },
    {
      type: 'user/message',
      time,
      data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }], id },
    },
    {
      type: 'user/message',
      time,
      data: {
        role: 'user',
        source: { kind: 'runtime-context' },
        content: [{ type: 'text', text: '我喜欢跳舞' }],
      },
    },
    ...extra.map((type) => ({ type, data: {} })),
    {
      type: 'assistant/message',
      data: { message: { content: [{ type: 'text', text: '我喜欢披萨' }] } },
    },
    { type: 'turn/end', data: { turn: id, reason: { kind: reason } } },
  ]
}
test('DSH read model only indexes non-sensitive, single-human, completed, tool-free turns once', (t) => {
  const { db } = fresh(t)
  const events = [
    ...turn('a', '我想听听你推荐的钢琴音乐。'),
    ...turn('b', '我们聊一下咖啡？', ['tool/call']),
    ...turn('c', '我去旅行了', [], 'aborted'),
    ...turn('d', '我打算买股票，看完电影再说'),
    ...turn('e', '我在服务器上部署摄影网站'),
    ...turn('f', '不要存这段聊天，刚刚我看了电影'),
    ...turn('g', '我们说好要保密的生日'),
    ...turn('h', '我喜欢下雨的日子', ['approval/asked']),
    ...turn('j', '我的 bank 记录涉及音乐'),
    ...turn('k', '旅行的时候换了 phone'),
    ...turn('i', '看看星星').slice(0, -1),
  ]
  assert.equal(indexConversation(db, 's1', events), 1)
  assert.equal(indexConversation(db, 's1', events), 0)
  const row = db.state().active[0]
  assert.deepEqual(row.topics, ['音乐', '钢琴'])
  assert.doesNotMatch(JSON.stringify(row), /推荐|披萨|跳舞|股票|服务器|电影|星星/)
  assert.equal(
    indexConversation(db, 's2', [
      { type: 'agent-preset/selected', data: { agentPreset: 'general' } },
      ...turn('z', '我想看电影'),
    ]),
    0,
  )
})
test('local topic summaries remain manageable without weakening transfer checks', (t) => {
  const { db, root } = fresh(t)
  assert(db.remember('a', '1', '你平时听什么音乐？', time))
  const data = collect(root)
  const topic = data.updates[0]
  topic.text = '一起聊了纸艺展。'
  topic.topics = ['纸艺展']
  const file = join(db.folder, topic.id + '.json')
  const original = JSON.stringify(topic)
  writeFileSync(file, original)
  const row = describe(root).list.find((r) => r.localOnly)
  assert.equal(row.text, topic.text)
  assert.throws(() => collect(root), /INVALID_PROFILE/)
  assert.throws(() => replaceIdentity(root, data), /INVALID_PROFILE/)
  const hidden = changeMemory(root, row, 'hide').list.find((r) => r.id === row.id)
  assert(hidden.hidden && hidden.localOnly)
  assert.equal(collect(root).updates.length, 0)
  changeMemory(root, hidden, 'restore')
  assert.equal(describe(root).topics, 1)
  assert.equal(readFileSync(file, 'utf8'), original)
})
test('recent topic recall favors previous conversations, cannot turn a subject into a fact', (t) => {
  const { db } = fresh(t)
  assert(db.remember('a', '1', '你觉得周末是去散步好还是去看电影？', time))
  assert(db.remember('b', '2', '你平时听什么音乐？', time + 1000))
  assert(db.remember('c', '3', '你知道怎么养猫吗？', time + 2000))
  for (const q of [
    '上个会话聊了什么？',
    '你还记得我们上次聊了什么吗',
    '你还记得上一次对话吗？',
    '我们上一次的对话内容是啥？',
    '之前说过什么',
    '还记得我们之前聊过哪些话题？',
  ]) {
    const detail = db.snapshot(q, time + 3000, 'c')
    assert.match(detail, /音乐/, q)
    assert.doesNotMatch(detail, /小猫/, q)
  }
  assert.doesNotMatch(db.snapshot('上一个会话聊了什么？', time + 3000, 'c'), /电影/)
  assert.match(db.snapshot('之前提过听歌吗？', time + 3000, 'c'), /音乐/)
  assert.match(db.snapshot('我们讨论过猫咪吗？', time + 3000, 'd'), /不代表用户经历/)
  assert.doesNotMatch(db.snapshot('我想喝杯茶', time + 3000, 'd'), /小猫|音乐/)
  assert.doesNotMatch(db.snapshot('服务器里的音乐目录', time + 3000, 'c'), /音乐/)
  assert(!db.remember('d', '4', '我刚刚更新了密码又去散步了'))
  assert(!db.remember('d', '5', '不要记录我喜欢喝咖啡'))
})
test('encrypted transfer preserves personality, reviewed content, event and preference, excludes hidden and local state', async (t) => {
  const a = fresh(t),
    b = fresh(t)
  a.db.remember('s', '1', '我每周五都要去练钢琴。')
  a.db.remember('s', '2', '以后说话要温柔一点')
  a.db.remember('s', '3', '你觉得奶茶好喝吗？')
  a.db.remember('s', '4', '我喜欢爬山')
  const id = a.db.state().active.find((r) => r.text.includes('爬山')).id
  toggle(a.root, id)
  writeFileSync(join(a.root, 'run/key'), 'must-not-copy')
  writeFileSync(join(b.root, 'run/key'), 'unchanged')
  const path = join(a.root, '暖暖.dshsoul')
  await saveIdentity(a.root, path, 'eight letters or longer')
  assert.equal(statSync(path).mode & 0o777, 0o600)
  const file = readFileSync(path)
  assert(!file.includes('角色小蓝'))
  const data = await readIdentity(path, 'eight letters or longer')
  assert.doesNotMatch(JSON.stringify(data), /must-not-copy|爬山|unchanged/)
  assert.equal(data.updates.length, 3)
  const backup = replaceIdentity(b.root, data)
  assert(existsSync(join(backup, 'seed.json')))
  assert.equal(readFileSync(join(b.root, 'run/key'), 'utf8'), 'unchanged')
  assert.match(b.db.snapshot('我什么时候练钢琴？'), /周五/)
  assert.match(b.db.persona(), /温柔/)
  assert.equal(describe(b.root).topics, 1)
  assert.equal(describe(b.root).preferences, 1)
  assert(existsSync(join(b.db.dir, 'history-index.v1.json')))
  toggle(b.root, 'pause')
  assert.equal(b.db.snapshot('我练钢琴吗？'), '')
  toggle(b.root, 'pause')
  assert.equal(b.db.enabled(), true)
})
test('bad passwords, modifications, path traversal and unexpected permissions never replace the destination', async (t) => {
  const { root, db } = fresh(t)
  const data = collect(root)
  const file = await encode(data, 'long passphrase')
  await assert.rejects(decode(file, 'wrong password'))
  file[60] ^= 1
  await assert.rejects(decode(file, 'long passphrase'))
  await assert.rejects(encode(data, 'short'))
  assert.throws(() => replaceIdentity(root, { ...data, auto: true }))
  const bad = structuredClone(data)
  bad.seed.cards[0].id = '../../etc/passwd'
  assert.throws(() => replaceIdentity(root, bad))
  assert.deepEqual(collect(root), data)
  const name = 'soul-' + Date.now() + '-' + randomUUID()
  mkdirSync(join(root, 'backups'))
  writeFileSync(join(root, 'run/.restore-soul'), name)
  renameSync(db.dir, join(root, 'backups', name))
  recover(root)
  assert.deepEqual(collect(root), data)
})
