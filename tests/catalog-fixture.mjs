import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { catalog } from '../portable/characters.mjs'
import { after } from 'node:test'
export const fixture = mkdtempSync(join(tmpdir(), 'companion-layout-'))
after(() => rmSync(fixture, { recursive: true, force: true }))
const models = catalog('portable').models
for (const dir of ['run', 'backgrounds', 'avatars']) mkdirSync(join(fixture, dir))
const data = JSON.stringify(models.map((e) => e.model))
for (const file of ['run/model_dict.json', 'model_dict.json'])
  writeFileSync(join(fixture, file), data)
writeFileSync(join(fixture, 'backgrounds/sample.png'), 'test')
for (const { name, model, files } of models) {
  mkdirSync(join(fixture, 'live2d-models', name), { recursive: true })
  writeFileSync(
    join(fixture, model.url),
    JSON.stringify({
      FileReferences: {
        Moc: Object.keys(files).find((f) => f.endsWith('.moc3')),
        Expressions: Object.keys(files)
          .filter((f) => f.endsWith('.exp3.json'))
          .map((File) => ({ File })),
      },
    }),
  )
}
