import test from 'node:test'
import assert from 'node:assert/strict'
import { modelProfiles, standaloneProfile } from '../portable/providers.mjs'
import { readFileSync } from 'node:fs'
const fixture = `- id: agent-default-model
  config: {provider: different, model: different}
- id: llm-pi-ai
  config:
    providers:
      minimax-cn:
        apiKeyEnv: MINIMAX_CN_API_KEY
        models: [{id: MiniMax-M3.1-Flash, input: [text]}]
      private:
        apiKey: never-copy
      special:
        headers: { Authorization: never-copy }
      hidden:
        disabled: true
      gateway:
        baseURL: https://example.org/v1?token=never-copy
      deepseek-account:
        baseURL: https://example.org/
`
test('independent catalog keeps configured provider model definitions and credential references only', () => {
  const providers = modelProfiles(fixture)
  assert.deepEqual(Object.keys(providers), ['minimax-cn'])
  assert.deepEqual(providers['minimax-cn'], {
    apiKeyEnv: 'MINIMAX_CN_API_KEY',
    models: [{ id: 'MiniMax-M3.1-Flash', input: ['text'] }],
  })
  assert.deepEqual(
    Object.keys(modelProfiles(fixture.replace('id: llm-pi-ai', 'id: llm-pi-ai\n  disabled: true'))),
    [],
  )
  assert.deepEqual(Object.keys(modelProfiles('[]')), [])
})
test('no desktop catalog preserves the default profile and does not evaluate executable desktop tags', () => {
  const template = readFileSync('profile/cordis.patch.yml', 'utf8')
  assert.match(template, /id: llm-pi-ai\n  config:\n    providers: \{\}/)
  assert.equal(standaloneProfile(template, 'missing-file-xyz'), template)
  assert.throws(() => modelProfiles(fixture + '- id: !!js process.exit(10)\n'))
})
