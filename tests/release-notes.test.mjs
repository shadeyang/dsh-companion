import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const notes = (value) =>
  execFileSync(process.execPath, ['scripts/release-notes.mjs', value], {
    cwd: root,
    encoding: 'utf8',
  })

test('release notes include the changelog entry and download caveats', () => {
  const text = notes(version)
  assert.ok(text.startsWith(`## ${version} `))
  assert.match(text, /ad-hoc/)
  assert.match(text, /Open Anyway/)
  assert.match(text, new RegExp(`shasum -a 256 -c DSH-Companion-${version.replaceAll('.', '\\.')}-arm64\\.zip\\.sha256`))
  assert.match(text, /#直接下载-release-版本/)
})

test('release notes reject a version without a changelog entry', () => {
  assert.throws(() => notes('0.0.0'))
})
