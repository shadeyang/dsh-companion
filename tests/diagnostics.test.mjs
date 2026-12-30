import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Diagnostics } from '../portable/diagnostics.mjs'

test('diagnostics accept only fixed state names and nonnegative numeric counters', () => {
  const log = new Diagnostics()
  const secret = 'PRIVATE_SENTINEL'
  const data = {
    token: secret, audio: secret, video: secret, message: secret, cwd: '/Users/' + secret,
    access: { name: secret }, desktop: secret, voiceEngine: secret, asrWorker: secret,
    errors: -1, clients: secret, naturalFailures: Infinity, tts: 'idle',
    lastSpeech: { generationMs: 480, firstPlayMs: secret, text: secret },
  }
  assert(log.record(data, true))
  assert(!log.record(data, true))
  assert(log.record(undefined, true))
  assert(log.record(null, false))
  const report = log.export(secret)
  assert(!report.includes(secret))
  const { history } = JSON.parse(report)
  assert.deepEqual(history.map((row) => row.service), ['online', 'unresponsive', 'stopped'])
  assert.equal(history[0].tts, 'idle')
  assert.deepEqual(history[0].lastSpeech, { generationMs: 480, firstPlayMs: null })
  assert.equal(history[0].errors, null)
  assert.equal(history[0].naturalFailures, null)
})

test('only the most recent 60 state changes are exported', () => {
  const log = new Diagnostics()
  for (let i = 0; i < 70; i++) log.record({ errors: i }, true)
  const { history } = JSON.parse(log.export('3.9.4'))
  assert.equal(history.length, 60)
  assert.equal(history[0].errors, 10)
})
