import { existsSync, statSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'

const root = process.env.COMPANION_ROOT

// Serialize inference per engine. An aborted request cannot be mistaken for the next one.
export class Worker {
  #child
  #tail = Promise.resolve()
  #closed = false
  #size = 0
  #idle
  #listeners = new Set()
  #state = 'standby'

  constructor(idleMs = 0) {
    this.idleMs = idleMs
  }

  status() {
    return this.#size ? 'busy' : this.#state
  }

  reset(state = 'standby') {
    if (this.#size) return false
    clearTimeout(this.#idle)
    this.#child?.kill()
    this.#child = undefined
    this.#state = state
    return true
  }

  #scheduleRelease() {
    clearTimeout(this.#idle)
    if (!this.#size && !this.#listeners.size && this.idleMs && this.#child && !this.#closed)
      this.#idle = setTimeout(() => this.reset('idle'), this.idleMs).unref()
  }

  // A reply may temporarily pause the mic without ending the conversation.
  listen(id, active) {
    if (!active) {
      if (this.#listeners.delete(id)) this.#scheduleRelease()
      return
    }
    if (this.#closed || this.#listeners.has(id)) return
    this.#listeners.add(id)
    clearTimeout(this.#idle)
    if (!this.#child && !this.#size) this.request({ op: 'warm-asr' }).catch(() => {})
  }

  request(data, signal) {
    if (this.#size >= 8) return Promise.reject(new Error('BUSY'))
    clearTimeout(this.#idle)
    this.#size++
    const run = this.#tail.then(() => this.#run(data, signal))
    const result = run.then(
      (value) => {
        this.#state = this.#child ? 'ready' : 'standby'
        return value
      },
      (error) => {
        this.#state = this.#child ? 'ready' : signal?.aborted ? 'standby' : 'failed'
        throw error
      },
    ).finally(() => {
      this.#size--
      this.#scheduleRelease()
    })
    this.#tail = result.catch(() => {})
    return result
  }

  #run(data, signal) {
    signal?.throwIfAborted()
    if (this.#closed) throw new Error('CLOSED')
    const payload = process.env.COMPANION_PAYLOAD
    const resources = resolve(root, 'voice')
    if (!payload) throw Error('MISSING_PAYLOAD')
    {
      const asr = data.op === 'asr' || data.op === 'warm-asr'
      const file = resolve(resources, asr ? 'asr/model.int8.onnx' : 'tts/model.onnx')
      if (!existsSync(file)) {
        if (data.op === 'tts') return { audio: null, volumes: [], slice_length: 20 }
        throw new Error('VOICE_MISSING')
      }
      // Reload after a verified replacement, between requests only.
      const revision = ['tts', 'asr']
        .map((id) => statSync(resolve(resources, id), { throwIfNoEntry: false })?.ino)
        .join('/')
      if (this.#child && this.#child.revision !== revision) {
        this.#child.kill()
        this.#child = undefined
      }
      this.revision = revision
    }
    if (!this.#child) {
      const child = spawn(resolve(payload, 'voice/voice'), [resources], {
        cwd: resolve(root, 'run'),
        stdio: ['pipe', 'pipe', 'inherit'],
        env: {
          HOME: process.env.HOME,
          PATH: process.env.PATH,
          LANG: 'en_US.UTF-8',
        },
      })
      child.revision = this.revision
      child.lines = createInterface({ input: child.stdout })
      child.on('exit', () => {
        if (this.#child === child) {
          clearTimeout(this.#idle)
          this.#child = undefined
          this.#state = 'failed'
        }
      })
      child.stdin.on('error', () => child.kill())
      this.#child = child
    }
    const child = this.#child
    return new Promise((ok, fail) => {
      const finish = (err, result) => {
        clearTimeout(timer)
        child.off('error', crashed)
        child.off('exit', crashed)
        child.lines.off('line', receive)
        signal?.removeEventListener('abort', abort)
        if (err) {
          if (this.#child === child) this.#child = undefined
          child.kill()
          fail(err)
        } else ok(result)
      }
      const crashed = () => finish(new Error('WORKER_EXIT'))
      const abort = () => finish(new Error('CANCELLED'))
      const receive = (line) => {
        try {
          const message = JSON.parse(line)
          finish(message.error ? new Error(message.error) : null, message)
        } catch {
          finish(new Error('INVALID_RESPONSE'))
        }
      }
      const timer = setTimeout(
        () => finish(new Error(data.op === 'asr' ? 'ASR_TIMEOUT' : 'MEDIA_TIMEOUT')),
        60000,
      )
      child.once('error', crashed)
      child.once('exit', crashed)
      child.lines.once('line', receive)
      signal?.addEventListener('abort', abort, { once: true })
      child.stdin.write(JSON.stringify(data) + '\n')
    })
  }
  close() {
    clearTimeout(this.#idle)
    this.#listeners.clear()
    this.#closed = true
    this.#child?.kill()
  }
}
