// Project every field, including historical samples, before it can reach disk.
const oneOf = (value, allowed) => allowed.includes(value) ? value : 'unknown'
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null
const worker = (value) => oneOf(value, ['busy', 'ready', 'standby', 'idle', 'failed'])

export function sample(data, alive) {
  if (!data) return { service: alive ? 'unresponsive' : 'stopped' }
  return {
    service: 'online',
    desktop: oneOf(data.desktop, ['connected', 'unavailable', 'offline']),
    clients: count(data.clients),
    busy: data.busy === true,
    voiceEngine: oneOf(data.voiceEngine, ['melo', 'serena', 'loading', 'preparing', 'idle', 'fallback']),
    tts: worker(data.tts),
    asrWorker: worker(data.asrWorker),
    errors: count(data.errors),
    naturalFailures: count(data.naturalFailures),
    lastSpeech: {
      generationMs: count(data.lastSpeech?.generationMs),
      firstPlayMs: count(data.lastSpeech?.firstPlayMs),
    },
  }
}

export class Diagnostics {
  #history = []
  get current() {
    return this.#history.at(-1)?.state
  }
  record(data, alive) {
    const state = sample(data, alive)
    if (JSON.stringify(this.current) === JSON.stringify(state)) return false
    this.#history.push({ at: Date.now(), state })
    if (this.#history.length > 60) this.#history.shift()
    return true
  }
  export(version) {
    return JSON.stringify({
      version: typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : 'unknown',
      history: this.#history.map(({ at, state }) => ({
        ageSeconds: Math.max(0, Math.floor((Date.now() - at) / 1000)),
        ...state,
      })),
    }, null, 2)
  }
}
