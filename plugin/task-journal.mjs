import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { guestSession } from './speakers.mjs'

const active = new Set()
const session = (uid) => /^session-[a-f0-9-]{36}$/.test(uid) && !guestSession(uid)
const id = (value) => typeof value === 'string' && /^[\w.:-]{1,128}$/.test(value)
const states = new Set(['accepted', 'completed', 'tool-error', 'failed', 'unknown', 'interrupted', 'disconnected'])

// All peers share one plugin event loop. Keep each bounded read/modify/rename synchronous.
// A failed write must never cause a submitted turn to be retried.
function edit(dir, change) {
  const file = join(dir, '.tasks-v1')
  try {
    const data = existsSync(file) ? JSON.parse(readFileSync(file)) : []
    const rows = []
    for (const { requestId, streamId, started, ended, uid, inputId, outcome, seen, saved } of data.slice(0, 8)) {
      if (!id(requestId) || !id(streamId) || !Number.isFinite(started) || !states.has(outcome)) continue
      if (uid && !session(uid)) continue
      rows.push({ requestId, streamId, started, ended: Number.isFinite(ended) ? ended : undefined,
        uid: uid || undefined, inputId: id(inputId) ? inputId : undefined, outcome, seen: seen === true, saved: saved === true })
    }
    const before = JSON.stringify(rows)
    change(rows)
    const next = JSON.stringify(rows.slice(0, 8))
    if (before !== next) {
      writeFileSync(file + '.part', next, { mode: 0o600 })
      renameSync(file + '.part', file)
    }
    return rows
  } catch {
    return []
  }
}

export function admitTask(dir, requestId, streamId, started) {
  if (!id(requestId)) return
  active.add(streamId)
  edit(dir, (rows) => {
    rows.unshift({ requestId, streamId, started, outcome: 'accepted' })
  })
  function update(change) {
    edit(dir, (rows) => {
      const row = rows.find((r) => r.streamId === streamId)
      if (row) change(row)
    })
  }
  return {
    attach(uid) {
      if (session(uid)) update((row) => {
        row.uid = uid
        row.saved = existsSync(join(dir, uid + '.json'))
      })
    },
    finish(outcome, inputId) {
      active.delete(streamId)
      update((row) => {
        row.ended = Date.now()
        row.outcome = outcome
        if (row.uid && id(inputId)) {
          row.inputId = inputId
          row.saved = true
        }
      })
    },
  }
}

export function forgetTasks(dir, uid) {
  edit(dir, (rows) => {
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].uid === uid) rows.splice(i, 1)
  })
}

export function recentTasks(dir, reviewed) {
  const messages = new Map()
  return edit(dir, (rows) => {
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]
      const file = row.uid && join(dir, row.uid + '.json')
      if (file && !existsSync(file) && (row.saved || existsSync(file + '.archived'))) {
        rows.splice(i, 1)
        continue
      }
      if (row.outcome === 'accepted' && !active.has(row.streamId)) row.outcome = 'unknown'
      if (row.inputId && file) {
        if (!messages.has(file)) {
          let inputs = []
          try {
            const data = JSON.parse(readFileSync(file))
            if (data.uid === row.uid) inputs = data.messages.filter((m) => m.role === 'human')
          } catch { /* No verifiable link. */ }
          messages.set(file, inputs)
        }
        if (messages.get(file).filter((m) => m.id === row.inputId).length !== 1) {
          delete row.inputId
          row.outcome = 'unknown'
          row.seen = false
        }
      }
      if (row.outcome !== 'accepted' && reviewed?.some((r) =>
        r?.streamId === row.streamId && r.outcome === row.outcome)) row.seen = true
    }
  })
}
