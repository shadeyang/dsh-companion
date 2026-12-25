// The renderer can name a resource, never a path. Keep all discovery and
// validation in the main process, including the recheck at confirmation.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, dirname } from 'node:path'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { readPreference, writePreference } from '../plugin/approval-mode.mjs'
import { selectedVoice, naturalPath, ready } from '../plugin/natural-settings.mjs'
import { catalog } from './characters.mjs'
import { forget, record } from './trash.mjs'
const sizeOf = promisify(execFile)
const prefs = (root) => join(root, 'voice', 'removed.json')
const info = (path) => lstatSync(path, { throwIfNoEntry: false })
function controlled(root, path) {
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    if (!info(dir)?.isDirectory()) return false
    if (dir === root) return true
    if (dirname(dir) === dir) return false
  }
}
export function omitted(root, id) {
  return ['asr', 'tts'].includes(id) && readPreference(prefs(root))?.[id] === true
}
export function setOmitted(root, id, value) {
  if (!['asr', 'tts'].includes(id) || !controlled(root, prefs(root))) throw Error('无效的资源选择')
  const state = { asr: omitted(root, 'asr'), tts: omitted(root, 'tts'), [id]: value === true }
  writePreference(prefs(root), state)
}
function manifestOnly(dir, files) {
  const allowed = new Set([...Object.keys(files), '.verified.json', '.DS_Store'])
  function visit(prefix) {
    return readdirSync(join(dir, prefix), { withFileTypes: true }).every((e) => {
      const file = join(prefix, e.name)
      if (e.isDirectory()) return [...allowed].some((f) => f.startsWith(file + '/')) && visit(file)
      return e.isFile() && allowed.has(file)
    })
  }
  return info(join(dir, '.verified.json'))?.isFile() && visit('')
}
function candidates(root, payload) {
  const voice = join(root, 'voice')
  const natural = naturalPath(root, payload)
  const selected = selectedVoice(root)
  const entries = []
  const add = (id, path, label, detail, locked = '', validate, restore = false) => {
    if (!controlled(root, path)) return
    const stat = info(path)
    if (!stat) {
      if (restore)
        entries.push({ id, label, detail: '已清理，可按需重新下载。', restore: true, bytes: 0 })
      return
    }
    if (!stat.isFile() && !stat.isDirectory()) return
    if (validate && !validate(path, stat)) locked = '包含未识别或自定义文件，已保护。'
    entries.push({
      id,
      label,
      detail,
      locked,
      path,
      stamp: [stat.dev, stat.ino, stat.mtimeMs].join('.'),
    })
  }
  add(
    'natural',
    natural,
    '自然语音 · Serena 与 Vivian',
    '两种音色共用模型与运行环境。重新选择音色时会下载。',
    selected !== 'melo' ? '正在使用。请先切换为 MeloTTS。' : '',
    (dir, stat) =>
      stat.isDirectory() &&
      ready(dir) &&
      readdirSync(dir).every((f) => ['python', 'model', '.ready', '.DS_Store'].includes(f)),
  )
  for (const spec of JSON.parse(readFileSync(join(payload, 'voice.json')))) {
    if (!['asr', 'tts'].includes(spec.id)) continue
    const tts = spec.id === 'tts'
    add(
      spec.id,
      join(voice, spec.id),
      tts ? '轻量播报 · MeloTTS' : '语音输入 · SenseVoice',
      tts ? '自然语音不可用时将只显示文字。' : '清理后暂停语音输入，仍可打字。可在此重新下载。',
      tts && (selected === 'melo' || !ready(natural))
        ? '正在使用或需要作为备用。请先启用自然音色。'
        : '',
      (dir, stat) => stat.isDirectory() && manifestOnly(dir, spec.files),
      omitted(root, spec.id),
    )
  }
  add(
    'speaker',
    join(voice, 'speaker.onnx'),
    '声纹识别模型',
    '再次登记声纹时下载。',
    existsSync(join(root, 'speakers.json')) ? '已有声纹档案，保留识别模型。' : '',
    (_, s) => s.isFile(),
  )
  let active
  try {
    active = JSON.parse(readFileSync(join(root, 'run/active-pet.json'), 'utf8')).name
  } catch {}
  const models = join(root, 'assets/live2d-models')
  const knownActive =
    ['mianyin', 'heibaiMaoMao', 'mao_pro', 'Mao', 'Haru'].includes(active) &&
    existsSync(join(models, active, active + '.model3.json'))
  for (const { name, files } of catalog(payload).models) {
    if (!['Mao', 'Haru'].includes(name)) continue
    add(
      name,
      join(models, name),
      '公共角色 · ' + name,
      '可从「角色资源」重新下载。',
      !knownActive || active === name
        ? '请先切换至其他角色。'
        : existsSync(join(models, name + '.previous'))
          ? '有待恢复的旧版本，已保护。'
          : '',
      (dir, stat) => stat.isDirectory() && manifestOnly(dir, files),
    )
  }
  if (controlled(root, prefs(root))) {
    for (const name of readdirSync(voice)) {
      if (
        !/^(?:(?:asr|tts)-(?:[a-f0-9]{64}|\d+)\.part|natural-[a-f0-9]{16}\.(?:cache|install))$/.test(
          name,
        )
      )
        continue
      add(
        'partial-' + name,
        join(voice, name),
        '未完成的下载 · ' + name.split('-')[0],
        '将失去这份断点进度，不影响已安装的版本。',
      )
    }
  }
  return entries
}
export async function inventory(root, payload) {
  return Promise.all(
    candidates(root, payload).map(async ({ path, stamp, ...item }) => {
      if (!path) return item
      const { stdout } = await sizeOf('/usr/bin/du', ['-sk', path], { timeout: 15000 })
      const bytes = Number.parseInt(stdout, 10) * 1024
      if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error('暂时无法统计空间')
      return { ...item, bytes, stamp }
    }),
  )
}
export async function moveResources(root, payload, selection, inventoryRows, trash) {
  if (
    !Array.isArray(selection) ||
    !selection.length ||
    new Set(selection).size !== selection.length
  )
    throw Error('请重新选择资源')
  function verify(id) {
    const current = candidates(root, payload).find((r) => r.id === id)
    const original = inventoryRows.find((r) => r.id === id)
    if (
      !current?.path ||
      current.locked ||
      !original ||
      original.locked ||
      original.stamp !== current.stamp
    )
      throw Error('资源或使用状态已变化，请刷新后重试')
    return current.path
  }
  selection.forEach(verify)
  const moved = []
  for (const id of selection) {
    const path = verify(id)
    const tracked = ['asr', 'tts'].includes(id)
    const before = omitted(root, id)
    if (tracked) setOmitted(root, id, true)
    let entry
    try {
      const original = inventoryRows.find((r) => r.id === id)
      entry = await record(root, {
        kind: 'resource',
        label: original?.label || id,
        path,
        meta: { id },
      })
      await trash(path)
      moved.push(id)
    } catch {
      if (entry) await forget(root, entry.id).catch(() => {})
      if (tracked) setOmitted(root, id, before)
      throw Error('已移入废纸篓 ' + moved.length + ' 项，其余资源未移动。')
    }
  }
  return moved
}
