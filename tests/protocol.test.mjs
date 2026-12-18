import { fixture } from './catalog-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dialogue, presentation, messageText, ask } from '../plugin/agent.mjs'
import { speech } from '../plugin/peer.mjs'
import { assets } from '../plugin/assets.mjs'

test('only visible DSH text blocks are published', () => {
  assert.equal(
    messageText([
      { type: 'reasoning', text: 'private' },
      { type: 'text', text: '你好' },
      { type: 'tool-call' },
    ]),
    '你好',
  )
})
test('model emotion map accepts zero and preserves unmatched markdown', () => {
  const model = { emotionMap: { joy: 0 } }
  assert.deepEqual(presentation('[joy] 你好', model), { text: '你好', expressions: [0] })
  assert.deepEqual(presentation('[link](https://example.org)', model), {
    text: '[link](https://example.org)',
    expressions: [],
  })
  assert.equal(speech('**你好** [说明](https://example.org)'), '你好 说明')
  assert.ok(speech('欢'.repeat(500)).length <= 280)
})
test('public catalog indexes only locally installed characters', () => {
  const a = assets(fixture)
  assert.equal(a.characters.length, 2)
  assert.ok(a.backgrounds.length)
  assert.equal(a.serve({ url: '/bg/..%2fconf.yaml' }, {}), false)
  for (const c of a.characters) {
    const meta = JSON.parse(readFileSync(fixture + c.model.url))
    assert.ok(meta.FileReferences.Moc)
  }
})
test('active session cannot be archived or adopted twice, records are recoverable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-companion-test-'))
  const a = new Dialogue({}, dir),
    b = new Dialogue({}, dir)
  const { uid } = a.record
  a.remember('你好', '收到', {})
  assert.equal(a.archive(uid), false)
  await assert.rejects(b.select(uid), /SESSION_BUSY/)
  assert.throws(() => a.path('../bad'), /BAD_SESSION/)
  await a.close()
  await b.select(uid)
  assert.equal(b.record.messages[1].content, '收到')
  await b.close()
  assert.ok(b.archive(uid))
  assert.deepEqual(b.history(), [])
  assert.ok(readFileSync(b.path(uid) + '.archived').length)
})
test('cancel reaches DSH, detaches event observers and suppresses output', async () => {
  const ctl = new AbortController()
  let disposed = 0,
    canceled = false
  const ctx = { on: () => () => disposed++, sessions: { flush: async () => {} } }
  const agent = {
    session: { seq: 0 },
    ctx,
    whenIdle: async () => {},
    cancel: () => {
      canceled = true
    },
    followup: () => ctl.abort(),
  }
  await assert.rejects(ask(ctx, agent, '测试', ctl.signal), { name: 'AbortError' })
  assert.equal(canceled, true)
  assert.equal(disposed, 2)
})
