import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cachedDisplayValue } from '../plugin/display-cache.mjs'

test('display cache reuses unchanged files and detects replacement, deletion and repair', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'companion-display-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'settings')
  const read = cachedDisplayValue((path) => JSON.parse(readFileSync(path, 'utf8')))
  writeFileSync(file, '{"id":1}')
  const first = read(file)
  assert.equal(read(file), first)
  writeFileSync(file + '.tmp', '{"id":2}')
  renameSync(file + '.tmp', file)
  assert.equal(read(file).id, 2)
  writeFileSync(file, 'broken')
  assert.throws(() => read(file))
  rmSync(file)
  assert.throws(() => read(file))
  writeFileSync(file, '{"id":3}')
  assert.equal(read(file).id, 3)
})
