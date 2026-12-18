// DSH owns the model catalog. Persist only the exact provider/model pair, never provider settings.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const valid = (value) =>
  typeof value === 'string' && !!value.trim() && value.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(value)

export const sameModel = (a, b) => !!a && !!b && a.provider === b.provider && a.model === b.model

export function route(value) {
  if (!valid(value?.provider) || !valid(value?.model)) throw Error('MODEL_UNAVAILABLE')
  return { provider: value.provider, model: value.model }
}

export function publicCatalog({ groups, failures = [] }) {
  const models = []
  for (const group of groups) {
    if (!valid(group?.id)) continue
    for (const item of group.models) {
      if (!valid(item?.id) || (item.inputModalities && !item.inputModalities.includes('text'))) continue
      const model = {
        provider: group.id,
        providerName: valid(group.name) ? group.name : group.id,
        model: item.id,
        name: valid(item.name) ? item.name : item.id,
      }
      if (!models.some((x) => sameModel(x, model))) models.push(model)
    }
  }
  return { models, partial: failures.length > 0 }
}

export async function standaloneCatalog(llm) {
  const groups = []
  const results = await Promise.allSettled(
    llm.listProviders().map(async ({ id, name }) => ({ id, name, models: await llm.listModels(id) })),
  )
  for (const result of results) if (result.status === 'fulfilled') groups.push(result.value)
  return publicCatalog({ groups, failures: results.filter((r) => r.status === 'rejected') })
}

// A stale saved choice or a disconnected provider must never send context to another model.
export async function requireModel(llm, selected) {
  const value = route(selected)
  if (!(await llm.isModelInCatalog(value.provider, value.model))) throw Error('MODEL_UNAVAILABLE')
  return value
}

export function selectForTurn(agent, value) {
  if (agent.status !== 'idle') throw Error('SESSION_BUSY')
  if (!sameModel(agent.model.current(), value)) agent.model.select(route(value))
  if (!sameModel(agent.model.current(), value)) throw Error('MODEL_UNAVAILABLE')
}

export class Choice {
  constructor(run, initial) {
    this.path = join(run, 'chat-model.json')
    try {
      this.selected = route(JSON.parse(readFileSync(this.path, 'utf8')))
    } catch (error) {
      this.selected = error.code === 'ENOENT' ? route(initial) : null
    }
  }
  save(value, catalog) {
    if (!catalog.models.some((x) => sameModel(x, value))) throw Error('MODEL_UNAVAILABLE')
    const selected = route(value)
    writeFileSync(this.path + '.tmp', JSON.stringify(selected), { mode: 0o600 })
    renameSync(this.path + '.tmp', this.path)
    this.selected = selected
  }
}
