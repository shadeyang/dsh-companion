import { cachedDisplayValue } from './display-cache.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { release } from 'node:os'
export const available =
  process.platform === 'darwin' && process.arch === 'arm64' && parseInt(release()) >= 24
export const voices = ['serena', 'vivian', 'melo']
const config = (root) => join(root, 'voice', 'output.json')
const readVoice = cachedDisplayValue((path) => JSON.parse(readFileSync(path, 'utf8')).voice)
export function selectedVoice(root) {
  if (!available) return 'melo'
  try {
    const voice = readVoice(config(root))
    if (voices.includes(voice)) return voice
  } catch {}
  return 'serena'
}
export function saveVoice(root, voice) {
  if (!voices.includes(voice)) throw Error('VOICE_SELECTION')
  const file = config(root),
    tmp = file + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify({ voice }), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, file)
}
export function naturalPath(root, payload) {
  const hash = createHash('sha256')
    .update(readFileSync(join(payload, 'natural.json')))
    .digest('hex')
  return join(root, 'voice', 'natural-' + hash.slice(0, 16))
}
export function ready(dir) {
  return [
    '.ready',
    'python/bin/python3',
    'model/model.safetensors',
    'model/speech_tokenizer/model.safetensors',
  ].every((p) => existsSync(join(dir, p)))
}
export const offlineEnv = () => ({
  HOME: process.env.HOME,
  PATH: '/usr/bin:/bin',
  LANG: 'en_US.UTF-8',
  HF_HUB_OFFLINE: '1',
  TRANSFORMERS_OFFLINE: '1',
  HF_HUB_DISABLE_TELEMETRY: '1',
  TOKENIZERS_PARALLELISM: 'false',
})
