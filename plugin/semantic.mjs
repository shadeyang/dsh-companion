import { execFile } from 'node:child_process'
import { realpathSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'

export function localEncoder(root) {
  try {
    const entry = realpathSync(join(root, 'run/dsh/profiles/companion/companion.mjs'))
    const file = join(dirname(entry), '../voice/semantic')
    if (existsSync(file)) return file
  } catch {
    /* no local models on this host */
  }
}
const digest = (s) => createHash('sha256').update(s).digest('hex')
function batch(file, lines) {
  return new Promise((resolve, reject) => {
    const proc = execFile(file, [], { timeout: 3500, maxBuffer: 16 * 1024 * 1024 }, (err, out) => {
      if (err) return reject(err)
      try {
        const rows = JSON.parse(out)
        if (rows.length !== lines.length) throw Error('EMBEDDING_COUNT')
        resolve(
          rows.map((row) =>
            row.map((s) => {
              const bytes = Buffer.from(s, 'base64')
              return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
            }),
          ),
        )
      } catch (e) {
        reject(e)
      }
    })
    proc.stdin.on('error', reject)
    proc.stdin.end(JSON.stringify(lines))
  })
}
function cosine(a, b) {
  if (a.length !== b.length) return 0
  let n = 0
  for (let i = 0; i < a.length; i++) n += a[i] * b[i]
  return n
}
// Use related words for recall, sentence similarity for ordering. A high
// sentence score by itself is common even for unrelated short Chinese text.
function rank(q, v) {
  let strongest = 0,
    total = 0
  for (let i = 1; i < q.length; i++) {
    let best = 0
    for (let j = 1; j < v.length; j++) best = Math.max(best, cosine(q[i], v[j]))
    strongest = Math.max(best, strongest)
    if (best >= 0.52) total += best
  }
  if (strongest < 0.63 && total < 1.08) return 0
  return strongest + 0.22 * total + 0.45 * cosine(q[0], v[0])
}
const pools = new Map()
export class SemanticIndex {
  constructor(file) {
    this.file = file
    // DSH may give each session a separate plugin context.
    if (file && !pools.has(file)) pools.set(file, new Map())
    this.cache = pools.get(file)
  }
  async search(query, rows) {
    if (!this.file || !rows.length) return []
    const entries = rows.map((row) => ({ row, key: digest(row.text) }))
    const missing = entries.filter((x) => !this.cache.has(x.key))
    const pending = missing.slice(-180)
    const [q, ...vectors] = await batch(this.file, [query, ...pending.map((x) => x.row.text)])
    pending.forEach(({ key }, i) => this.cache.set(key, vectors[i]))
    // Bound per-process memory and CPU. New entries are available immediately.
    while (this.cache.size > 3500) this.cache.delete(this.cache.keys().next().value)
    if (q.length < 2) return []
    const matches = []
    for (const { key, row } of entries) {
      const v = this.cache.get(key)
      if (!v) continue
      const score = rank(q, v)
      if (score) matches.push({ id: row.id, score, time: row.time || 0 })
    }
    return matches.sort((a, b) => b.score - a.score || b.time - a.time).slice(0, 3)
  }
}
