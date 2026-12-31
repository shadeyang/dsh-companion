import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Peer } from '../plugin/peer.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'task-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let calls = 0
  function connect(drop) {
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
      choice: { selected: {} },
      stats: { turns: 0, errors: 0, synth: 0, pushes: 0 },
    })
    peer.textOnly = true
    peer.dialogue.request = async () => {
      calls++
      if (drop === 'tool') disconnect()
      return 'secret answer'
    }
    const submit = (id, person = 'owner') => peer.receive({
      type: 'text-input', text: 'secret question', request_id: id, person, selection: {},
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
