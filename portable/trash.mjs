import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { homedir } from 'node:os'

const ledger = (root) => join(root, 'run/trash.json')
const MAX_ENTRIES = 200
const MAX_ITEMS = 2000

// The system trash keeps the real copy. This digest tells a restored folder
// apart from another folder that happens to carry the same name.
export function fingerprint(dir) {
  const items = []
  const visit = (path, prefix) => {
    let entries
    try {
      entries = readdirSync(path, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (items.length >= MAX_ITEMS) return
      if (entry.name.startsWith('.')) continue
      const child = join(path, entry.name)
      if (entry.isDirectory()) visit(child, prefix + entry.name + '/')
      else if (entry.isFile()) {
        let size = 0
        try {
          size = statSync(child).size
        } catch {}
        items.push(prefix + entry.name + ':' + size)
      }
    }
  }
  visit(dir, '')
  items.sort()
  return createHash('sha256').update(items.join('\n')).digest('hex')
}

export function list(root) {
  try {
    const parsed = JSON.parse(readFileSync(ledger(root), 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function write(root, entries) {
  await mkdir(dirname(ledger(root)), { recursive: true })
  await writeFile(ledger(root), JSON.stringify(entries, null, 2) + '\n', { mode: 0o600 })
}

export async function record(root, { kind, label, path, meta }) {
  const entries = list(root)
  const entry = {
    id: randomUUID(),
    kind,
    label,
    path,
    base: basename(path),
    digest: fingerprint(path),
    stamp: Date.now(),
    meta: meta || {},
  }
  entries.unshift(entry)
  await write(root, entries.slice(0, MAX_ENTRIES))
  return entry
}

export async function forget(root, id) {
  await write(root, list(root).filter((entry) => entry.id !== id))
}

export function trashDir() {
  return join(homedir(), '.Trash')
}

// macOS renames a trashed item only when the name is taken, so the original
// name is the prefix. The digest keeps a same-named folder from being picked.
export async function restore(root, id, home = trashDir()) {
  const entry = list(root).find((item) => item.id === id)
  if (!entry) throw Error('回收站条目已不存在')
  if (existsSync(entry.path)) throw Error('原位置已有同名内容，请先移走')
  let names = []
  try {
    names = readdirSync(home)
  } catch {
    names = []
  }
  for (const name of names) {
    if (name !== entry.base && !name.startsWith(entry.base + ' ')) continue
    const candidate = join(home, name)
    if (fingerprint(candidate) !== entry.digest) continue
    await rename(candidate, entry.path)
    await forget(root, id)
    return entry
  }
  throw Error('废纸篓里找不到这一项，可能已被清空')
}
