// macOS only. Setup is explicit. Normal builds never change Keychain trust.
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const commonName = 'DSH Companion Local Code Signing'
const home = homedir()
const keychain = join(home, 'Library/Keychains/login.keychain-db')
const folder = join(home, 'Library/Application Support/DSH Companion/Signing')
const pin = join(folder, 'local-signing.cer')
const security = (...args) =>
  execFileSync('/usr/bin/security', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const openssl = (...args) =>
  execFileSync('/usr/bin/openssl', args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: { PATH: '/usr/bin:/bin' },
  })

export function validateCertificate(cert, now = Date.now()) {
  const start = Date.parse(cert.validFrom),
    end = Date.parse(cert.validTo)
  if (
    cert.subject !== 'CN=' + commonName ||
    cert.issuer !== cert.subject ||
    !cert.verify(cert.publicKey) ||
    cert.ca ||
    cert.keyUsage?.join() !== '1.3.6.1.5.5.7.3.3' ||
    !(start <= now && now < end)
  )
    throw Error('Invalid or expired local signing certificate.')
  // codesign uses the SHA-1 identity selector. Compare the complete pinned certificate too.
  return cert.fingerprint.replaceAll(':', '')
}

function readPin() {
  const info = lstatSync(pin)
  if (!info.isFile() || info.uid !== process.getuid() || info.mode & 0o022 || info.size > 16384)
    throw Error('Unsafe local signing configuration.')
  const cert = new X509Certificate(readFileSync(pin))
  const id = validateCertificate(cert)
  const keychainCert = new X509Certificate(
    security('find-certificate', '-p', '-c', commonName, keychain),
  )
  if (!cert.raw.equals(keychainCert.raw))
    throw Error('The local certificate does not match the login keychain.')
  return id
}

function unpinnedIdentity() {
  try {
    security('find-certificate', '-c', commonName, keychain)
    return true
  } catch (e) {
    if (e.status !== 44) throw e
    return false
  }
}

function createIdentity() {
  mkdirSync(join(folder, '..'), { recursive: true, mode: 0o700 })
  const work = mkdtempSync(join(tmpdir(), 'companion-signing-'))
  const key = join(work, 'private.key'),
    cert = join(work, 'signing.cer')
  try {
    openssl('genrsa', '-out', key, '3072')
    const config = join(work, 'request.cnf')
    writeFileSync(config, '[req]\ndistinguished_name = subject\n[subject]\n')
    openssl(
      'req',
      '-config',
      config,
      '-batch',
      '-new',
      '-x509',
      '-sha256',
      '-key',
      key,
      '-days',
      '3652',
      '-subj',
      '/CN=' + commonName,
      '-addext',
      'basicConstraints=critical,CA:FALSE',
      '-addext',
      'keyUsage=critical,digitalSignature',
      '-addext',
      'extendedKeyUsage=critical,codeSigning',
      '-outform',
      'DER',
      '-out',
      cert,
    )
    const raw = readFileSync(cert)
    validateCertificate(new X509Certificate(raw))
    security(
      'import',
      key,
      '-t',
      'priv',
      '-f',
      'openssl',
      '-x',
      '-T',
      '/usr/bin/codesign',
      '-k',
      keychain,
    )
    security('import', cert, '-t', 'cert', '-k', keychain)
    mkdirSync(folder, { mode: 0o700 })
    writeFileSync(pin, raw, { flag: 'wx', mode: 0o600 })
  } finally {
    rmSync(work, { force: true, recursive: true })
  }
}

function trusted() {
  try {
    security('verify-cert', '-L', '-q', '-p', 'codeSign', '-c', pin, '-k', keychain)
    return true
  } catch {
    return false
  }
}

export function selectIdentity(id, validIdentities) {
  if (
    !/^[0-9A-F]{40}$/.test(id) ||
    !validIdentities.split('\n').some((line) => line.trim().split(/\s+/)[1] === id)
  )
    throw Error(
      'Local signing identity unavailable. Run npm run signing:setup. Refusing to switch to ad hoc signing.',
    )
  return id
}

async function main(action) {
  if (process.platform !== 'darwin' || !['setup', 'resolve'].includes(action))
    throw Error('Expected macOS and setup or resolve.')
  process.umask(0o077)
  if (!lstatSync(pin, { throwIfNoEntry: false })) {
    if (
      lstatSync(folder, { throwIfNoEntry: false }) ||
      (lstatSync(keychain, { throwIfNoEntry: false }) && unpinnedIdentity())
    )
      throw Error(
        'Local signing is incomplete. Restore the matching public certificate before continuing.',
      )
    if (action === 'resolve') return console.log('-')
    if (!lstatSync(keychain, { throwIfNoEntry: false }))
      throw Error('A login keychain is required for local signing.')
    createIdentity()
  }
  const id = readPin()
  // Require the certificate and its signing key before changing user trust.
  if (action === 'setup')
    selectIdentity(id, security('find-identity', '-p', 'codesigning', keychain))
  if (action === 'setup' && !trusted()) {
    console.error('Requesting user-only code signing trust for ' + commonName + '.')
    security('add-trusted-cert', '-r', 'trustRoot', '-p', 'codeSign', '-k', keychain, pin)
    // trustd publishes the per-user policy asynchronously. Do not request trust twice.
    for (let i = 0; i < 20 && !trusted(); i++) await delay(250)
  }
  if (!trusted()) throw Error('Local code signing trust is missing. Run npm run signing:setup.')
  selectIdentity(id, security('find-identity', '-v', '-p', 'codesigning', keychain))
  console.log(action === 'resolve' ? id : 'Local code signing identity verified.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main(process.argv[2])
  } catch (e) {
    console.error(e.stderr?.toString().trim() || e.message)
    process.exitCode = 1
  }
}
