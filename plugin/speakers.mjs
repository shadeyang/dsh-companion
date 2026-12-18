// Only profile labels and opaque, OS-encrypted templates live in the registry.
// The OS decryption key stays in the Electron main process.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { execFile } from 'node:child_process'

export const OWNER = 'owner',
  UNKNOWN = 'unknown'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const label = /^[\p{L}\p{N}·][\p{L}\p{N}· _-]{0,19}$/u
const file = (root) => join(root, 'speakers.json')
const revision = (root) => lstatSync(file(root), { throwIfNoEntry: false, bigint: true })?.mtimeNs
export const shortProfiles = (root) =>
  roster(root)
    .filter((p) => p.short)
    .map((p) => p.id)
export const registered = (root) => !!root && existsSync(file(root))
export function roster(root) {
  if (!registered(root)) return []
  const info = lstatSync(file(root))
  if (!info.isFile() || info.size > 2000000) throw Error('BAD_ROSTER')
  const data = JSON.parse(readFileSync(file(root), 'utf8'))
  if (
    data.version !== 1 ||
    !Array.isArray(data.people) ||
    data.people.length > 24 ||
    !data.people.every(
      (p) =>
        (p.id === OWNER || uuid.test(p.id)) &&
        typeof p.name === 'string' &&
        label.test(p.name) &&
        typeof p.alias === 'string' &&
        label.test(p.alias) &&
        typeof p.sealed === 'string' &&
        p.sealed.length > 32 &&
        (p.short === undefined ||
          (Array.isArray(p.short) &&
            p.short.length === 3 &&
            p.short.every((x) => typeof x === 'string' && x.length > 32))),
    ) ||
    new Set(data.people.map((p) => p.id)).size !== data.people.length
  )
    throw Error('BAD_ROSTER')
  return data.people
}
export const publicPeople = (root) =>
  roster(root).map(({ id, name, alias }) => ({ id, name, alias }))
export function participant(root, id) {
  if (!id || id === OWNER) return { id: OWNER, ...publicPeople(root).find((x) => x.id === OWNER) }
  return publicPeople(root).find((x) => x.id === id) || { id: UNKNOWN }
}
export function normalized(values) {
  if (!Array.isArray(values) || values.length !== 192 || !values.every(Number.isFinite))
    throw Error('BAD_VECTOR')
  const norm = Math.hypot(...values)
  if (norm < 1e-6 || !Number.isFinite(norm)) throw Error('BAD_VECTOR')
  return values.map((n) => n / norm)
}
export const cosine = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0)
export function template(samples) {
  if (!Array.isArray(samples) || samples.length !== 3) throw Error('THREE_SAMPLES')
  const vectors = samples.map(normalized)
  for (const v of vectors)
    for (const w of vectors) if (cosine(v, w) < 0.5) throw Error('INCONSISTENT')
  return normalized(vectors[0].map((_, i) => vectors.reduce((t, v) => t + v[i], 0)))
}
function scores(people, vector, codec) {
  const v = normalized(vector)
  return people
    .map((p) => ({ id: p.id, score: cosine(v, normalized(codec.open(p.sealed))) }))
    .sort((a, b) => b.score - a.score)
}
// A short phrase must carry its own voice evidence. No winner by recency
// alone, and no relaxed decision if two enrolled voices are nearly tied.
export function matchSpeaker(root, vector, codec, { voiced = 16000, recentId = null } = {}) {
  const people = roster(root)
  const ranked = scores(people, vector, codec)
  const [first, second] = ranked
  const unknown = { id: UNKNOWN, score: first?.score || 0 }
  if (!first || !Number.isFinite(voiced) || voiced < 2560) return unknown
  const gap = first.score - (second?.score ?? -1)
  if (voiced >= 16000) return first.score >= 0.71 && gap >= 0.1 ? first : unknown
  // Supplemental templates are opt-in. Compare against the other speakers'
  // short templates too, so a strong conflicting result cannot be ignored.
  const v = normalized(vector)
  const extra = people
    .filter((p) => p.short)
    .map((p) => ({
      id: p.id,
      score: Math.max(...p.short.map((s) => cosine(v, normalized(codec.open(s))))),
    }))
    .sort((a, b) => b.score - a.score)
  if (extra[0]?.score >= 0.78) {
    const hit = extra[0]
    const base = ranked.find((p) => p.id === hit.id)
    if (
      base.score < 0.36 ||
      first.score - base.score > 0.04 ||
      hit.score - (extra[1]?.score ?? -1) < 0.1 ||
      ranked.some((p) => p.id !== hit.id && p.score > hit.score - 0.08)
    )
      return unknown
    return hit
  }
  if (first.score >= 0.71 && gap >= 0.1) return first
  if (voiced >= 3840 && first.id === recentId && first.score >= 0.65 && gap >= 0.08) return first
  return unknown
}

