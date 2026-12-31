import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Peer } from '../plugin/peer.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'task-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let calls = 0
  function connect(drop, selection = {}) {
    const sent = []
    const disconnect = () => {
      ws.readyState = 3
      ws.emit('close')
    }
    const ws = Object.assign(new EventEmitter(), {
      readyState: 1,
      send(raw) {
        const frame = JSON.parse(raw)
        if (drop === 'receipt' && frame.type === 'text-receipt') return disconnect()
        sent.push(frame)
      },
    })
    const peer = new Peer(ws, {
      root,
      ctx: new EventEmitter(),
      streaming: true,
      assets: { characters: [{ name: 'Mao', model: {}, speaker: { name: 'Mao' } }] },
      choice: { selected: selection },
      stats: { turns: 0, errors: 0, synth: 0, pushes: 0 },
    })
    peer.textOnly = true
    peer.dialogue.request = async () => {
      calls++
      if (drop === 'tool') disconnect()
      return 'secret answer'
    }
    const submit = (id, person = 'owner') => peer.receive({
      type: 'text-input', text: 'secret question', request_id: id, person, selection,
    })
    function read(person = 'owner', reviewed) {
      peer.receive({ type: 'task-status', query: 1, history_uid: peer.dialogue.record.uid, person, reviewed })
      assert.equal(sent.at(-1).type, 'task-status')
      return sent.at(-1).tasks
    }
    return { peer, sent, submit, read, disconnect }
  }
  return { connect, calls: () => calls }
}

for (const [drop, count] of [['before', 0], ['receipt', 0], ['tool', 1]]) {
  test('reconciliation never replays a submission after disconnect at ' + drop, async (t) => {
    const { connect, calls } = fixture(t)
    const first = connect(drop)
    if (drop === 'before') first.disconnect()
    else await first.submit('submission')
    await first.peer.enqueue(() => {})
    const next = connect()
    const rows = next.read()
    assert.equal(rows.length, drop === 'before' ? 0 : 1)
    if (rows.length) {
      assert.equal(rows[0].requestId, 'submission')
      assert.equal(rows[0].outcome, 'disconnected')
      assert.equal(rows[0].seen, false)
    }
    assert.deepEqual(next.read(), rows)
    assert.deepEqual(next.read('auto'), [])
    assert.deepEqual(next.read('unknown'), [])
    const restarted = execFileSync(process.execPath, ['--input-type=module', '-e',
      "import { recentTasks } from './plugin/task-journal.mjs'; console.log(JSON.stringify(recentTasks(process.argv[1])))",
      next.peer.dialogue.dir])
    assert.deepEqual(JSON.parse(restarted), rows)
    if (rows.length) assert.equal(next.read('owner', rows)[0].seen, true)
    assert.equal(calls(), count)
    await next.peer.dialogue.close()
  })
}

test('same text uses exact turn IDs, bounded owner metadata and archive cleanup', async (t) => {
  const { connect, calls } = fixture(t)
  const { peer, submit, sent, read } = connect()
  for (let i = 0; i < 10; i++) await submit('id-' + i)
  const rows = read()
  assert.equal(calls(), 10)
  assert.equal(rows.length, 8)
  assert.equal(new Set(rows.map(r => r.inputId)).size, 8)
  for (const [i, row] of rows.entries()) {
    assert.equal(row.requestId, 'id-' + (9 - i))
    assert.equal(row.outcome, 'completed')
    assert.ok(row.inputId)
    assert.ok(sent.some(m => m.type === 'task-progress' && m.stream_id === row.streamId && m.request_id === row.requestId))
  }
  const file = join(peer.dialogue.dir, '.tasks-v1')
  assert.doesNotMatch(readFileSync(file, 'utf8'), /secret/)
  const uid = peer.dialogue.record.uid
  await peer.dialogue.select(null)
  peer.dialogue.archive(uid)
  assert.deepEqual(read(), [])
  await submit('private', 'unknown')
  assert.equal(readFileSync(file, 'utf8'), '[]')
  peer.stop()
  await peer.dialogue.close()
})

