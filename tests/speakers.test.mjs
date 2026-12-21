import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  statSync,
  readFileSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  guestUid,
  guestSession,
  sessionSpeaker,
  publicPeople,
  updateSpeaker,
  matchSpeaker,
  RecentVoice,
  changeShortSamples,
  shortProfiles,
  normalized,
  template,
} from '../plugin/speakers.mjs'
import { installSoul, Soul } from '../plugin/soul.mjs'
import { installPolicy, statusName } from '../plugin/system-tools.mjs'
import { collect } from '../portable/identity.mjs'
const vector = (x, y = 0, z = 0) => normalized([x, y, z, ...Array(189).fill(0)])
const codec = {
  seal: (v) => Buffer.from(JSON.stringify(v)).toString('base64'),
  open: (b) => JSON.parse(Buffer.from(b, 'base64')),
}
const enroll = (root, id, name, alias, v) =>
  updateSpeaker(root, { id, name, alias, samples: [v, v, v] }, codec)
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'speaker-registry-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const db = new Soul(root)
  mkdirSync(db.folder, { recursive: true })
  writeFileSync(
    db.seed,
    JSON.stringify({ version: 1, asOf: '2026-12-17', persona: '保密的本人设定', cards: [] }),
  )
  enroll(root, 'owner', '自己', '橙子', vector(1))
  enroll(root, 'new', '小林', '青柠', vector(0, 1))
  const other = publicPeople(root)[1]
  return { root, other, db }
}
test('different voices, uncertain match, invalid enrollment and rename without new voice samples', (t) => {
  const { root, other } = fixture(t)
  assert.equal(matchSpeaker(root, vector(0.99, 0.03), codec).id, 'owner')
  assert.equal(matchSpeaker(root, vector(0, 1), codec).id, other.id)
  assert.equal(matchSpeaker(root, vector(0, 0, 1), codec).id, 'unknown')
  assert.equal(matchSpeaker(root, vector(0.73, 0.68), codec).id, 'unknown')
  assert.throws(() => template([vector(1), vector(1), vector(0, 1)]), /INCONSISTENT/)
  assert.throws(() => enroll(root, 'new', '重名人', '重复声纹', vector(1)), /DUPLICATE_VOICE/)
  assert.throws(() => updateSpeaker(root, { ...other, alias: '<input>' }, codec), /LABEL/)
  assert.throws(() => normalized([NaN]), /BAD_VECTOR/)
  updateSpeaker(root, { ...other, alias: '新称呼' }, codec)
  assert.equal(publicPeople(root)[1].alias, '新称呼')
  assert.equal(matchSpeaker(root, vector(0, 1), codec).id, other.id)
  assert.equal(statSync(join(root, 'speakers.json')).mode & 0o777, 0o600)
  assert.equal(publicPeople(root)[0].sealed, undefined)
  assert.doesNotMatch(JSON.stringify(collect(root)), /橙子|青柠|sealed/)
})
test('speaker memory, owner nickname, prompt and tool access stay scoped even after speaker deletion', (t) => {
  const { root, other, db } = fixture(t)
  const uid = guestUid(root, other.id),
    anon = guestUid(root, 'unknown')
  assert(guestSession(uid) && guestSession(anon))
  const hook = {},
    agent = (id) => ({ session: { id, header: { cwd: join(root, 'run/work') } } })
  const ctx = {
    on: (e, f) => (hook[e] = f),
    systemPrompt: { variable: (k, f) => (hook[k] = f), context() {} },
  }
  installSoul(ctx, root)
  const who = agent(uid)
  assert.match(hook.companion_persona(agent('owner-test')), /橙子/)
  assert.match(hook.companion_persona(who), /青柠/)
  assert.doesNotMatch(hook.companion_persona(who), /保密的本人设定|橙子/)
  assert.doesNotMatch(hook.companion_persona(agent(anon)), /保密的本人设定|橙子|青柠/)
  const msg = {
    id: 'event1',
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text: '今天我买了栗子糖' }],
  }
  hook['agent/inbox/claimed']({ agent: who, message: msg })
  hook['session/event'](who.session, { type: 'user/message', data: msg })
  hook['session/event'](who.session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  assert.equal(db.state().updates.length, 0)
  const guest = new Soul(join(root, 'run/speaker-memory', other.id))
  assert.equal(guest.state().updates.length, 1)
  ctx.tools = { guard: (f) => (hook.guard = f), register() {} }
  installPolicy(ctx, root)
  assert.equal(hook.guard({ agent: who, name: statusName, arguments: {} }), undefined)
  for (const name of ['bash', 'write', 'read', 'cua_run_code'])
    assert(hook.guard({ agent: who, name, arguments: {} }))
  updateSpeaker(root, { op: 'delete', id: other.id }, codec)
  assert.equal(sessionSpeaker(root, uid).id, 'unknown')
  assert.doesNotMatch(hook.companion_persona(who), /橙子|青柠|保密的本人设定/)
  unlinkSync(join(root, 'run/speaker-sessions', uid))
  assert.equal(sessionSpeaker(root, uid).id, 'unknown')
  assert.equal(matchSpeaker(root, vector(0, 1), codec).id, 'unknown')
})
test('deleting the current speaker cannot continue their conversation under guest fallback', async (t) => {
  const { root, other } = fixture(t)
  const { Peer } = await import('../plugin/peer.mjs')
  const { Dialogue } = await import('../plugin/agent.mjs')
  const peer = {
    root,
    dialogue: new Dialogue({}, join(root, 'run/history')),
    speakers: new Map(),
    send() {},
  }
  const select = (id, voice = false) => Peer.prototype.switchSpeaker.call(peer, id, voice)
  await select(other.id)
  const previous = peer.dialogue.record.uid
  peer.dialogue.remember('私有对话', '上一条', {})
  updateSpeaker(root, { id: other.id, op: 'delete' }, codec)
  await select('unknown')
  const fresh = peer.dialogue.record.uid
  assert.notEqual(fresh, previous)
  assert.deepEqual(peer.dialogue.record.messages, [])
  await select('unknown')
  assert.equal(peer.dialogue.record.uid, fresh)
  await select('unknown', true)
  assert.notEqual(peer.dialogue.record.uid, fresh)
  await peer.dialogue.close()
})

