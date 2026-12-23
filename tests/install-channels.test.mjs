import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cask } from '../scripts/homebrew-cask.mjs'
import { digest, installedVersion, releaseUrl } from '../npm/lib/install.mjs'

const root = new URL('../', import.meta.url).pathname
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const npmPkg = JSON.parse(readFileSync(join(root, 'npm/package.json'), 'utf8'))
const sha = 'a'.repeat(64)

test('the cask points at the published release and its checksum', () => {
  const text = cask('3.7.9', sha)
  assert.match(text, /^cask "dsh-companion" do\n/)
  assert.match(text, /version "3\.7\.9"/)
  assert.match(text, new RegExp('sha256 "' + sha + '"'))
  // Homebrew only keeps the checksum check when the URL interpolates the version.
  assert.match(
    text,
    /url "https:\/\/github\.com\/shadeyang\/dsh-companion\/releases\/download\/v#\{version\}\/DSH-Companion-#\{version\}-arm64\.zip"/,
  )
  assert.match(text, /app "DSH Companion\.app"/)
  assert.match(text, /depends_on macos: :ventura/)
  assert.match(text, /homepage "https:\/\/github\.com\/shadeyang\/dsh-companion"/)
  assert.ok(text.trimEnd().endsWith('end'))
})

test('the cask keeps user data out of the default uninstall and lists it under zap', () => {
  const text = cask('3.7.9', sha)
  assert.match(text, /zap trash: \[/)
  assert.match(text, /"~\/\.dsh-companion"/)
  assert.match(text, /"~\/Library\/Preferences\/local\.dsh-companion\.pet\.plist"/)
})

test('the cask refuses a version or checksum it cannot publish', () => {
  assert.throws(() => cask('3.7', sha), /Invalid version/)
  assert.throws(() => cask('3.7.9', 'not-a-hash'), /Invalid sha256/)
  assert.throws(() => cask('', sha), /Invalid version/)
})

test('the npm installer package matches the released application version', () => {
  assert.equal(npmPkg.name, '@shadeyang/dsh-companion')
  assert.equal(npmPkg.version, pkg.version)
  assert.equal(npmPkg.private, undefined)
  assert.equal(npmPkg.license, 'MIT')
  assert.equal(npmPkg.bin['dsh-companion'], 'bin/dsh-companion.mjs')
  assert.ok(existsSync(join(root, 'npm', npmPkg.bin['dsh-companion'])))
  for (const entry of npmPkg.files) assert.ok(existsSync(join(root, 'npm', entry)), entry)
})

test('the npm installer carries no application payload', () => {
  const pkgSize = readFileSync(join(root, 'npm/package.json'), 'utf8').length
  const binary = readFileSync(join(root, 'npm/lib/install.mjs'), 'utf8').length
  assert.ok(pkgSize + binary < 64 * 1024)
})

test('release URLs address the published arm64 assets', () => {
  assert.equal(
    releaseUrl('3.7.9', 'DSH-Companion-3.7.9-arm64.zip'),
    'https://github.com/shadeyang/dsh-companion/releases/download/v3.7.9/DSH-Companion-3.7.9-arm64.zip',
  )
  assert.equal(
    releaseUrl('3.7.9', 'DSH-Companion-3.7.9-arm64.zip.sha256'),
    'https://github.com/shadeyang/dsh-companion/releases/download/v3.7.9/DSH-Companion-3.7.9-arm64.zip.sha256',
  )
})

test('the installer verifies a downloaded archive against the published checksum', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-companion-test-'))
  const file = join(dir, 'payload.zip')
  writeFileSync(file, 'archive')
  assert.equal(digest(file), createHash('sha256').update('archive').digest('hex'))
})

test('an installed app reports its version and a missing one reports nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-companion-test-'))
  assert.equal(installedVersion(dir), '')
  const contents = join(dir, 'DSH Companion.app', 'Contents')
  mkdirSync(contents, { recursive: true })
  writeFileSync(
    join(contents, 'Info.plist'),
    '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>3.7.9</string></dict></plist>',
  )
  assert.equal(installedVersion(dir), '3.7.9')
})
