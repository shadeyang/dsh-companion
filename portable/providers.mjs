// Only feed model definitions to the DSH base adapter. Do not run the desktop
// patch (which contains UI plugins) or copy credentials, headers and expressions.
import { load, JSON_SCHEMA } from 'js-yaml'
import { readFileSync } from 'node:fs'

const record = (x) => x && typeof x === 'object' && !Array.isArray(x)
const valid = (x) =>
  typeof x === 'string' && x.trim() && x.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(x)
const reserved = new Set(['__proto__', 'constructor', 'prototype', 'deepseek-account'])
const fields = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => Object.hasOwn(obj, k)).map((k) => [k, obj[k]]))

export function modelProfiles(source) {
  const rows = load(source, { schema: JSON_SCHEMA, maxAliases: 0 })
  if (!Array.isArray(rows)) return {}
  const row = rows.findLast((x) => x?.id === 'llm-pi-ai')
  const routes = row?.config?.providers
  if (!row || row.disabled || !record(routes)) return {}
  const profiles = Object.create(null)
  for (const [id, route] of Object.entries(routes)) {
    if (
      !valid(id) ||
      reserved.has(id) ||
      !record(route) ||
      route.disabled ||
      route.headers ||
      route.apiKey
    )
      continue
    if (route.apiKeyEnv !== undefined && !/^[A-Za-z_][A-Za-z_0-9]{0,180}$/.test(route.apiKeyEnv))
      continue
    if (route.baseURL !== undefined) {
      if (!valid(route.baseURL) || !URL.canParse(route.baseURL)) continue
      const u = new URL(route.baseURL)
      if (
        !['http:', 'https:'].includes(u.protocol) ||
        u.username ||
        u.password ||
        u.search ||
        u.hash
      )
        continue
    }
    const selected = fields(route, [
      'apiKeyEnv',
      'api',
      'baseURL',
      'displayName',
      'defaultContextWindow',
      'defaultMaxTokens',
      'defaultInput',
      'compat',
      'modelOverrides',
      'reasoning',
      'thinkingBudgets',
      'cacheRetention',
      'transport',
      'timeoutMs',
      'streamIdleTimeoutMs',
    ])
    if (route.models !== undefined) {
      if (
        !Array.isArray(route.models) ||
        !route.models.every((m) => record(m) && valid(m.id) && !m.headers && !m.baseURL)
      )
        continue
      selected.models = route.models.map((m) =>
        fields(m, [
          'id',
          'name',
          'contextWindow',
          'maxTokens',
          'input',
          'reasoning',
          'cost',
          'compat',
          'api',
        ]),
      )
    }
    // Nested overrides may also contain custom headers. Never substitute a
    // different endpoint or authentication setup for a route we can't mirror.
    if (
      /"(?:headers|apiKey|token|password|authorization|__proto__|constructor|prototype)"\s*:/i.test(
        JSON.stringify(selected),
      )
    )
      continue
    profiles[id] = selected
  }
  return profiles
}

export function standaloneProfile(template, file) {
  let routes = {}
  try {
    routes = modelProfiles(readFileSync(file, 'utf8'))
  } catch {
    // A missing, invalid or executable desktop patch must not prevent startup.
  }
  return template.replace('    providers: {}', () => '    providers: ' + JSON.stringify(routes))
}