export function checkShortSample(root, id, vector, codec) {
  const ranked = scores(roster(root), vector, codec)
  const own = ranked.find((p) => p.id === id)
  if (!own || own.score < 0.36 || ranked[0].score - own.score > 0.04) throw Error('SHORT_MISMATCH')
}

export function changeShortSamples(root, id, samples, codec) {
  const people = roster(root)
  const person = people.find((p) => p.id === id)
  if (!person) throw Error('MISSING_SPEAKER')
  if (samples === null) delete person.short
  else {
    if (!Array.isArray(samples) || samples.length !== 3) throw Error('THREE_SAMPLES')
    for (const sample of samples) checkShortSample(root, id, sample, codec)
    person.short = samples.map((v) => codec.seal(normalized(v)))
  }
  persist(root, people)
}

export function updateSpeaker(root, edit, codec) {
  const people = roster(root)
  const idx = people.findIndex((p) => p.id === edit.id)
  if (edit.op === 'delete') {
    if (idx < 0) throw Error('MISSING_SPEAKER')
    people.splice(idx, 1)
  } else {
    const name = edit.name?.trim(),
      alias = edit.alias?.trim()
    if (!name || !alias || !label.test(name) || !label.test(alias)) throw Error('LABEL')
    if (people.some((p, i) => i !== idx && p.name === name)) throw Error('DUPLICATE_NAME')
    if (idx < 0 && edit.id !== OWNER && edit.id !== 'new') throw Error('MISSING_SPEAKER')
    const id = idx >= 0 ? edit.id : edit.id === OWNER ? OWNER : randomUUID()
    if (idx < 0 && people.length >= 24) throw Error('LIMIT')
    let sealed = people[idx]?.sealed
    if (edit.samples) {
      const v = template(edit.samples)
      if (
        scores(
          people.filter((p) => p.id !== id),
          v,
          codec,
        ).some((p) => p.score >= 0.78)
      )
        throw Error('DUPLICATE_VOICE')
      sealed = codec.seal(v)
    }
    if (!sealed) throw Error('THREE_SAMPLES')
    const short = edit.samples ? undefined : people[idx]?.short
    people[idx < 0 ? people.length : idx] = { id, name, alias, sealed, short }
  }
  persist(root, people)
}
function persist(root, people) {
  const path = file(root),
    temp = path + '.' + randomUUID()
  if (!people.length) {
    unlinkSync(path)
    return
  }
  try {
    writeFileSync(temp, JSON.stringify({ version: 1, people }), {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    renameSync(temp, path)
  } finally {
    if (existsSync(temp)) unlinkSync(temp)
  }
}

// Speaker-specific sessions have a reserved UUID prefix. Even a missing
// mapping (e.g. after deletion or migration) must not select owner memory.
const privateSession = /^session-d54ca11e-[a-f0-9-]{27}$/
export const guestSession = (id) => privateSession.test(id)
export function guestUid(root, id) {
  const uid = 'session-d54ca11e-' + randomUUID().slice(9)
  const dir = join(root, 'run', 'speaker-sessions')
  mkdirSync(dir, { mode: 0o700, recursive: true })
  if (uuid.test(id)) writeFileSync(join(dir, uid), id, { flag: 'wx', mode: 0o600 })
  return uid
}
export function sessionSpeaker(root, uid) {
  if (!guestSession(uid)) return participant(root, OWNER)
  try {
    const id = readFileSync(join(root, 'run', 'speaker-sessions', uid), 'utf8')
    if (uuid.test(id)) return participant(root, id)
  } catch {}
  return { id: UNKNOWN }
}

export async function extractSpeaker(root, payload, samples, signal) {
  if (!Array.isArray(samples) || samples.length < 2560) throw Error('TOO_SHORT')
  if (!existsSync(join(root, 'voice', 'speaker.onnx'))) throw Error('SPEAKER_MODEL')
  const result = await new Promise((resolve, reject) => {
    const child = execFile(
      join(payload, 'voice', 'voice'),
      [join(root, 'voice')],
      {
        timeout: 12000,
        maxBuffer: 65536,
        signal,
        env: { LANG: 'en_US.UTF-8' },
      },
      (error, stdout) => {
        if (error) return reject(Error('SPEAKER_MODEL'))
        try {
          const data = JSON.parse(stdout)
          if (data.error) reject(Error(data.error))
          else resolve(data)
        } catch {
          reject(Error('SPEAKER_MODEL'))
        }
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify({ op: 'speaker', samples }) + '\n')
  })
  if (
    !Number.isSafeInteger(result.voiced) ||
    result.voiced < 2560 ||
    result.voiced > samples.length
  )
    throw Error('TOO_SHORT')
  return { vector: normalized(result.vector), voiced: result.voiced }
}
// Held in one peer only. Discard on session/profile change or expiry. Short
// matches can use an anchor, never create one or extend its lifetime.
export class RecentVoice {
  #last
  #timer
  clear() {
    clearTimeout(this.#timer)
    this.#last = undefined
  }
  remember(id, vector, version, now = Date.now()) {
    this.clear()
    if (id === UNKNOWN) return
    this.#last = { id, vector: normalized(vector), version, time: now }
    this.#timer = setTimeout(() => this.clear(), 45000)
    this.#timer.unref?.()
  }
  support(vector, version, now = Date.now()) {
    const last = this.#last
    if (!last || version !== last.version || now - last.time >= 45000 || now < last.time) {
      this.clear()
      return null
    }
    return cosine(normalized(vector), last.vector) >= 0.62 ? last.id : null
  }
}
// The DSH worker has no decryption API. The local socket returns only a match ID.
export async function identifySpeaker(root, samples, signal, recent) {
  if (!registered(root)) return { id: UNKNOWN }
  try {
    const version = revision(root)
    const { vector, voiced } = await extractSpeaker(
      root,
      process.env.COMPANION_PAYLOAD,
      samples,
      signal,
    )
    const recentId = voiced < 16000 ? recent?.support(vector, version) : null
    const run = join(root, 'run')
    const key = readFileSync(join(run, 'approval.key'), 'utf8').trim()
    const id = await new Promise((resolve, reject) => {
      const query = request(
        {
          socketPath: join(run, 'approval.sock'),
          path: '/speaker',
          method: 'POST',
          agent: false,
          headers: { authorization: 'Bearer ' + key },
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        },
        async (res) => {
          try {
            let raw = ''
            for await (const chunk of res) raw += chunk
            resolve(res.statusCode === 200 ? JSON.parse(raw).id : UNKNOWN)
          } catch (e) {
            reject(e)
          }
        },
      )
      query.on('error', reject)
      query.end(JSON.stringify({ vector, voiced, recentId }))
    })
    if (
      (id === OWNER || uuid.test(id)) &&
      version === revision(root) &&
      publicPeople(root).some((p) => p.id === id)
    )
      return { id, voiced, vector, version }
    return { id: UNKNOWN, voiced }
  } catch (err) {
    signal.throwIfAborted()
    return { id: UNKNOWN, voiced: err.message === 'TOO_SHORT' ? 0 : undefined }
  }
}
