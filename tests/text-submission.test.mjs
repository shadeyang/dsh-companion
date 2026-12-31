import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { Peer } from '../plugin/peer.mjs'

const ts = createRequire(import.meta.url)('../desktop/node_modules/typescript')
const source = readFileSync('desktop/src/renderer/src/services/text-submission.ts', 'utf8')
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText
const module = {}
Function('exports', js)(module)
const selected = { provider: 'local', model: 'example' }
const catalog = { selected, models: [selected] }
const next = () => new Promise((resolve) => setImmediate(resolve))

function setup(models = async () => catalog) {
  const sent = []
  const socket = { readyState: WebSocket.OPEN, send: (raw) => sent.push(JSON.parse(raw)) }
  const env = { socket, sent }
  env.client = new module.TextSubmission(() => env.socket, models)
  return env
}

test('reject empty, over-limit, offline and unavailable input before any transmission', async () => {
  let checks = 0
  const { socket, sent, client } = setup(async () => {
    checks++
    return catalog
  })
  assert.equal(await client.submit(' \n\t'), 'invalid')
  assert.equal(await client.submit('字'.repeat(4097)), 'invalid')
  socket.readyState = WebSocket.CLOSED
  assert.equal(await client.submit('消息'), 'offline')
  assert.equal(checks, 0)
  assert.deepEqual(sent, [])
  for (const [state, result] of [
    [{ ...catalog, busy: true }, 'model-busy'],
    [{ ...catalog, error: true }, 'unavailable'],
    [{ selected, models: [] }, 'unavailable'],
    [null, 'unavailable'],
  ]) {
    const env = setup(async () => state)
    assert.equal(await env.client.submit('消息'), result)
    assert.deepEqual(env.sent, [])
  }
})

test('lock precedes model lookup and lasts until the matching receipt', async () => {
  const { socket, sent, client } = setup()
  const text = '字'.repeat(4096)
  const first = client.submit(text, 'owner')
  assert.equal(await client.submit(text), 'pending')
  assert.equal(sent.length, 1)
  const { request_id: id } = sent[0]
  assert.ok(id)
  assert.deepEqual(sent[0], { type: 'text-input', request_id: id, selection: selected, person: 'owner', text })
  client.receive(socket, 'other', 'accepted')
  client.receive({}, id, 'accepted')
  assert.equal(await client.submit(text), 'pending')
  client.receive(socket, id, 'model-changed')
  assert.equal(await first, 'model-changed')
  const retry = client.submit(text)
  await next()
  assert.notEqual(sent[1].request_id, id)
  client.receive(socket, id, 'accepted')
  client.receive(socket, sent[1].request_id, 'accepted')
  assert.equal(await retry, 'accepted')
})

test('socket replacement during preflight and synchronous failure are safe to retry', async () => {
  const env = setup()
  const first = env.client.submit('旧连接')
  env.socket = { ...env.socket }
  assert.equal(await first, 'offline')
  env.socket.send = () => { throw Error('closed') }
  assert.equal(await env.client.submit('发送失败'), 'offline')
  assert.deepEqual(env.sent, [])
})

test('peer rejects invalid input and stale models without interrupting current work', () => {
  const replies = []
  const peer = Object.assign(Object.create(Peer.prototype), {
    choice: { selected },
    send: (type, data) => replies.push({ type, ...data }),
    turn: () => assert.fail('no turn may start'),
  })
  const frame = { type: 'text-input', request_id: 'check', selection: selected }
  for (const text of [null, {}, '  ', '字'.repeat(4097)]) {
    peer.receive({ ...frame, text })
    assert.deepEqual(replies.pop(), { type: 'text-receipt', request_id: 'check', status: 'invalid' })
    peer.receive({ type: 'text-input', text })
    assert.equal(replies.pop().type, 'error')
  }
  for (const key of ['image', 'images', 'attachment', 'attachments', 'content']) {
    peer.receive({ ...frame, text: 'ok', [key]: 'unsupported' })
    assert.equal(replies.pop().status, 'invalid')
  }
  peer.receive({ ...frame, text: 'ok', selection: { ...selected, provider: 'different' } })
  assert.equal(replies.pop().status, 'model-changed')
})

test('lost receipt or disconnect after admission never replays a turn', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const disconnect of [true, false]) {
    const env = setup()
    const turns = []
    const peer = Object.assign(Object.create(Peer.prototype), {
      choice: { selected },
      turn: (input) => turns.push(input),
      send(type, receipt) {
        assert.equal(type, 'text-receipt')
        assert.equal(receipt.status, 'accepted')
        assert.equal(turns.length, 1)
        // Drop the receipt after the operation has been queued.
      },
    })
    const submission = env.client.submit('  测试  ', 'owner')
    await next()
    peer.receive(env.sent[0])
    if (disconnect) env.client.disconnected(env.socket)
    else t.mock.timers.tick(5000)
    assert.equal(await submission, 'unknown')
    env.socket = { ...env.socket }
    t.mock.timers.tick(60000)
    assert.equal(env.sent.length, 1)
    assert.deepEqual(turns, [{ text: '测试', person: 'owner', selection: selected, requestId: env.sent[0].request_id }])
  }
})

test('editing OCR or changing identity while the model is checked blocks transmission', async () => {
  const { client, sent } = setup()
  let current = true
  const result = client.submit('问题\n\n核对后的文字', 'owner', () => current)
  current = false
  assert.equal(await result, 'changed')
  assert.deepEqual(sent, [])
})

test('a different model from the visible picker blocks submission', async () => {
  const { client, sent } = setup()
  assert.equal(await client.submit('问题', 'owner', () => true, undefined,
    route => route.model === 'another'), 'model-changed')
  assert.deepEqual(sent, [])
})