test('owner followups require explicit confirmation, filter replies and expire with their history', async t => {
  const { connect, calls } = fixture(t)
  const { peer, sent } = connect()
  const send = (text, extra = {}) => peer.receive({
    type: 'text-input', text, request_id: crypto.randomUUID(), person: 'owner', selection: {}, ...extra,
  })
  await send('明天下午三点再问我练琴怎么样。')
  const preview = sent.find(frame => frame.type === 'plan-preview')
  assert.equal(preview.text, '练琴怎么样？')
  assert.equal(new Date(preview.at).getHours(), 15)
  assert.equal(calls(), 0)
  const uid = peer.dialogue.record.uid
  function plans(action, person = 'owner', history_uid = uid) {
    peer.receive({ type: 'followups', history_uid, person, query: 1, action })
    return sent.at(-1).rows
  }
  assert.deepEqual(plans(), [])
  const first = { op: 'create', id: crypto.randomUUID(), at: preview.at, text: preview.text }
  const second = { ...first, id: crypto.randomUUID(), text: '跑步了吗？' }
  assert.equal(plans(first).length, 1)
  assert.equal(plans(first), undefined)
  assert.equal(plans(second).length, 2)
  assert.equal(plans(undefined, 'guest'), undefined)
  assert.equal(plans(undefined, 'owner', 'stale'), undefined)
  assert.equal(plans({ ...second, op: 'edit', at: preview.at + 60000 })[1].at, preview.at + 60000)
  assert.equal(plans({ op: 'remove', id: second.id }).length, 1)
  await send('改到明天了', { followup: { ...first, uid } })
  assert.equal(sent.at(-1).status, 'invalid')
  await send('不应发送', { images: ['x'] })
  assert.equal(sent.at(-1).status, 'invalid')
  assert.equal(calls(), 0)
  await peer.dialogue.select(null)
  assert.equal(peer.dialogue.archive(uid), true)
  assert.equal(readFileSync(join(peer.dialogue.dir, '.followups-v1'), 'utf8'), '[]')
})

test('reply to a local-only appointment creates the model session exactly once', async t => {
  const selection = { model: 'test', provider: 'test' }
  const { peer, sent, submit } = fixture(t).connect(undefined, selection)
  delete peer.dialogue.request
  const { run, dir, record } = peer.dialogue
  const socket = join(run, 'host.sock')
  const inputId = crypto.randomUUID()
  const asks = []
  const host = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    if (body.op === 'read' && !asks.length) return res.end('{"error":"BAD_REQUEST"}')
    if (body.op === 'read') {
      return res.end(JSON.stringify({ messages: [{ role: 'human', id: inputId, content: asks[0].text }] }))
    }
    if (body.op !== 'ask') return res.end('{}')
    asks.push(body)
    if (body.resume !== (asks.length > 1)) return res.end('{"error":"UNKNOWN_SESSION"}')
    res.end(JSON.stringify({ reply: '收到', inputId, used: { provider: 'test', model: 'test' } }))
  })
  host.listen(socket)
  await once(host, 'listening')
  t.after(() => host.close())
  writeFileSync(join(run, 'desktop-host.json'), JSON.stringify({
    status: 'ready', socket, access: 'a'.repeat(64), cwd: join(run, 'work'),
    speakerAccess: true, speakerScopes: true, version: 2,
  }))
  await peer.receive({ type: 'text-input', text: '1分钟后再问我练琴了吗', person: 'owner' })
  assert.equal(sent.find(f => f.type === 'plan-preview').kind, 'followup')
  await peer.dialogue.select(record.uid)
  const question = { op: 'create', id: crypto.randomUUID(), text: '练琴了吗？', at: Date.now() - 100 }
  const { followups } = await import('../plugin/appointments.mjs')
  followups(dir, record.uid, question, question.at - 100)
  await peer.receive({ type: 'text-input', text: '练好了', selection, person: 'owner',
    request_id: crypto.randomUUID(), followup: { ...question, uid: record.uid } })
  assert.deepEqual(asks.map(a => a.resume), [false])
  assert.equal(asks[0].id, record.uid)
  assert.equal(record.messages.at(-1).content, '收到')
  await peer.dialogue.refresh(record)
  assert.equal(record.messages[0].content, '练好了')
  await submit(crypto.randomUUID())
  assert.deepEqual(asks.map(a => a.resume), [false, true])
  assert.equal(sent.some(f => f.type === 'error'), false)
})

test('a due reply admits only one selected question and never replays it', async t => {
  const { connect, calls } = fixture(t)
  const { peer, sent } = connect()
  await peer.receive({ type: 'text-input', text: '20 分钟后提醒我取快递', person: 'owner' })
  assert.equal(sent.find(f => f.type === 'plan-preview').kind, 'reminder')
  assert.equal(calls(), 0)
  const { followups } = await import('../plugin/appointments.mjs')
  const uid = peer.dialogue.record.uid
  const question = { op: 'create', id: crypto.randomUUID(), text: '练琴了吗？', at: Date.now() - 100 }
  const list = action => followups(peer.dialogue.dir, uid, action, question.at - 100)
  list(question)
  list({ ...question, id: crypto.randomUUID(), text: '第二件事' })
  const request = t.mock.method(peer.dialogue, 'request')
  const send = (text = '还没') => peer.receive({ type: 'text-input', text, selection: {},
    person: 'owner', request_id: crypto.randomUUID(), followup: { ...question, uid } })
  await send('  ')
  assert.equal(sent.at(-1).status, 'invalid')
  assert.equal(list().length, 2)
  await send()
  assert.equal(request.mock.calls[0].arguments[0], '你按约定问我「练琴了吗？」\n我的回答是「还没」')
  assert.equal(sent.findLast(m => m.type === 'turn-input').text, '还没')
  assert.equal(peer.dialogue.record.messages.at(-2).content, '还没')
  assert.deepEqual(list().map(row => row.text), ['第二件事'])
  await send()
  assert.equal(sent.at(-1).status, 'invalid')
  assert.equal(calls(), 1)
})
