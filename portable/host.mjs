import { standaloneProfile } from './providers.mjs'
import { recover } from './identity.mjs'
import { spawn } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  renameSync,
  writeFileSync,
  realpathSync,
  lstatSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'

const mkdir = (dir) => mkdirSync(dir, { recursive: true, mode: 0o700 })
function write(file, content) {
  const temp = file + '.' + randomBytes(8).toString('hex')
  writeFileSync(temp, content, { flag: 'wx', mode: 0o600 })
  renameSync(temp, file)
}
export function overlay(profile, payload, root) {
  const patch = join(profile, 'cordis.patch.yml')
  if (!existsSync(join(profile, 'package.json')))
    throw Error('请先打开 DeepSeek Harness，完成首次启动和模型配置，再重试。')
  const read = () => (existsSync(patch) ? readFileSync(patch, 'utf8') : '')
  const original = read()
  const begin = '# BEGIN local.dsh-companion managed workspace\n'
  const end = '# END local.dsh-companion managed workspace\n'
  const left = original.split(begin),
    right = original.split(end)
  if (
    left.length !== right.length ||
    left.length > 2 ||
    original.indexOf(begin) > original.indexOf(end) ||
    (left.length === 1 && original.includes('id: dsh-companion-host'))
  )
    throw Error('已有桌宠插件的配置标记不完整，已保留 DSH 原配置。')
  const base = left.length === 1 ? original : left[0] + right[1]
  const template = readFileSync(join(payload, 'integration/desktop.patch.yml'), 'utf8')
  const files = [
    'integration/desktop',
    ...[
      'turn',
      'models',
      'auxiliary',
      'learning',
      'expressions',
      'system-tools',
      'approval-mode',
      'access',
      'group-memory',
      'approval-bridge',
      'computer-consent',
      'soul',
      'display-cache',
      'speakers',
      'moments',
      'semantic',
      'growth',
      'workspace',
    ].map((n) => 'plugin/' + n),
  ].map((n) => [n.split('/')[1] + '.mjs', readFileSync(join(payload, n + '.mjs'))])
  const hash = createHash('sha256').update(root).update(template)
  for (const [name, contents] of files) hash.update(name).update(contents)
  const version = hash.digest('hex').slice(0, 16)
  const dest = join(profile, 'dsh-companion', version)
  mkdir(dest)
  for (const [name, contents] of files) {
    const path = join(dest, name)
    if (!existsSync(path)) write(path, contents)
    if (!readFileSync(path).equals(contents)) throw Error('DSH 用户目录中的桌宠插件校验失败。')
  }
  const content =
    base +
    (base && !base.endsWith('\n') ? '\n' : '') +
    begin +
    template.replaceAll('VERSION', version).replaceAll('ROOT_PATH', () => JSON.stringify(root)) +
    end
  if (original === content) return false
  mkdir(join(root, 'backups'))
  write(join(root, 'backups', 'profile-' + Date.now() + '.yml'), original)
  if (read() !== original) throw Error('DSH 正在更新配置，请稍后再试。')
  write(patch, content)
  return true
}
export function prepare(home, root, payload) {
  const run = join(root, 'run'),
    work = join(run, 'work')
  for (const dir of ['run/history', 'run/desktop-profile', 'voice', 'run/dsh/profiles/companion'])
    mkdir(join(root, dir))
  if (lstatSync(work, { throwIfNoEntry: false })?.isSymbolicLink() && !existsSync(work))
    renameSync(work, work + '.previous-' + Date.now())
  if (!existsSync(work)) mkdir(work)
  recover(root)
  const key = join(run, 'key')
  if (!existsSync(key)) {
    // Existing explicit choices survive upgrades. New profiles start with confirmation.
    const mode = join(run, 'tool-approval.json')
    if (!lstatSync(mode, { throwIfNoEntry: false })) {
      writeFileSync(mode, JSON.stringify({ version: 1, mode: 'ask' }) + '\n', {
        flag: 'wx',
        mode: 0o600,
      })
    }
    write(key, randomBytes(32).toString('hex'))
  }
  const token = readFileSync(key, 'utf8').trim()
  if (!/^[0-9a-f]{64}$/.test(token)) throw Error('桌宠本机连接密钥异常。')
  write(join(run, 'model_dict.json'), readFileSync(join(root, 'assets/model_dict.json')))
  const dest = join(run, 'dsh/profiles/companion')
  write(join(dest, 'package.json'), readFileSync(join(payload, 'profile/package.json')))
  const template = readFileSync(join(payload, 'profile/cordis.patch.yml'), 'utf8')
  const desktop = join(home, '.dsh/profiles/desktop')
  write(
    join(dest, 'cordis.patch.yml'),
    standaloneProfile(template, join(desktop, 'cordis.patch.yml')),
  )
  const link = join(dest, 'companion.mjs')
  if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link)
  symlinkSync(join(payload, 'plugin/index.mjs'), link)
  overlay(desktop, payload, root)
  return { token, cwd: realpathSync(work) }
}

