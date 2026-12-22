// Permissions are selected by a local preference and the authenticated session mapping.
// Neither model text nor a WebSocket message can supply a DSH permission string.
import { join } from 'node:path'
import { OWNER, UNKNOWN, sessionSpeaker } from './speakers.mjs'
import { workspace } from './workspace.mjs'
import { readPreference, writePreference } from './approval-mode.mjs'

export const presets = ['read-only', 'workspace-write', 'danger-full-access']
export const roles = ['owner', 'member', 'visitor']
const defaults = { owner: 'workspace-write', member: 'workspace-write', visitor: 'read-only' }
const path = (root) => join(root, 'run', 'access.json')

export function preferences(root) {
  const raw = readPreference(path(root))
  const settings = { ...defaults, shared: false }
  if (raw?.version === 1) {
    for (const role of roles) if (presets.includes(raw[role])) settings[role] = raw[role]
    settings.shared = raw.shared === true
  }
  return settings
}
export function choose(root, key, value) {
  if (
    key === 'shared' ? typeof value !== 'boolean' : !roles.includes(key) || !presets.includes(value)
  )
    throw Error('BAD_PREFERENCE')
  writePreference(path(root), { version: 1, ...preferences(root), [key]: value })
  if (preferences(root)[key] !== value) throw Error('PREFERENCE_NOT_SAVED')
}
export function speakerRole(root, id) {
  const person = sessionSpeaker(root, id)
  return person.id === OWNER ? 'owner' : person.id === UNKNOWN ? 'visitor' : 'member'
}
export function accessStatus(ctx, root, id, agent) {
  const service = ctx.get('permissionPresets')
  const available = presets.filter((name) => service?.names?.includes(name))
  const role = id ? speakerRole(root, id) : 'owner'
  const live =
    agent &&
    agent.session.id === id &&
    agent.session.header.cwd === workspace(join(root, 'run')) &&
    agent.session.header.origin !== 'subagent'
  return {
    id,
    role,
    available,
    current: live && service ? service.current(agent.session) : null,
    busy: !!live && agent.status !== 'idle',
  }
}
export function applyAccess(ctx, root, agent) {
  const { session } = agent
  if (agent.status !== 'idle') throw Error('SESSION_BUSY')
  if (
    !session.id ||
    session.header.origin === 'subagent' ||
    session.header.cwd !== workspace(join(root, 'run'))
  )
    throw Error('WRONG_WORKSPACE')
  const before = accessStatus(ctx, root, session.id, agent)
  const wanted = preferences(root)[before.role]
  if (!before.available.includes(wanted)) throw Error('ACCESS_UNAVAILABLE')
  if (before.current !== wanted) ctx.get('permissionPresets').set(session, wanted)
  const after = accessStatus(ctx, root, session.id, agent)
  if (after.role !== before.role || after.current !== wanted) throw Error('ACCESS_UNAVAILABLE')
  return after
}

// A remembered preference alone is insufficient. Recheck DSH and the role
// at dispatch, including for visitors explicitly configured for Full Access.
export function fullAccess(ctx, root, session) {
  if (!session?.id || !session.header?.cwd || session.header.origin === 'subagent') return false
  try {
    return (
      session.header.cwd === workspace(join(root, 'run')) &&
      preferences(root)[speakerRole(root, session.id)] === 'danger-full-access' &&
      ctx?.get?.('permissionPresets')?.current(session) === 'danger-full-access'
    )
  } catch {
    return false
  }
}

// The live DSH preset takes priority. Never infer a more permissive preset from text.
export function readOnly(ctx, root, session) {
  if (
    !session?.id ||
    session.header?.origin === 'subagent' ||
    session.header?.cwd !== workspace(join(root, 'run'))
  )
    return false
  try {
    const active = ctx?.get?.('permissionPresets')?.current(session)
    return (active ?? preferences(root)[speakerRole(root, session.id)]) === 'read-only'
  } catch {
    return true
  }
}
