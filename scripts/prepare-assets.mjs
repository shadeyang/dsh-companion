import { join, resolve } from 'node:path'
import { mkdir, cp } from 'node:fs/promises'
import { catalog, installCharacter, ensureBackground } from '../portable/characters.mjs'
import { saveSettings } from '../portable/channel.mjs'
const root = resolve('run/asset-cache')
await mkdir(root, { recursive: true })
saveSettings(root, { repository: '', mirror: process.env.COMPANION_MIRROR || '' })
const options = {
  root,
  payload: resolve('portable'),
  progress: ({ label, detail }) => console.log(label, detail),
}
const target = resolve('release/DSH-Assets')
await mkdir(target, { recursive: true })
const manifest = catalog(options.payload)
for (const { name, files } of manifest.models) {
  await installCharacter(options, name)
  for (const file of Object.keys(files)) {
    await cp(join(root, 'assets/live2d-models', name, file), join(target, name, file))
  }
}
await ensureBackground(options)
for (const file of Object.keys(manifest.background)) {
  await cp(join(root, 'assets/backgrounds', file), join(target, file))
}
console.log('Verified DSH-Assets for local offline use')
