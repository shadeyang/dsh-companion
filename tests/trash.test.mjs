import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fingerprint, forget, list, record, restore } from '../portable/trash.mjs'

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-trash-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function folder(root, name, files) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  for (const [file, body] of Object.entries(files)) {
    const path = join(dir, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, body)
  }
  return dir
}

test('a trashed resource is recorded and found again in the system trash', async (t) => {
  const root = temp(t)
  const source = folder(root, 'voice', { 'model.onnx': 'model' })
  const entry = await record(root, { kind: 'resource', label: '语音模型', path: source })
  assert.equal(list(root).length, 1)
  assert.equal(list(root)[0].label, '语音模型')

  const home = temp(t)
  folder(home, 'voice', { 'model.onnx': 'model' })
  rmSync(source, { recursive: true, force: true })

  await restore(root, entry.id, home)
  assert(existsSync(join(source, 'model.onnx')))
  assert.equal(list(root).length, 0)
})

test('a renamed trashed item is still found', async (t) => {
  const root = temp(t)
  const source = folder(root, 'Mao', { 'Mao.model3.json': '{}' })
  const entry = await record(root, { kind: 'character', label: 'Mao', path: source })
  const home = temp(t)
  folder(home, 'Mao 2026-12-25 at 10.20.00', { 'Mao.model3.json': '{}' })
  rmSync(source, { recursive: true, force: true })
  await restore(root, entry.id, home)
  assert(existsSync(join(source, 'Mao.model3.json')))
})

test('a same-named folder with other content is not restored', async (t) => {
  const root = temp(t)
  const source = folder(root, 'Mao', { 'Mao.model3.json': '{}' })
  const entry = await record(root, { kind: 'character', label: 'Mao', path: source })
  const home = temp(t)
  folder(home, 'Mao', { 'other.txt': 'x' })
  rmSync(source, { recursive: true, force: true })
  await assert.rejects(() => restore(root, entry.id, home), /找不到/)
  assert.equal(list(root).length, 1)
})

test('an emptied trash is reported and keeps the record', async (t) => {
  const root = temp(t)
  const source = folder(root, 'Mao', { 'Mao.model3.json': '{}' })
  const entry = await record(root, { kind: 'character', label: 'Mao', path: source })
  rmSync(source, { recursive: true, force: true })
  await assert.rejects(() => restore(root, entry.id, temp(t)), /找不到/)
  assert.equal(list(root).length, 1)
})

test('a record can be dropped without touching the trash', async (t) => {
  const root = temp(t)
  const source = folder(root, 'Mao', { 'Mao.model3.json': '{}' })
  const entry = await record(root, { kind: 'character', label: 'Mao', path: source })
  await forget(root, entry.id)
  assert.equal(list(root).length, 0)
  assert(existsSync(source))
})

test('folders with the same files share a fingerprint and others do not', (t) => {
  const root = temp(t)
  const one = folder(root, 'one', { 'a.txt': 'a', 'b/c.txt': 'c' })
  const same = folder(root, 'same', { 'b/c.txt': 'c', 'a.txt': 'a' })
  const other = folder(root, 'other', { 'a.txt': 'b' })
  assert.equal(fingerprint(one), fingerprint(same))
  assert.notEqual(fingerprint(one), fingerprint(other))
})
