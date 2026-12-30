import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { matchingCodec } from '../desktop/src/main/speaker-cache.mjs'
import { matchSpeaker, updateSpeaker } from '../plugin/speakers.mjs'

const helper = fileURLToPath(import.meta.url)
const original = {
  seal: v => Buffer.from(JSON.stringify(v)).toString('base64'),
  open: s => JSON.parse(Buffer.from(s, 'base64')),
}
const denied = { open() { throw Error('KEYCHAIN') } }
const vector = [1, ...Array(191).fill(0)]

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'speaker-cache-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cache = join(root, 'speakers.cache')
  const registry = join(root, 'speakers.json')
  updateSpeaker(root, { id: 'owner', name: '测试', alias: '测试', samples: [vector, vector, vector] }, original)
  // Simulate authenticated native storage without touching the OS keychain.
  const stored = new Map()
  const run = (_, op, input) => {
    const context = input.subarray(0, 32).toString('hex')
    const data = input.subarray(32)
    if (op === 'seal') {
      const opaque = randomBytes(data.length + 28)
      stored.set(context + opaque.toString('hex'), data)
      return opaque
    }
    const plain = stored.get(context + data.toString('hex'))
    if (!plain) throw Error('AUTH')
    return plain
  }
  const match = (source, transform = run) => matchSpeaker(root, vector, {
    forMatch: people => matchingCodec(root, people, source, helper, transform),
  }).id
  return { root, cache, registry, match }
}

test('a fresh matcher can use the private cache with legacy reads unavailable', t => {
  const { cache, registry, match } = fixture(t)
  const before = readFileSync(registry)
  assert.equal(match(original), 'owner')
  assert.equal(statSync(cache).mode & 0o777, 0o600)
  assert.equal(readFileSync(cache).includes(JSON.stringify(vector)), false)
  assert.equal(match(denied), 'owner')
  assert.deepEqual(readFileSync(registry), before)
})

test('damaged cache or a replaced registry requires original authorization', t => {
  const { cache, registry, match } = fixture(t)
  match(original)
  const invalid = readFileSync(cache)
  invalid[0] ^= 1
  writeFileSync(cache, invalid)
  assert.throws(() => match(denied), /KEYCHAIN/)
  assert.equal(match(original), 'owner')
  assert.equal(match(denied), 'owner')
  const ciphertext = original.seal(vector)
  writeFileSync(registry, readFileSync(registry, 'utf8').replace(ciphertext, original.seal(vector.toReversed())))
  assert.throws(() => match(denied), /KEYCHAIN/)
})

test('editing and deleting a profile discard cached templates', t => {
  const { root, cache, match } = fixture(t)
  match(original)
  updateSpeaker(root, { id: 'owner', name: '修改', alias: '修改' }, original)
  assert.equal(existsSync(cache), false)
  assert.equal(match(original), 'owner')
  updateSpeaker(root, { id: 'owner', op: 'delete' }, original)
  assert.equal(existsSync(cache), false)
})

test('a missing or failed helper preserves the original permission checks', t => {
  const { root, cache, match } = fixture(t)
  assert.equal(matchingCodec(root, [], original, join(root, 'missing')), original)
  const fail = () => { throw Error('UNAVAILABLE') }
  assert.throws(() => match(denied, fail), /KEYCHAIN/)
  assert.equal(match(original, fail), 'owner')
  assert.equal(existsSync(cache), false)
})
