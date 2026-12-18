// User preference shared by the Electron main process and the two Companion plugin hosts.
// The DSH workspace lives below run/work. The model has no preference-setting tool.
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

function modeFile(root, group) {
  if (group !== 'tool' && group !== 'computer') throw Error('Unknown approval group')
  return join(root, 'run', group + '-approval.json')
}
export function readToolMode(root, group = 'tool') {
  let fd
  try {
    fd = openSync(
      modeFile(root, group),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > 256 || stat.uid !== process.getuid() || stat.mode & 0o077)
      return 'ask'
    const setting = JSON.parse(readFileSync(fd, 'utf8'))
    return setting.version === 1 && setting.mode === 'auto' ? 'auto' : 'ask'
  } catch {
    return 'ask'
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

export function saveToolMode(root, mode, group = 'tool') {
  if (!['ask', 'auto'].includes(mode)) throw Error('Unknown tool approval mode')
  const file = modeFile(root, group)
  const tmp = file + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify({ version: 1, mode }) + '\n', { flag: 'wx', mode: 0o600 })
  renameSync(tmp, file)
  if (readToolMode(root, group) !== mode) throw Error('Cannot save approval mode')
}