test('short phrases have to agree with the fresh long voice and cannot prolong it', (t) => {
  const { root, other } = fixture(t)
  const recent = new RecentVoice()
  const clip = vector(0.67, 0, 0.74)
  const match = (v, voiced, time) =>
    matchSpeaker(root, v, codec, { voiced, recentId: recent.support(v, 1, time) }).id
  assert.equal(match(clip, 5000, 1000), 'unknown')
  recent.remember('owner', vector(1), 1, 1000)
  assert.equal(match(clip, 5000, 2000), 'owner')
  assert.equal(match(clip, 3200, 2000), 'unknown')
  assert.equal(match(vector(1), 2559, 2000), 'unknown')
  assert.equal(match(vector(1), 2560, 2000), 'owner')
  assert.equal(match(clip, 16000, 2100), 'unknown')
  assert.equal(match(vector(0, 1), 6400, 2000), other.id)
  assert.equal(match(vector(0.71, 0.69), 7000, 2000), 'unknown')
  assert.equal(match(vector(0.61, 0, 0.79), 7000, 2000), 'unknown')
  assert.equal(match(clip, 5000, 45999), 'owner')
  assert.equal(match(clip, 5000, 46000), 'unknown')
  recent.remember('owner', vector(1), 1, 50000)
  assert.equal(recent.support(clip, 2, 51000), null)
  assert.equal(recent.support(clip, 1, 51000), null)
  recent.remember('owner', vector(1), 2, 52000)
  recent.clear()
  assert.equal(recent.support(clip, 2, 53000), null)
})

test('supplements stay private, can be cleared, survive rename and are invalidated on re-enrollment', (t) => {
  const { root, other } = fixture(t)
  const clip = vector(0, 0.5, 0.866),
    samples = [clip, clip, clip]
  const recognize = (voiced = 4200) => matchSpeaker(root, clip, codec, { voiced }).id
  assert.equal(recognize(), 'unknown')
  assert.throws(() => changeShortSamples(root, other.id, [clip], codec), /THREE_SAMPLES/)
  assert.throws(() => changeShortSamples(root, 'owner', samples, codec), /SHORT_MISMATCH/)
  assert.throws(() => changeShortSamples(root, 'invalid', samples, codec), /MISSING_SPEAKER/)
  changeShortSamples(root, other.id, samples, codec)
  assert.deepEqual(shortProfiles(root), [other.id])
  assert.equal(recognize(), other.id)
  assert.equal(recognize(16000), 'unknown')
  assert.equal(recognize(2559), 'unknown')
  assert.equal(publicPeople(root)[1].short, undefined)
  assert.doesNotMatch(JSON.stringify(collect(root)), /青柠|sealed|"short"/)
  updateSpeaker(root, { ...other, alias: '柚子' }, codec)
  assert.equal(recognize(), other.id)
  changeShortSamples(root, other.id, null, codec)
  assert.equal(recognize(), 'unknown')
  changeShortSamples(root, other.id, samples, codec)
  enroll(root, other.id, '小林', '柚子', vector(0, 1))
  assert.deepEqual(shortProfiles(root), [])
  assert.equal(recognize(), 'unknown')
})
test('conflicting short templates resolve to a guest even with recent voice support', (t) => {
  const { root, other } = fixture(t)
  const a = vector(0.51, 0.49, 0.7),
    b = vector(0.49, 0.51, 0.7)
  changeShortSamples(root, 'owner', [a, a, a], codec)
  changeShortSamples(root, other.id, [b, b, b], codec)
  assert.equal(matchSpeaker(root, a, codec, { voiced: 5800, recentId: 'owner' }).id, 'unknown')
})

