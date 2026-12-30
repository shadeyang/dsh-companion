import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

test('speech worker waits for the queue to drain, releases and loads again', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'companion-worker-'))
  for (const key of ['COMPANION_ROOT', 'COMPANION_PAYLOAD']) {
    const saved = process.env[key]
    process.env[key] = root
    t.after(() => {
      if (saved == null) delete process.env[key]
      else process.env[key] = saved
    })
  }
  mkdirSync(join(root, 'run'))
  mkdirSync(join(root, 'voice/tts'), { recursive: true })
  writeFileSync(join(root, 'voice/tts/model.onnx'), '')
  writeFileSync(join(root, 'voice/voice'), `#!/bin/sh
while read -r job; do
  case "$job" in *slow*) sleep 0.2 ;; esac
  printf '{"pid":%d}\\n' "$$"
done
`, { mode: 0o700 })
  const { Worker } = await import('../plugin/workers.mjs')
  mkdirSync(join(root, 'voice/asr'))
  writeFileSync(join(root, 'voice/asr/model.int8.onnx'), '')
  const worker = new Worker(60)
  t.after(() => {
    worker.close()
    rmSync(root, { force: true, recursive: true })
  })
  const first = worker.request({ op: 'warm' })
  const second = worker.request({ op: 'tts', text: 'slow' })
  const { pid } = await first
  assert.equal(worker.status(), 'busy')
  assert.equal(worker.reset(), false)
  assert.equal((await second).pid, pid)
  assert.equal(worker.status(), 'ready')
  await wait(120)
  assert.equal(worker.status(), 'idle')
  assert.notEqual((await worker.request({ op: 'warm' })).pid, pid)
  assert.equal(worker.reset(), true)
  assert.equal(worker.status(), 'standby')

  worker.listen('a', true)
  assert.equal(worker.status(), 'busy')
  worker.listen('b', true)
  const warm = await worker.request({ op: 'asr' })
  worker.listen('a', false)
  await wait(120)
  assert.equal(worker.status(), 'ready')
  const pending = worker.request({ op: 'asr', text: 'slow' })
  worker.listen('b', false)
  assert.equal((await pending).pid, warm.pid)
  worker.listen('a', true)
  await wait(120)
  assert.equal(worker.status(), 'ready')
  worker.listen('a', false)
  await wait(120)
  assert.equal(worker.status(), 'idle')
  worker.listen('b', true)
  assert.notEqual((await worker.request({ op: 'asr' })).pid, warm.pid)
})
