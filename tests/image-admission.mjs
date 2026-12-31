// Run against a disposable CLI and the packaged desktop socket handler. No model credentials.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

export async function checkImageAdmission(ws, payload) {
  const fixture = fileURLToPath(new URL('vision-fixture.swift', import.meta.url))
  const image = execFileSync('/usr/bin/swift', [fixture, '--random']).toString('base64')
  const text = '请读出图中随机标记'
  const ack = once(ws, 'message', { signal: AbortSignal.timeout(5000) })
  ws.send(JSON.stringify({ type: 'text-input', request_id: 'pixels', text, image }))
  let [frame] = await ack
  while (JSON.parse(frame).type !== 'text-receipt') {
    const next = await once(ws, 'message', { signal: AbortSignal.timeout(5000) })
    frame = next[0]
  }
  assert.deepEqual(JSON.parse(frame), {
    type: 'text-receipt',
    request_id: 'pixels',
    status: 'invalid',
  })

  // Keep the Unix socket path short enough for Darwin.
  const root = mkdtempSync('/tmp/dsh-image-')
  let stop
  try {
    mkdirSync(join(root, 'run/work'), { recursive: true })
    mkdirSync(join(root, 'run/history'))
    cpSync(join(payload, 'plugin'), join(root, 'plugin'), { recursive: true })
    cpSync(join(payload, 'integration/desktop.mjs'), join(root, 'plugin/desktop.mjs'))
    const { apply } = await import(pathToFileURL(join(root, 'plugin/desktop.mjs')))
    apply(
      {
        get: () => undefined,
        effect: (fn) => {
          stop = fn()
        },
        workspaceRegistry: { create: async () => ({ sessionIds: [] }) },
      },
      { root },
    )
    const host = () => JSON.parse(readFileSync(join(root, 'run/desktop-host.json')))
    for (let i = 0; i < 100 && host().status === 'loading'; i++) await pause(20)
    assert.equal(host().status, 'ready')
    const { socket, access } = host()
    assert(image.length < 32000)
    for (const data of [image, image.padEnd(32769, ' ')]) {
      const req = request({
        socketPath: socket,
        method: 'POST',
        headers: { authorization: 'Bearer ' + access },
      })
      const reply = once(req, 'response', { signal: AbortSignal.timeout(5000) })
      req.end(JSON.stringify({ op: 'ask', text, image: data }))
      const [res] = await reply
      let body = ''
      for await (const chunk of res) body += chunk
      assert.equal(res.statusCode, data.length > 32768 ? 413 : 409)
      assert.equal(JSON.parse(body).error, 'BAD_REQUEST')
    }
    console.log('PASS CLI and desktop explicitly reject new image input before model admission')
  } finally {
    stop?.()
    rmSync(root, { recursive: true, force: true })
  }
}
