// Idle time is measured between real host events, never transport pings.
// Audio workers have independent per-request deadlines.
export function watchTurn(ctl, clock = globalThis) {
  let idle,
    cap,
    stopped = false
  const stop = () => {
    stopped = true
    clock.clearTimeout(idle)
    clock.clearTimeout(cap)
    ctl.signal.removeEventListener('abort', stop)
  }
  const fail = (code) => {
    if (!stopped) ctl.abort(new Error(code))
  }
  const progress = (stage = 'model') => {
    if (stopped || ctl.signal.aborted) return
    const tool = stage === 'tool' || stage === 'approval'
    clock.clearTimeout(idle)
    idle = clock.setTimeout(() => fail(tool ? 'TOOL_IDLE' : 'MODEL_IDLE'), tool ? 360000 : 180000)
  }
  if (!ctl.signal.aborted) {
    ctl.signal.addEventListener('abort', stop, { once: true })
    cap = clock.setTimeout(() => fail('TURN_LIMIT'), 1800000)
    progress()
  }
  return { progress, stop }
}