export function service({ home, root, payload, cli, notify, port = 12493 }) {
  const run = join(root, 'run'),
    log = join(run, 'server.log')
  let child,
    closing = false
  const alive = (p) => p && p.exitCode === null && p.signalCode === null
  async function stop() {
    const p = child
    if (!alive(p)) return
    const exited = once(p, 'exit').catch(() => {})
    const timer = setTimeout(() => {
      if (alive(p)) p.kill('SIGKILL')
    }, 6000)
    p.kill('SIGTERM')
    await exited
    clearTimeout(timer)
  }
  async function command(op) {
    if (op !== 'server') await stop()
    if (op === 'stop-server' || alive(child) || closing) return
    if (!existsSync(cli))
      throw Error(
        '请将 DeepSeek Harness 安装在「应用程序」或个人「应用程序」目录，打开并登录后重试。',
      )
    const { cwd, token } = prepare(home, root, payload)
    const fd = openSync(log, 'a', 0o600)
    let p,
      started = false
    try {
      p = child = spawn(cli, ['--profile', 'companion'], {
        cwd,
        stdio: ['ignore', fd, fd],
        env: {
          HOME: home,
          LANG: 'en_US.UTF-8',
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin',
          TMPDIR: process.env.TMPDIR,
          DSH_HOME: join(run, 'dsh'),
          COMPANION_ROOT: root,
          COMPANION_PORT: String(port),
          COMPANION_PAYLOAD: payload,
          COMPANION_CREDENTIALS: join(home, '.dsh/.credentials.yaml'),
          COMPANION_SESSIONS: join(home, '.dsh/sessions'),
          COMPANION_ATTACHMENT_HOME: join(home, '.dsh'),
          COMPANION_PARENT: String(process.pid),
        },
      })
    } finally {
      closeSync(fd)
    }
    p.on('error', () => {})
    p.once('exit', (code, signal) => {
      if (started && !closing && !p.killed) notify?.(code, signal)
    })
    try {
      const until = Date.now() + 45000
      while (alive(p) && p.pid && Date.now() < until && !closing) {
        await pause(200)
        const response = await fetch('http://127.0.0.1:' + port + '/health', {
          signal: AbortSignal.timeout(2200),
          redirect: 'error',
          headers: { authorization: 'Bearer ' + token },
        })
          .then((r) => (r.ok ? r.json() : {}))
          .catch(() => null)
        if (response && response.pid !== p.pid)
          throw Error('桌宠服务端口已被其他程序占用。请先退出旧版桌宠。')
        if (response?.name === 'dsh-companion' && response.cwd === cwd) {
          started = true
          return token
        }
      }
      throw Error('服务启动失败，请查看 ' + log)
    } catch (error) {
      await stop()
      throw error
    }
  }
  return {
    command,
    alive: () => !!alive(child),
    close: () => {
      closing = true
      return stop()
    },
  }
}
