import { complete } from './auxiliary.mjs'
import { Reflection } from './reflection.mjs'
import { Initiative } from './initiative.mjs'
import { guestSession, memoryOwner } from './speakers.mjs'
import { NaturalVoice } from './natural.mjs'
import { accessStatus } from './access.mjs'
import { Schedule } from './schedule.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WebSocketServer } from 'ws'
import { assets } from './assets.mjs'
import { Worker } from './workers.mjs'
import { desktop } from './desktop-client.mjs'
import { readToolMode } from './approval-mode.mjs'
import { installPolicy } from './system-tools.mjs'
import { installSoul } from './soul.mjs'
import { Choice, standaloneCatalog } from './models.mjs'
import { Peer } from './peer.mjs'

export const name = 'dsh-companion'
export const inject = ['agents', 'sessions', 'agentDefaultModel', 'llm', 'tools', 'systemPrompt']
const host = '127.0.0.1',
  port = Number(process.env.COMPANION_PORT || 12493)

export function apply(ctx) {
  const root = process.env.COMPANION_ROOT
  installPolicy(ctx, root)
  const soul = installSoul(ctx, root)
  const token = readFileSync(join(root, 'run/key'), 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Companion key missing')
  const peers = new Set()
  const stats = {
    turns: 0,
    asr: 0,
    synth: 0,
    naturalFailures: 0,
    naturalLimits: 0,
    naturalChunks: 0,
    naturalUtterances: 0,
    pushes: 0,
    playStarts: 0,
    played: 0,
    interrupts: 0,
    errors: 0,
    computerApps: 0,
    computerInput: 0,
  }
  const run = join(root, 'run')
  const choice = new Choice(run, ctx.agentDefaultModel.currentSelection())
  async function background(task, data, signal) {
    const selection = choice.selected
    if (!selection) throw Error('MODEL_UNAVAILABLE')
    const body = { op: 'companion-complete', task, data, selection }
    const response = (await desktop(run, body, signal)) ?? (await complete(ctx.llm, body, signal))
    signal.throwIfAborted()
    if (choice.selected !== selection) throw Error('MODEL_CHANGED')
    return response.text
  }
  const reflection = new Reflection(soul, background)
  const available = () =>
    peers.size > 0 &&
    [...peers].every(
      (p) =>
        !p.busy &&
        !p.ackTimer &&
        !p.checkingVoice &&
        !p.samples.length &&
        !guestSession(p.dialogue?.record?.uid),
    )
  let schedule
  try {
    schedule = new Schedule(root, new Initiative(root, background))
  } catch {
    console.warn('Companion schedule unavailable')
  }
  const natural = new NaturalVoice(root, process.env.COMPANION_PAYLOAD, stats)
  const tick = setInterval(() => {
    try {
      for (const peer of peers) peer.notifyPeople()
      if (!reflection.controller) schedule?.tick(peers)
      reflection.tick(
        !schedule?.pending && available() && [...peers].some((p) => p.availableUntil >= Date.now()),
      )
      if (peers.size) natural.refresh()
    } catch {
      console.warn('Companion skipped check-in')
    }
  }, 2000)
  const env = {
    schedule,
    choice,
    ctx,
    root,
    stats,
    soul,
    assets: assets(join(root, 'assets')),
    media: new Worker(600000),
    natural,
    recognition: new Worker(600000),
  }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 524288, perMessageDeflate: false })
  const local = (req) =>
    req.headers.host === host + ':' + port &&
    (!req.headers.origin || req.headers.origin === 'null' || req.headers.origin === 'file://')
  ctx.on('companion/say', ({ text }) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 280) return
    for (const peer of peers)
      if (!peer.busy && !peer.ackTimer && !peer.checkingVoice) peer.turn({ text, push: true })
  })
  const server = createServer(async (req, res) => {
    const json = (code, value) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(value))
    }
    if (!local(req)) return json(403, { error: 'forbidden' })
    if (req.method === 'GET' && env.assets.serve(req, res)) return
    if (req.headers.authorization !== 'Bearer ' + token) return json(401, { error: 'unauthorized' })
    if (req.method === 'GET' && req.url === '/memory-owner')
      return json(200, { owner: memoryOwner(peers) })
    if (req.method === 'GET' && req.url === '/health') {
      const clients = [...peers]
      const peer = clients.find((p) => p.busy) || clients.find((p) => p.streaming) || clients[0]
      const id = peer?.dialogue.record.uid
      const current = await desktop(
        join(root, 'run'),
        { op: 'status', id },
        AbortSignal.timeout(1200),
      ).catch(() => ({ error: true }))
      const status = current
        ? current.access
        : accessStatus(ctx, root, id, id && ctx.agents.get(id))
      const previous = peer?.dialogue.lastAccess
      if (
        !current &&
        !status.current &&
        previous &&
        previous.id === id &&
        previous.role === status.role
      )
        status.last = previous.current
      return json(200, {
        name,
        access: status,
        pid: process.pid,
        greetings: schedule?.summary(peer),
        persona: soul.enabled() ? '暖暖' : 'DSH Companion',
        clients: peers.size,
        toolApproval: readToolMode(root),
        computerApproval: current?.computerApproval,
        busy: [...peers].some((p) => p.busy || p.ackTimer || p.checkingVoice),
        desktop: current?.error ? 'unavailable' : current ? 'connected' : 'offline',
        workspace: current?.id,
        cwd: process.cwd(),
        ...choice.selected,
        voiceEngine: natural.status(),
        tts: env.media.status(),
        asrWorker: env.recognition.status(),
        ...stats,
      })
    }
    if (req.method === 'POST' && ['/restart-tts', '/restart-asr'].includes(req.url)) {
      const speech = req.url === '/restart-tts'
      const worker = speech ? env.media : env.recognition
      if (
        [...peers].some((p) => p.busy || p.ackTimer || p.checkingVoice) ||
        (speech && natural.active) ||
        !worker.reset()
      ) return json(409, { error: 'busy' })
      if (speech) {
        natural.restart()
        if (natural.status() === 'melo')
          worker.request({ op: 'warm' }).catch(() => {})
      }
      return json(200, { ok: true })
    }
    if (req.url === '/reflect' && req.method === 'POST') {
      if (!available() || schedule?.pending || reflection.controller)
        return json(409, { error: 'BUSY' })
      try {
        return json(200, await reflection.run())
      } catch {
        return json(503, { error: 'REFLECTION_UNAVAILABLE' })
      }
    }
    if (req.url === '/models' && ['GET', 'POST'].includes(req.method)) {
      try {
        let selection
        if (req.method === 'POST') {
          let raw = ''
          for await (const chunk of req.setEncoding('utf8')) {
            raw += chunk
            if (raw.length > 4096) return json(413, { error: 'BAD_REQUEST' })
          }
          selection = JSON.parse(raw)
        }
        const shared = await desktop(run, { op: 'models' }, AbortSignal.timeout(9000))
        const catalog = shared || (await standaloneCatalog(ctx.llm))
        if (res.destroyed) return
        if (req.method === 'POST') choice.save(selection, catalog)
        return json(200, {
          ...catalog,
          selected: choice.selected,
          source: shared ? 'desktop' : 'standalone',
        })
      } catch (err) {
        if (err instanceof SyntaxError) return json(400, { error: 'BAD_REQUEST' })
        if (err.message === 'MODEL_UNAVAILABLE') return json(409, { error: err.message })
        return json(503, { error: 'MODELS_UNAVAILABLE' })
      }
    }
    if (req.method === 'POST' && req.url === '/say') {
      if (!peers.size) return json(409, { error: 'no client' })
      if ([...peers].some((p) => p.busy || p.ackTimer || p.checkingVoice))
        return json(409, { error: 'busy' })
      let body = ''
      try {
        for await (const chunk of req.setEncoding('utf8')) {
          body += chunk
          if (body.length > 4096) return json(413, { error: 'too large' })
        }
        const { text } = JSON.parse(body)
        if (!text?.trim() || text.length > 280) throw new Error()
        ctx.emit('companion/say', { text })
        return json(202, { accepted: peers.size })
      } catch {
        return json(400, { error: 'bad request' })
      }
    }
    json(404, { error: 'not found' })
  })
  server.on('upgrade', (req, socket, head) => {
    if (
      !local(req) ||
      !/^\/client-ws(?:\?(?:resume=1|pet=[a-zA-Z0-9_-]{1,50}))?$/.test(req.url) ||
      req.headers['sec-websocket-protocol'] !== 'dsh.' + token ||
      peers.size >= 4
    )
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Keep explicit ?pet= for older clients. Resume never takes a name or path from the URL.
      const params = new URL(req.url, 'http://localhost').searchParams
      const pet = params.get('pet')
      const peer = new Peer(ws, { ...env, pet, streaming: params.has('resume') || !!pet })
      if (!peers.size && natural.status() === 'melo')
        env.media.request({ op: 'warm' }).catch(() => console.warn('Voice will load on demand'))
      natural.refresh()
      peers.add(peer)
      ws.once('close', () => peers.delete(peer))
    })
  })
  let stopping = false
  const shutdown = () => {
    if (stopping) return
    stopping = true
    clearInterval(tick)
    schedule?.cancel()
    reflection.stop()
    for (const peer of peers) peer.ws.terminate()
    natural.close()
    env.media.close()
    env.recognition.close()
    wss.close()
    server.close()
  }
  // If macOS force-quits the parent, do not leave a detached model host behind.
  const parent = Number(process.env.COMPANION_PARENT)
  const monitor =
    parent &&
    setInterval(() => {
      if (process.ppid !== parent) {
        shutdown()
        ctx.get('appExit')(0)
      }
    }, 3000)
  ctx.effect(() => () => {
    clearInterval(monitor)
    shutdown()
  })
  server.on('error', (err) => {
    console.error('Companion listen error', err.code)
    ctx.get('appExit')(1)
  })
  setImmediate(async () => {
    await ctx.get('loader')?.await()
    if (!stopping)
      server.listen(port, host, () => console.log('DSH Companion listening', host, port))
  })
}
