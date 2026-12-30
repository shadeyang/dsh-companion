import { trackPetTurn } from './computer-consent.mjs'
import { turnCharacters } from './expressions.mjs'
import { randomUUID } from 'node:crypto'
export const messageText = (content) =>
  content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
// Metadata crossing the desktop bridge is deliberately closed vocabulary.
export function progressTracker(callback) {
  let count = 0,
    pending = 0,
    errors = 0,
    category = 'other'
  const approvals = new Set()
  const names = new Map([
    ['companion_system_status', 'system'],
    ['read', 'read'],
    ['write', 'write'],
    ['edit', 'write'],
    ['bash', 'command'],
    ['cua_run_code', 'computer'],
    ['cua', 'computer'],
  ])
  return (type, data = {}) => {
    if (type === 'tool/call') {
      pending++
      count++
      category = names.get(data.name) || 'other'
    } else if (type === 'tool/result') {
      pending = Math.max(0, pending - 1)
      if (data.message?.isError === true) errors++
    } else if (type === 'tool/ptc-dispatch' && data.isError === true) errors++
    if (type === 'approval/asked' && data.id) approvals.add(data.id)
    if (type === 'approval/decided') approvals.delete(data.id)
    const stage =
      type === 'approval/asked' || approvals.size
        ? 'approval'
        : pending || type.startsWith('tool/ptc-')
          ? 'tool'
          : 'model'
    callback(stage, { category, count, pending, errors })
  }
}
// Commit visible output once. Only visible text deltas go to the optional speech stream. Reasoning and service events stay in DSH.
export async function ask(ctx, agent, text, signal, onText, character, options = {}) {
  await agent.whenIdle()
  signal.throwIfAborted()
  let answer = '',
    forwarded = '',
    live = true,
    reason,
    failure
  const messageId = randomUUID()
  options.onInput?.(messageId)
  const pet = options.fromPet === true ? trackPetTurn(agent, messageId, signal, options.run) : null
  const start = agent.session.seq
  let lastChunk = 0
  const report = progressTracker((stage, info) => {
    if (!signal.aborted) options.onProgress?.(stage, info)
  })
  const unwatch = agent.ctx.on('session/event', (session, event) => {
    if (session !== agent.session || event.seq < start) return
    pet?.observe(event)
    if (
      [
        'tool/call',
        'tool/ptc-dispatch-start',
        'tool/ptc-dispatch',
        'approval/decided',
        'approval/asked',
        'step/start',
        'assistant/message',
        'tool/result',
        'turn/start',
      ].includes(event.type)
    )
      report(event.type, event.data)
    if (event.type === 'assistant/message') {
      answer += messageText(event.data.message.content)
      // A provider may omit deltas for a tool step or stop streaming after
      // a retry. Deliver the committed suffix now, before the next tool runs.
      // A conflicting prefix still goes through VoiceStream's reset path.
      if (onText && !signal.aborted && answer.startsWith(forwarded)) {
        const missing = answer.slice(forwarded.length)
        if (missing) onText(missing)
        forwarded = answer
        live = true
      }
    }
    if (event.type === 'turn/end') reason = event.data.reason
  })
  const stopStream =
    (onText || options.onProgress) &&
    agent.ctx.on('agent/assistant-stream', ({ agent: owner, frame }) => {
      if (owner !== agent || signal.aborted) return
      if (frame.type === 'chunk' && Date.now() - lastChunk > 4000) {
        report('model')
        lastChunk = Date.now()
      }
      if (!live || !onText) return
      if (frame.type === 'chunk' && frame.chunk.type === 'text-delta') {
        forwarded += frame.chunk.text
        onText(frame.chunk.text)
      }
      if (frame.type === 'end' && frame.outcome?.eventType !== 'assistant/message') live = false
    })
  const errors = ctx.on('agent/error', (event) => {
    if (event.agent === agent) failure = event.error?.code
  })
  const cancel = () => agent.cancel({ kind: 'user' })
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (character) turnCharacters.set(agent.session, character)
    agent.followup({
      id: messageId,
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text }],
    })
    await agent.whenIdle()
    await ctx.sessions.flush(agent.session)
    signal.throwIfAborted()
    if (reason?.kind === 'aborted') throw new Error('TURN_ABORTED')
    if (reason?.kind !== 'completed' || !answer.trim())
      throw new Error(reason?.error?.code || failure || (reason?.kind === 'error' ? 'TURN_FAILED' : 'EMPTY_ANSWER'))
    return answer
  } finally {
    pet?.stop()
    if (pet) options.onConsent?.(pet.counts)
    turnCharacters.delete(agent.session)
    signal.removeEventListener('abort', cancel)
    stopStream?.()
    unwatch()
    errors()
  }
}
