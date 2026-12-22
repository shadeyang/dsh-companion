import test from 'node:test'
import assert from 'node:assert/strict'
import { join, dirname, basename } from 'node:path'
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  existsSync,
  mkdirSync,
  renameSync,
  symlinkSync,
  readFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { inventory, moveResources, omitted, setOmitted } from '../portable/storage.mjs'
import { naturalPath, saveVoice } from '../plugin/natural-settings.mjs'
import { syncResources } from '../portable/resources.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'storage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const put = (file, data = 'data') => {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
  const payload = join(root, 'payload')
  put('payload/characters.json', readFileSync('portable/characters.json'))
  put('payload/natural.json', '{}')
  put(
    'payload/voice.json',
    JSON.stringify([
      {
        id: 'asr',
        name: 'sample',
        label: 'ASR',
        size: 10,
        updated: '2026-01-01',
        files: { 'model.int8.onnx': 'test' },
      },
    ]),
  )
  put('voice/asr/.verified.json', '{}')
  put('voice/asr/model.int8.onnx')
  put('voice/speaker.onnx')
  put('speakers.json')
  put('run/nuannuan/seed.json')
  put('backups/archive')
  put('voice/' + basename(naturalPath(root, payload)) + '/.ready')
  put('assets/live2d-models/mianyin/private')
  saveVoice(root, 'melo')
  return { root, payload, put }
}
test('selected removal persists across startup and can be restored without altering profiles', async (t) => {
  const { root, payload } = fixture(t)
  const rows = await inventory(root, payload)
  assert(rows.find((r) => r.id === 'asr').bytes > 0)
  assert(rows.find((r) => r.id === 'speaker').locked)
  assert(!rows.some((r) => r.path || r.id === 'mianyin' || r.id === 'backups'))
  const trash = async (path) => renameSync(path, join(root, 'bin'))
  for (const ids of [['asr', '../backups'], ['speaker'], ['asr', 'asr'], ['asr', 'speaker']])
    await assert.rejects(moveResources(root, payload, ids, rows, trash))
  assert(!existsSync(join(root, 'bin')))
  await moveResources(root, payload, ['asr'], rows, trash)
  assert(omitted(root, 'asr'))
  assert((await inventory(root, payload)).some((r) => r.id === 'asr' && r.restore))
  let attempted = 0
  const check = async (s) => {
    attempted++
    return s
  }
  await syncResources({ root, payload, check, manual: true })
  assert.equal(attempted, 0)
  setOmitted(root, 'asr', false)
  await syncResources({
    root,
    payload,
    check,
    manual: true,
    fetchArchive: async () => {
      throw Error('offline')
    },
  })
  assert.equal(attempted, 1)
  for (const file of [
    'speakers.json',
    'run/nuannuan/seed.json',
    'backups/archive',
    'assets/live2d-models/mianyin/private',
  ])
    assert(existsSync(join(root, file)))
})
test('changed or linked resources, the active character, private files and failed moves remain protected', async (t) => {
  const { root, payload, put } = fixture(t)
  const go = async (ids) =>
    moveResources(root, payload, ids, rows, () => {
      throw Error('unavailable')
    })
  const rows = await inventory(root, payload)
  await assert.rejects(go(['asr']), /废纸篓/)
  assert(!omitted(root, 'asr'))
  put('voice/asr/private.txt')
  await assert.rejects(go(['asr']), /变化/)
  put('run/active-pet.json', JSON.stringify({ name: 'Mao' }))
  put('assets/live2d-models/Mao/Mao.model3.json')
  put('assets/live2d-models/Mao/.verified.json')
  assert((await inventory(root, payload)).find((r) => r.id === 'Mao').locked)
  renameSync(join(root, 'voice'), join(root, 'private'))
  symlinkSync(join(root, 'private'), join(root, 'voice'))
  const blocked = await inventory(root, payload)
  assert(!blocked.some((r) => r.id === 'asr' || r.id === 'natural'))
  await assert.rejects(go(['asr']), /变化/)
})
