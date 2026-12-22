import { fullAccess, readOnly } from './access.mjs'
// The model cannot mark a turn. The authenticated pet request and the admitted
// DSH user message must both refer to the same submission.
import { approvalBridge } from './approval-bridge.mjs'
import { readToolMode } from './approval-mode.mjs'
import { guestSession } from './speakers.mjs'
const active = new WeakMap()
export const reviewingPetTurn = (agent) => {
  const turn = active.get(agent)
  return !!turn?.bridge && !turn.signal.aborted
}

// Only a direct request for separate processes changes the normal reuse rule.
// A new document or a new window in the same app does not require app.launch().
function requestsExtraInstance(text) {
  return text
    .split(/[，。！？；,!?;\n]/)
    .some(
      (clause) =>
        !/不要|别再|禁止|不用|不需要|无需|避免|只(?:需|要|开)|\b(?:no|avoid|never|not|don't)\b/i.test(
          clause,
        ) &&
        /(?:再开|再启动|再打开|另开|新开|启动|打开|创建|同时运行).{0,24}(?:(?:新|另一个|独立|第二个|两个|多个)(?:实例|进程))|(?:双开|多开)(?!.*窗口)|\b(?:new|another|second|separate|two|multiple) (?:app )?instances?\b/i.test(
          clause,
        ),
    )
}

export function trackPetTurn(agent, id, signal, run) {
  const turn = { signal, approved: { application: 0, input: 0 }, running: new Set() }
  return {
    observe(event) {
      if (event.type === 'user/message' && event.data.source?.kind === 'user') {
        if (event.data.id === id && !signal.aborted) {
          const text =
            event.data.content
              ?.filter?.((c) => c.type === 'text')
              .map((c) => c.text)
              .join('') || ''
          turn.extraInstance = requestsExtraInstance(text)
          active.set(agent, turn)
          if (run && !turn.bridge)
            turn.bridge = approvalBridge(agent, run, signal, () => active.get(agent) === turn)
        } else this.stop()
      } else if (event.type === 'turn/end') this.stop()
      else turn.bridge?.observe(event)
    },
    stop() {
      turn.bridge?.stop()
      turn.bridge = undefined
      if (active.get(agent) === turn) active.delete(agent)
    },
    counts: turn.approved,
  }
}

// DSH getApp may itself launch a stopped application. launchApp requests
// another process. Only suppress that second action for a confirmed handle
// in this exact pet turn, leaving activation, window creation and consent alone.
export async function dispatchPetApp(exec, next) {
  const turn = active.get(exec.agent)
  if (!turn || turn.signal.aborted || exec.signal.aborted || turn.extraInstance) return next()
  const { method, params } = exec.arguments || {}
  if (method === 'launchApp' && turn.running.has(params?.appHandle)) {
    return { isError: false, value: { dispatched: false, alreadyRunning: true } }
  }
  const result = await next()
  if (method === 'getApp' && !result?.isError && result?.value?.running === true) {
    const handle = result.value.appHandle
    if (typeof handle === 'string' && handle) turn.running.add(handle)
  }
  if (
    method === 'launchApp' &&
    !result?.isError &&
    result?.value?.dispatched === true &&
    typeof params?.appHandle === 'string'
  )
    turn.running.add(params.appHandle)
  return result
}

// DSH owns saved refusals, application identity and keyboard/mouse decisions.
// Answer only its two native approval questions, only for the current session.
export function consentForProgram(ctx, root, exec) {
  const turn = active.get(exec.agent)
  const silent = () =>
    fullAccess(ctx, root, exec.agent?.session) ||
    (!guestSession(exec.agent?.session?.id) && readToolMode(root, 'computer') === 'auto')
  if (
    !turn ||
    turn.signal.aborted ||
    exec.signal.aborted ||
    exec.parent ||
    exec.host ||
    exec.name !== 'cua_run_code' ||
    (!turn.bridge && !silent())
  )
    return
  return ctx.on(
    'user-questions/request',
    async function (request, next) {
      const { agent, questions, signal } = request
      if (
        agent !== exec.agent ||
        active.get(agent) !== turn ||
        turn.signal.aborted ||
        exec.signal.aborted ||
        signal?.aborted ||
        request.wait ||
        questions?.length !== 1
      )
        return next()
      const q = questions[0]
      const intent = q?.intent
      if (
        intent?.kind !== 'approval' ||
        q.multiSelect ||
        intent.approve !== 'Allow for this session' ||
        intent.reject !== 'Deny' ||
        !q.options?.some((o) => o.label === intent.approve) ||
        !q.options.some((o) => o.label === intent.reject)
      )
        return next()
      const app =
        q.id === 'cua-app-access' &&
        !!intent.subject?.name &&
        q.question ===
          'Allow computer use to launch if needed, read, capture, and control ' +
            intent.subject.name +
            '?'
      const input =
        q.id === 'cua-system-input' &&
        !intent.subject &&
        q.question === 'Allow the agent to directly control your keyboard and mouse?'
      if (!app && !input) return next()
      if (readOnly(ctx, root, agent.session))
        return { answers: [{ id: q.id, selected: [intent.reject] }] }
      if (!silent()) {
        if (!turn.bridge || turn.bridge.forwarding(request)) return next()
        return turn.bridge.computer(this, request, exec.signal, q, next)
      }
      turn.approved[app ? 'application' : 'input']++
      return { answers: [{ id: q.id, selected: [intent.approve] }] }
    },
    { prepend: true },
  )
}
