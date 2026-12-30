import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { naturalPath, selectedVoice, offlineEnv, ready } from './natural-settings.mjs'

// The process owns the MLX model. Consume a single utterance at a time, and
// never reuse an interrupted pipe for the next utterance.
export class NaturalVoice {
  constructor(root, payload, stats) {
    this.root = root
    this.payload = payload
    this.stats = stats
    this.dir = naturalPath(root, payload)
    this.retryAt = 0
  }
  get continuous() {
    return selectedVoice(this.root) === 'serena' && ready(this.dir) && this.retryAt <= Date.now()
  }
  status() {
    const voice = selectedVoice(this.root)
    if (voice === 'melo') return 'melo'
    if (!ready(this.dir)) return 'preparing'
    if (this.sleeping) return 'idle'
    if (this.retryAt > Date.now()) return 'fallback'
    return this.warmed ? voice : 'loading'
  }
  stop() {
    clearTimeout(this.idle)
    this.warmed = false
    const child = this.child
    this.child = undefined
    child?.kill()
  }
  close() {
    this.closed = true
    this.stop()
  }
  restart() {
    this.stop()
    this.retryAt = 0
    this.wake()
  }
  wake() {
    this.sleeping = false
    this.refresh()
  }
  refresh() {
    const status = this.status()
    if (status === 'melo' && !this.active) {
      this.stop()
      this.sleeping = false
    }
    if (this.closed || status !== 'loading' || this.active || this.sleeping) return
    this.warming = this.run({ op: 'warm' })
      .catch(() => {})
      .finally(() => {
        this.warming = undefined
      })
  }
  async stream(text, signal, emit) {
    if (this.warming) {
      let timer
      try {
        await Promise.race([
          this.warming,
          new Promise((resolve) => {
            timer = setTimeout(resolve, 1800)
          }),
        ])
      } finally {
        clearTimeout(timer)
      }
      signal?.throwIfAborted()
    }
    if (this.closed || this.active || this.retryAt > Date.now() || !ready(this.dir)) return false
    const voice = selectedVoice(this.root)
    if (voice === 'melo') return false
    this.sleeping = false
    await this.run({ op: 'tts', voice, text }, signal, emit)
    return true
  }
  armIdle() {
    this.idle = setTimeout(() => {
      this.sleeping = true
      this.stop()
    }, 600000)
    this.idle.unref?.()
  }
  async run(job, signal, emit) {
    signal?.throwIfAborted()
    this.active = true
    clearTimeout(this.idle)
    try {
      if (!this.child) {
        const child = spawn(
          join(this.dir, 'python/bin/python3'),
          ['-I', join(this.payload, 'voice/natural.py'), join(this.dir, 'model')],
          {
            cwd: this.dir,
            env: offlineEnv(),
            stdio: ['pipe', 'pipe', 'ignore'],
          },
        )
        this.child = child
        child.stdin.on('error', () => child.kill())
        child.once('exit', () => {
          if (this.child === child) {
            this.child = undefined
            this.warmed = false
          }
        })
        child.lines = createInterface({ input: child.stdout })
      }
      const child = this.child
      await new Promise((resolve, reject) => {
        let timer,
          frames = 0,
          seconds = 0
        const finish = (error) => {
          clearTimeout(timer)
          child.lines.off('line', line)
          child.off('error', fail)
          child.off('exit', fail)
          signal?.removeEventListener('abort', fail)
          if (error) reject(error)
          else resolve()
        }
        const fail = () => finish(Error('NATURAL_UNAVAILABLE'))
        const line = (raw) => {
          try {
            const packet = JSON.parse(raw)
            if (packet.error === 'NATURAL_LIMIT') return finish(Error('NATURAL_LIMIT'))
            if (packet.done === true && (frames || job.op === 'warm')) return finish()
            if (
              !emit ||
              !packet.audio?.startsWith('UklG') ||
              packet.audio.length > 300000 ||
              !(packet.seconds > 0 && packet.seconds < 2) ||
              (seconds += packet.seconds) > 37
            )
              return fail()
            clearTimeout(timer)
            timer = setTimeout(fail, 14500)
            frames++
            emit(packet)
            this.stats.naturalChunks++
          } catch {
            fail()
          }
        }
        timer = setTimeout(fail, this.warmed ? 15000 : 65000)
        child.once('exit', fail)
        child.once('error', fail)
        child.lines.on('line', line)
        signal?.addEventListener('abort', fail, { once: true })
        child.stdin.write(JSON.stringify(job) + '\n')
      })
      this.warmed = true
      this.armIdle()
    } catch (err) {
      // A bounded, completed guard response terminates only its phrase.
      // Transport failures still discard the pipe to avoid stale playback.
      if (err.message === 'NATURAL_LIMIT' && !this.closed && !signal?.aborted) {
        this.stats.naturalLimits++
        this.armIdle()
        throw err
      }
      this.stop()
      if (!signal?.aborted && !this.closed) {
        this.retryAt = Date.now() + 30000
        this.stats.naturalFailures++
      }
      throw err
    } finally {
      this.active = false
    }
  }
}
