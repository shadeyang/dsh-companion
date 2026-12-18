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
  request(data, signal) {
    if (this.#size >= 8) return Promise.reject(new Error('BUSY'))
    this.#size++
    const run = this.#tail.then(() => this.#run(data, signal))
    this.#tail = run.catch(() => {}).finally(() => this.#size--)
    return run
  }

  #run(data, signal) {
    signal?.throwIfAborted()
    if (this.#closed) throw new Error('CLOSED')
    const payload = process.env.COMPANION_PAYLOAD
    const resources = resolve(root, 'voice')
    if (!payload) throw Error('MISSING_PAYLOAD')
    {
      const file = resolve(resources, data.op === 'asr' ? 'asr/model.int8.onnx' : 'tts/model.onnx')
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
        if (this.#child === child) this.#child = undefined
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
    this.#closed = true
    this.#child?.kill()
  }
}
