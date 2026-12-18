import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  statSync,
  readdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installSoul } from '../plugin/soul.mjs'
import { readPersona, savePersona } from '../portable/persona.mjs'
import { collect, replaceIdentity, toggle } from '../portable/identity.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'companion-persona-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const run = join(root, 'run')
  mkdirSync(run)
  writeFileSync(
    join(run, 'model_dict.json'),
    JSON.stringify([{ name: 'mianyin', emotionMap: { joy: 1, grin: 1 } }]),
  )
  const seed = {
    version: 1,
    asOf: '2026-12-17',
    persona: '小灵，善于倾听。',
    cards: [
      {
        date: '2026-12-14',
        id: 'a'.repeat(20),
        topics: ['音乐'],
        text: '这条私人回忆不应出现在人格窗口',
      },
    ],
  }
  const data = { version: 1, seed, updates: [], paused: false }
  return { root, run, seed, data }
}

test('editor shows the actual DSH persona variable and an atomic save refreshes a running instance', (t) => {
  const { root, run, seed, data } = fixture(t)
  replaceIdentity(root, data)
  let handler
  const db = installSoul(
    {
      on() {},
      systemPrompt: {
        variable: (name, fn) => {
          if (name === 'companion_persona') handler = fn
        },
        context() {},
      },
    },
    root,
  )
  const session = { header: { cwd: join(run, 'work') } }
  db.remember('s1', 'a', '以后叫我小风')
  toggle(root, seed.cards[0].id)
  const unchanged = readFileSync(db.seed)
  const before = readPersona(root)
  assert.deepEqual(readFileSync(db.seed), unchanged)
  assert.equal(before.full, handler({ session }))
  assert.match(before.full, /\[joy\]/)
  assert.equal(before.body, seed.persona)
  assert.doesNotMatch(JSON.stringify(before), /私人回忆/)
  const state = db.state()
  const draft = '温和、有幽默感。\n说话简洁。'
  savePersona(root, before.revision, draft)
  const after = readPersona(root)
  assert.equal(after.full, handler({ session }))
  assert.ok(after.full.startsWith(draft))
  assert.equal(after.full.slice(draft.length), before.full.slice(seed.persona.length))
  assert.deepEqual(db.state().updates, state.updates)
  assert.deepEqual(db.state().hidden, state.hidden)
  assert.deepEqual(db.state().seed.cards, seed.cards)
  assert.equal(collect(root).seed.persona, draft)
  assert.equal(statSync(db.seed).mode & 0o777, 0o600)
  assert.equal(after.history[0].text, seed.persona)
  const versions = join(db.dir, 'persona-history')
  assert.equal(statSync(join(versions, readdirSync(versions)[0])).mode & 0o777, 0o600)
  assert.throws(() => savePersona(root, before.revision, '旧稿'), /CONFLICT/)
  savePersona(root, after.revision, after.history[0].text)
  assert.equal(readPersona(root).full, before.full)
  assert.ok(readPersona(root).history.some((x) => x.text === draft))
})

test('no profile and paused profile stay read-only, stale imports and malformed drafts cannot replace data', (t) => {
  const { root, run, data } = fixture(t)
  assert.equal(readPersona(root).body, undefined)
  replaceIdentity(root, data)
  const a = readPersona(root)
  for (const d of [' ', null, 'a'.repeat(12001), 'x\u0000', '{{other}}', 'x\u2066']) {
    assert.throws(() => savePersona(root, a.revision, d), /INVALID_TEXT/)
  }
  toggle(root, 'pause')
  assert.equal(readPersona(root).body, undefined)
  assert.throws(() => savePersona(root, a.revision, 'test'), /CONFLICT/)
  replaceIdentity(root, data)
  assert.throws(() => savePersona(root, a.revision, 'test'), /CONFLICT/)
  const b = readPersona(root)
  symlinkSync(run, join(run, 'nuannuan/persona-history'))
  assert.throws(() => savePersona(root, b.revision, 'test'), /BAD_HISTORY/)
  assert.deepEqual(collect(root), data)
})
