import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { desktop } from '../plugin/desktop-client.mjs'

const makeRun = (t) => {
  const run = mkdtempSync('/tmp/dsh-companion-')
  t.after(() => rmSync(run, { recursive: true }))
  const host = {
    cwd: join(run, 'work'),
    status: 'ready',
    socket: join(run, 'host.sock'),
    access: randomBytes(32).toString('hex'),
  }
  return {
    run,
    host,
    publish: () => writeFileSync(join(run, 'desktop-host.json'), JSON.stringify(host)),
  }
}

test('only a missing or unreachable host permits the standalone backend', async (t) => {
  const { run, host, publish } = makeRun(t)
  assert.equal(await desktop(run, { op: 'status' }), null)
  publish()
  assert.equal(await desktop(run, { op: 'status' }), null)
  host.cwd = '/tmp/other'
  publish()
  await assert.rejects(desktop(run, { op: 'status' }), /HOST_UNAVAILABLE/)
})
test('authenticated turn is never replayed on disconnect or host refusal', async (t) => {
  const { run, host, publish } = makeRun(t)
  publish()
  let calls = 0
  const server = createServer((req, res) => {
    assert.equal(req.headers.authorization, 'Bearer ' + host.access)
    calls++
    if (calls === 1) return req.socket.destroy()
    res.writeHead(409)
    res.end(JSON.stringify({ error: 'SESSION_BUSY' }))
  })
  server.listen(host.socket)
  await once(server, 'listening')
  t.after(() => server.close())
  await assert.rejects(desktop(run, { op: 'ask' }), { code: 'ECONNRESET' })
  await assert.rejects(desktop(run, { op: 'ask' }), /SESSION_BUSY/)
  assert.equal(calls, 2)
})
