import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
export const repositoryName = (value) =>
  typeof value === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/.test(value)
const read = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}
export function settings(root, payload = '') {
  const s = read(join(root, 'downloads.json'))
  const repo = s.repository || (payload && read(join(payload, 'repository.json')).repository)
  return { repository: repositoryName(repo) ? repo : '', mirror: normalizeMirror(s.mirror) || '' }
}
function normalizeMirror(value) {
  if (!value || typeof value !== 'string' || value.length > 384) return ''
  try {
    const u = new URL(value)
    if (u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash)
      return u.href.replace(/\/+$/, '')
  } catch {}
  return ''
}
export function saveSettings(root, { repository, mirror }) {
  repository = repository
    .trim()
    .replace(/^https:\/\/github.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/, '')
  mirror = mirror.trim()
  if (repository && !repositoryName(repository))
    throw Error('请填写 owner/repo 格式的 GitHub 仓库名')
  if (mirror && !normalizeMirror(mirror)) throw Error('镜像请使用不含账号、参数或锚点的 HTTPS 地址')
  const file = join(root, 'downloads.json'),
    tmp = file + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify({ repository, mirror: normalizeMirror(mirror) }), {
    mode: 0o600,
    flag: 'wx',
  })
  renameSync(tmp, file)
}
export function endpoints(root, source) {
  const { mirror } = settings(root)
  const url = new URL(source)
  if (url.protocol !== 'https:') throw Error('HTTPS required')
  return mirror ? [mirror + '/' + url.hostname + url.pathname, source] : [source]
}
export function releaseInfo(repository, current, tag) {
  const parse = (v) =>
    /^v?(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.exec(v)?.slice(1).map(Number)
  const a = parse(current),
    b = parse(tag)
  if (!repositoryName(repository) || !a || !b) throw Error('未知版本格式')
  const index = a.findIndex((n, i) => n !== b[i])
  return {
    newer: index >= 0 && b[index] > a[index],
    version: b.join('.'),
    url: 'https://github.com/' + repository + '/releases/tag/' + tag,
  }
}
export async function checkRelease(repository, current) {
  if (!repositoryName(repository)) throw Error('请先设置 GitHub 仓库')
  const { stdout } = await promisify(execFile)(
    '/usr/bin/curl',
    [
      '-q',
      '-fsS',
      '--proto',
      '=https',
      '--max-time',
      '15',
      '--max-filesize',
      '2000000',
      'https://api.github.com/repos/' + repository + '/releases/latest',
    ],
    { maxBuffer: 2000000 },
  )
  return releaseInfo(repository, current, JSON.parse(stdout).tag_name)
}
