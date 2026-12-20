import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectIdentity, validateCertificate } from '../scripts/local-signing.mjs'

const selector = 'A'.repeat(40)
const cert = {
  subject: 'CN=DSH Companion Local Code Signing',
  issuer: 'CN=DSH Companion Local Code Signing',
  verify: () => true,
  ca: false,
  keyUsage: ['1.3.6.1.5.5.7.3.3'],
  validFrom: '2026-01-01T00:00:00Z',
  validTo: '2036-01-01T00:00:00Z',
  fingerprint: Array(20).fill('AA').join(':'),
}
test('local code signing requires a self-signed, valid, code-signing-only leaf', () => {
  const now = Date.parse('2026-12-20T12:00:00Z')
  assert.equal(validateCertificate(cert, now), selector)
  for (const patch of [
    { ca: true },
    { subject: 'CN=Other' },
    { issuer: 'CN=Other' },
    { verify: () => false },
    { keyUsage: [] },
    { keyUsage: [...cert.keyUsage, '1.3.6.1.5.5.7.3.1'] },
    { validFrom: '2030-01-01' },
    { validTo: 'invalid' },
    { validTo: '2026-12-20T12:00:00Z' },
  ])
    assert.throws(() => validateCertificate({ ...cert, ...patch }, now))
})
test('missing identity or same name with a different fingerprint never falls back silently', () => {
  const name = '"DSH Companion Local Code Signing"'
  const list = '  1) ' + selector + ' ' + name + '\n  1 valid identities found'
  assert.equal(selectIdentity(selector, list), selector)
  for (const id of ['-', '', name, selector.slice(1), 'B'.repeat(40)])
    assert.throws(() => selectIdentity(id, list))
  assert.throws(() => selectIdentity(selector, '  0 valid identities found'))
})
test(
  'resolving an unconfigured build is read-only and an incomplete pin fails closed',
  { skip: process.platform !== 'darwin' },
  (t) => {
    const home = mkdtempSync(join(tmpdir(), 'companion-sign-check-'))
    t.after(() => rmSync(home, { recursive: true, force: true }))
    const run = () =>
      spawnSync(process.execPath, ['scripts/local-signing.mjs', 'resolve'], {
        env: { HOME: home, PATH: '/usr/bin:/bin' },
        encoding: 'utf8',
      })
    const pin = join(home, 'Library/Application Support/DSH Companion/Signing')
    const first = run()
    assert.equal(first.status, 0)
    assert.equal(first.stdout.trim(), '-')
    assert.equal(existsSync(pin), false)
    mkdirSync(pin, { recursive: true })
    assert.notEqual(run().status, 0)
    writeFileSync(join(pin, 'local-signing.cer'), 'not a certificate')
    assert.notEqual(run().status, 0)
  },
)
