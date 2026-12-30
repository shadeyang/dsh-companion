// The signed native helper owns a separate Keychain key. Electron Safe Storage
// remains the source of truth for enrollment, backups and non-local builds.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const limit = 8_000_000
function transform(helper, operation, input) {
  return execFileSync(helper, [operation], {
    input,
    timeout: 3000,
    maxBuffer: limit,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: {},
  })
}

export function matchingCodec(root, people, original, helper, run = transform) {
  if (!existsSync(helper)) return original
  const templates = [...new Set(people.flatMap(p => [
    p.sealed, p.examples, p.short, p.shortHistory, p.shortNoise, p.everyday, p.everydayHistory,
  ].flat()).filter(Boolean))]
  // Authenticate the precise ordered list of encrypted templates, including
  // noisy short-phrase variants, without storing labels or raw recordings.
  const context = createHash('sha256').update(JSON.stringify(templates)).digest()
  const path = join(root, 'speakers.cache')
  const codec = vectors => {
    const byTemplate = new Map(templates.map((value, i) => [value, vectors[i]]))
    return { open: value => byTemplate.get(value) }
  }
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat?.isFile() && stat.size > 28 && stat.size <= limit) {
      const input = Buffer.concat([context, readFileSync(path)])
      const vectors = JSON.parse(run(helper, 'open', input).toString())
      if (Array.isArray(vectors) && vectors.length === templates.length) return codec(vectors)
    }
  } catch {
    // Missing key, corrupt cache or changed enrollment: require the original.
  }

  // Propagate any Safe Storage refusal to the existing voice error handling.
  const vectors = templates.map(value => original.open(value))
  const tmp = path + '.' + randomUUID()
  let wrote = false
  try {
    const data = Buffer.from(JSON.stringify(vectors))
    const encrypted = run(helper, 'seal', Buffer.concat([context, data]))
    if (encrypted.length !== data.length + 28 || encrypted.length > limit) return codec(vectors)
    writeFileSync(tmp, encrypted, { flag: 'wx', mode: 0o600 })
    wrote = true
    renameSync(tmp, path)
    wrote = false
  } catch {
    // A failed cache write must never invalidate a working enrollment.
  } finally {
    if (wrote) {
      try { unlinkSync(tmp) } catch { /* best effort cleanup of encrypted temp file */ }
    }
  }
  return codec(vectors)
}