test('ordinary speech supplements require consented consistent samples and survive a rename', async (t) => {
  const { changeEverydaySamples, everydayProfiles } = await import('../plugin/speakers.mjs')
  const { root, other } = fixture(t)
  const speech = vector(0, 0.59, 0.807)
  const samples = [vector(0, 0.63, 0.777), vector(0, 0.61, 0.792), vector(0, 0.65, 0.76)]
  assert.equal(matchSpeaker(root, speech, codec).id, 'unknown')
  assert.throws(() => changeEverydaySamples(root, 'owner', samples, codec), /INCONSISTENT/)
  changeEverydaySamples(root, other.id, samples, codec)
  updateSpeaker(root, { ...other, alias: '葡萄' }, codec)
  assert.deepEqual(everydayProfiles(root), [other.id])
  assert.equal(matchSpeaker(root, speech, codec).id, other.id)
  assert.equal(matchSpeaker(root, vector(0, 0, 1), codec).id, 'unknown')
  assert.equal(matchSpeaker(root, speech, codec, { voiced: 2600 }).id, 'unknown')
  assert.equal(publicPeople(root)[1].everyday, undefined)
  assert.doesNotMatch(JSON.stringify(collect(root)), /everyday|sealed|examples/)
  changeEverydaySamples(root, other.id, null, codec)
  assert.equal(matchSpeaker(root, speech, codec).id, 'unknown')
})
test('two supporting short templates help a medium phrase without overriding a near tie', (t) => {
  const { root, other } = fixture(t)
  const sample = vector(0.66, 0, 0.75)
  const evidence = vector(0.7, 0, 0.71)
  assert.equal(matchSpeaker(root, sample, codec).id, 'unknown')
  changeShortSamples(root, 'owner', [evidence, evidence, vector(1)], codec)
  assert.equal(matchSpeaker(root, sample, codec).id, 'owner')
  assert.equal(matchSpeaker(root, vector(0.7, 0.7, 0.1), codec).id, 'unknown')
  assert.equal(matchSpeaker(root, vector(0, 1), codec).id, other.id)
})

test('additional clips keep the latest three batches and clear variants on re-enrollment', (t) => {
  const { root } = fixture(t)
  const samples = Array(3).fill(vector(0.5, 0, 0.866))
  const variant = vector(0.5, 0, 0.28)
  const load = () => JSON.parse(readFileSync(join(root, 'speakers.json'))).people[0]
  changeShortSamples(root, 'owner', samples, codec)
  for (let i = 0; i < 4; i++)
    changeShortSamples(root, 'owner', samples, codec, Array(3).fill(variant))
  assert.equal(load().shortHistory.length, 6)
  assert.equal(load().shortNoise.length, 9)
  assert.doesNotMatch(JSON.stringify(publicPeople(root)), /short|History|Noise/)
  updateSpeaker(root, { id: 'owner', name: '自己', alias: '本人' }, codec)
  assert.equal(load().shortNoise.length, 9)
  enroll(root, 'owner', '自己', '橙子', vector(1))
  assert(!load().shortHistory && !load().shortNoise && !load().short)
})
test('a noisy variant needs evidence from its own clean sample and the primary voice', (t) => {
  const { root } = fixture(t)
  const clean = vector(0.5, 0, 0.866)
  const v = normalized([0.5, 0, 0.5, Math.sqrt(0.5), ...Array(188).fill(0)])
  const result = () => matchSpeaker(root, v, codec, { voiced: 7000 }).id
  changeShortSamples(root, 'owner', Array(3).fill(clean), codec)
  assert.equal(result(), 'unknown')
  changeShortSamples(root, 'owner', Array(3).fill(clean), codec, Array(3).fill(v))
  assert.equal(result(), 'owner')
  assert.equal(matchSpeaker(root, v, codec, { voiced: 3000 }).id, 'unknown')
  changeShortSamples(root, 'owner', null, codec)
  changeShortSamples(root, 'owner', Array(3).fill(vector(0.5, 0, -0.866)), codec, Array(3).fill(v))
  assert.equal(result(), 'unknown')
})
