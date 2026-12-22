import { readOnly } from './access.mjs'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { dirname, join } from 'node:path'
import { workspace } from './workspace.mjs'
import { sessionSpeaker, OWNER, UNKNOWN } from './speakers.mjs'

export async function requestDecision(run, operation, signal, native = false) {
  const key = readFileSync(join(run, 'approval.key'), 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(key)) return false
  const nonce = randomUUID()
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath: join(run, 'approval.sock'),
        path: native ? '/dsh' : '/once',
        method: 'POST',
        agent: false,
        signal: AbortSignal.any([signal, AbortSignal.timeout(native ? 305000 : 65000)]),
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      },
      async (res) => {
        try {
          let raw = ''
          for await (const chunk of res.setEncoding('utf8')) {
            raw += chunk
            if (raw.length > 512) throw Error('Invalid approval response')
          }
          const result = JSON.parse(raw)
          if (res.statusCode !== 200 || result.nonce !== nonce) return resolve(false)
          resolve(native ? result.decision : result.once === true)
        } catch (e) {
          reject(e)
        }
      },
    )
    req.once('error', reject)
    req.end(JSON.stringify({ ...operation, nonce }))
  })
}

// Only the live host and the private speaker mapping can establish a grant scope.
export function approvalContext(agent, run) {
  const preset = agent.ctx?.get?.('permissionPresets')?.current(agent.session)
  const speakerId = sessionSpeaker(dirname(run), agent.session.id).id
  const speakerScope =
    speakerId === OWNER ? 'owner' : speakerId === UNKNOWN ? 'guest' : 'registered'
  return { preset, speakerId, speakerScope }
}

export async function clearApprovals(run, session) {
  if (!session) return
  await requestDecision(run, { phase: 'clear', session }, AbortSignal.timeout(750), true).catch(
    () => {},
  )
}

// One bridge per admitted Companion turn. Only host events provide the command,
// scope, and correlation identifiers. No approval data travels through chat.
const forwarded = new WeakSet()
export function approvalBridge(agent, run, signal, active, review = requestDecision) {
  const ctx = agent.ctx
  const cwd = workspace(run)
  if (
    !ctx?.waterfall ||
    agent.session.header?.cwd !== cwd ||
    agent.session.header.origin === 'subagent'
  )
    return
  const lifetime = new AbortController()
  const selected = new Set()
  const calls = new Map(),
    asks = new Map()
  const valid = () => active() && !signal.aborted && !lifetime.signal.aborted
  // Cordis next() cannot replace a request's signal. Re-dispatch once on the
  // same scope with a cancellable copy, so a pet decision withdraws the native
  // card without cancelling the actual tool, turn or approval audit record.
  async function mirror(scope, event, req, packet, encode, extra) {
    const close = new AbortController()
    const combined = AbortSignal.any(
      [signal, lifetime.signal, req.signal, extra, close.signal].filter(Boolean),
    )
    const copy = { ...req, signal: combined }
    forwarded.add(copy)
    const unavailable = event === 'approval/request' ? 'unavailable' : undefined
    try {
      const operation = {
        cwd,
        session: agent.session.id,
        ...approvalContext(agent, run),
        ...packet,
      }
      const tool = event === 'approval/request'
      // A previously approved request needs no desktop window. A missing
      // companion or an unknown scope always falls back to normal review.
      if (tool && operation.preset) {
        const probe = AbortSignal.any([combined, AbortSignal.timeout(750)])
        const cached = await Promise.resolve()
          .then(() => review(run, { ...operation, phase: 'check' }, probe, true))
          .catch(() => null)
        if (!valid() || combined.aborted) return 'cancelled'
        if (!probe.aborted && cached === 'allowed-once') return 'allowed-once'
      }
      const remember = Symbol()
      // A standalone host can have no DSH window listening. Only the end of
      // the listener chain may wait solely for the pet. Keep explicit outcomes.
      const noListener = Symbol()
      const native = Promise.resolve(ctx.waterfall(scope, event, copy, async () => noListener))
      const card = Promise.resolve()
        .then(() => review(run, operation, combined, true))
        .catch(() => null)
        .then((answer) => {
          if (tool && operation.preset && answer === 'session') return remember
          if (!valid() || combined.aborted || !['allowed-once', 'rejected'].includes(answer))
            return native.then((result) => (result === noListener ? unavailable : result))
          return encode(answer)
        })
      const stopped = new Promise((resolve) => {
        if (combined.aborted) resolve(unavailable)
        else combined.addEventListener('abort', () => resolve(unavailable), { once: true })
      })
      const primary = native.then((result) => (result === noListener ? card : result))
      const answer = await Promise.race([primary, card, stopped])
      if (!valid() || combined.aborted)
        return event === 'approval/request' ? 'cancelled' : undefined
      if (answer === remember) {
        selected.add(packet.approval)
        return 'allowed-once'
      }
      return answer
    } finally {
      close.abort()
    }
  }
  const off = ctx.on(
    'approval/request',
    function (req, next) {
      if (forwarded.has(req) || !valid() || req.agent !== agent || !this || req.signal?.aborted)
        return next()
      if (readOnly(ctx, dirname(run), agent.session)) return 'rejected'
      const ask = asks.get(req.callId)
      const call = calls.get(req.callId)
      if (
        !ask ||
        !call ||
        ask.toolName !== req.toolName ||
        call.name !== req.toolName ||
        ask.reason !== req.reason
      )
        return next()
      asks.delete(req.callId)
      return mirror(
        this,
        'approval/request',
        req,
        {
          tool: req.toolName,
          args: call.args,
          reason: req.reason || '',
          approval: ask.id,
        },
        (x) => x,
      )
    },
    { prepend: true },
  )
  return {
    observe({ type, data }) {
      if (!valid() || !data) return
      if (type === 'tool/call' && data.callId) {
        let args
        try {
          args = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : data.arguments
        } catch {
          return
        }
        calls.set(data.callId, { name: data.name, args })
      } else if (type === 'approval/asked' && data.callId) asks.set(data.callId, data)
      else if (type === 'approval/decided' && selected.delete(data.id)) {
        // A late click or a native rejection cannot create a reusable grant.
        const ack = {
          phase: 'settle',
          session: agent.session.id,
          approval: data.id,
          outcome: data.outcome,
        }
        void Promise.resolve()
          .then(() => review(run, ack, AbortSignal.timeout(1500), true))
          .catch(() => {})
      } else if (type === 'tool/result') {
        calls.delete(data.callId)
        asks.delete(data.callId)
      }
    },
    forwarding: (req) => forwarded.has(req),
    computer(scope, req, execSignal, q, next) {
      if (!scope || !valid() || req.agent !== agent || forwarded.has(req)) return next()
      return mirror(
        scope,
        'user-questions/request',
        req,
        {
          tool: q.id,
          reason: q.question,
          args: q.intent.subject || {},
          approval: randomUUID(),
        },
        (decision) => ({
          answers: [
            {
              id: q.id,
              selected: [decision === 'allowed-once' ? q.intent.approve : q.intent.reject],
            },
          ],
        }),
        execSignal,
      )
    },
    stop() {
      lifetime.abort()
      off()
      selected.clear()
      calls.clear()
      asks.clear()
    },
  }
}
