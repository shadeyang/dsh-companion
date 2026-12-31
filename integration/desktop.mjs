import { accessStatus, applyAccess } from './access.mjs'
import { guestSession } from './speakers.mjs'
// User profile plugin. Keep DSH in charge of Agent ownership, workspace changes and the UI feed.
import { createServer } from 'node:http'
import {
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
  realpathSync,
  chmodSync,
  unlinkSync,
} from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { standaloneCatalog, requireModel, selectForTurn } from './models.mjs'
import { readToolMode } from './approval-mode.mjs'
import { complete } from './auxiliary.mjs'
import { Soul, validEvent } from './soul.mjs'
import { GroupMemory } from './group-memory.mjs'
import { indexConversation } from './moments.mjs'
import { ask, messageText } from './turn.mjs'

export const name = 'dsh-companion-desktop'
export const inject = [
  'workspaceRegistry',
  'llm',
  'tools',
  'sessionQuery',
  'agents',
  'agentPresets',
  'sessions',
  'sessionController',
]
const valid = /^session-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const preset = 'dsh-companion'

export function apply(ctx, { root }) {
  const run = join(root, 'run')
  if (!existsSync(join(run, 'work'))) return
  const cwd = realpathSync(join(run, 'work'))
  const history = join(run, 'history')
  const descriptor = join(run, 'desktop-host.json')
  const socket = join(run, 'host-' + randomBytes(6).toString('hex') + '.sock')
  const access = randomBytes(32).toString('hex')
  const active = new Map()
  const bound = new WeakSet()
  let workspace,
    closed = false,
    syncing
  const announce = (status, extra = {}) => {
    if (closed) return
    const data = {
      pid: process.pid,
      status,
      workspace: workspace?.id,
      cwd,
      version: 2,
      speakerScopes: true,
      speakerAccess: true,
      auxiliary: true,
      sessionApprovals: true,
      ...extra,
    }
    if (status === 'ready') Object.assign(data, { socket, access })
    // A replaced profile version can still have a listener until the old fiber unloads.
    if (existsSync(descriptor)) {
      const previous = JSON.parse(readFileSync(descriptor)).socket
      if (
        previous &&
        previous !== socket &&
        previous.startsWith(join(run, 'host-')) &&
        /^host-[0-9a-f]{12}\.sock$/.test(previous.slice(run.length + 1)) &&
        existsSync(previous)
      )
        unlinkSync(previous)
    }
    writeFileSync(descriptor + '.part', JSON.stringify(data), { mode: 0o600 })
    renameSync(descriptor + '.part', descriptor)
  }
  const file = (id) => join(history, id + '.json')
  const fail = (code) => {
    throw new Error(code)
  }
  async function inspect(id, fn) {
    const obs = await ctx.sessionQuery.observeSession(id)
    try {
      if (obs.header.cwd !== cwd || obs.header.origin === 'subagent') fail('WRONG_WORKSPACE')
      return fn(obs)
    } finally {
      obs[Symbol.dispose]()
    }
  }
  // Read only the fixed workspace's unarchived Companion preset conversations.
  // Never re-read old logs after a profile import or after the first successful pass.
  async function seedTopics(shared = false) {
    const soul = shared ? new GroupMemory(root, validEvent) : new Soul(root)
    const marker = shared
      ? join(run, 'group-index.v2.json')
      : join(soul.dir, 'history-index.v2.json')
    const indexing = () => soul.enabled() && !(shared && existsSync(soul.cleared))
    if (!indexing() || existsSync(marker)) return
    if (!shared) {
      const old = join(soul.dir, 'history-index.v1.json')
      if (existsSync(old) && JSON.parse(readFileSync(old, 'utf8')).imported) return
    }
    const generation = soul.generation?.()
    const active = () => !closed && indexing() && soul.generation?.() === generation
    let sessions = 0,
      saved = 0,
      failed = 0
    for (const id of [...workspace.sessionIds]) {
      if (!active()) return
      if (
        (!shared && guestSession(id)) ||
        !valid.test(id) ||
        ctx.workspaceRegistry.archivedSessionIds.includes(id)
      )
        continue
      try {
        await inspect(id, (obs) => {
          if (!active() || ctx.workspaceRegistry.archivedSessionIds.includes(id)) return
          const events = obs.events
          if (!events) throw Error('NO_EVENT_VIEW')
          let selected = obs.projections?.values?.agentPreset
          for (let i = obs.cursor; i >= 0; i--) {
            if (events[i]?.type === 'agent-preset/selected') {
              selected = events[i].data.agentPreset
              break
            }
          }
          if (selected !== preset) return
          saved += indexConversation(soul, id, events, obs.cursor, shared ? true : 'screened')
          sessions++
        })
      } catch {
        failed++
      }
    }
    if (!active()) return
    const report = {
      version: 2,
      sessions,
      saved,
      failed,
      ...(shared ? { counts: soul.counts } : {}),
    }
    if (!failed) writeFileSync(marker, JSON.stringify(report), { flag: 'wx', mode: 0o600 })
    else console.warn('[companion] local topic scan incomplete', failed)
  }
  async function sync() {
    const entries = readdirSync(history)
      .filter((f) => f.endsWith('.json') && valid.test(f.slice(0, -5)))
      .map((f) => f.slice(0, -5))
    const missing = entries.filter((id) => !workspace.sessionIds.includes(id))
    if (!missing.length) return
    const { items } = await ctx.sessionController.list({}, AbortSignal.timeout(20000))
    const rows = items.filter(
      (item) => missing.includes(item.sessionId) && item.cwd === cwd && item.origin !== 'subagent',
    )
    for (const row of rows.reverse()) {
      if (closed) return
      // Load existing records through the native controller, including its cold list projections.
      await workspace.attachSession(row.sessionId)
      ctx.emit('api-session/added', row)
    }
  }
  function synchronize() {
    if (!syncing)
      syncing = sync().finally(() => {
        syncing = undefined
      })
    return syncing
  }
  function toolsFor(agent) {
    const tools = ctx.tools.getAll(agent).map((tool) => tool.name)
    const blocked = (name) =>
      !!ctx.tools.checkGuards({ token: Symbol(), agent, name, arguments: {} })
    return {
      tools,
      gated: ['bash', 'read', 'write', 'edit'].every(blocked),
      summary: tools.includes('companion_system_status') && !blocked('companion_system_status'),
    }
  }
  async function bindTools(agent) {
    if (!bound.has(agent)) await ctx.agentPresets.recompose(agent.ctx, preset)
    const status = toolsFor(agent)
    if (!status.gated || !status.summary) fail('POLICY_UNAVAILABLE')
    bound.add(agent)
    return status
  }
  async function getAgent(id, resume, selection) {
    if (ctx.workspaceRegistry.archivedSessionIds.includes(id)) fail('ARCHIVED')
    if (resume && !existsSync(file(id))) fail('UNKNOWN_SESSION')
    let agent = ctx.agents.get(id)
    if (agent && agent.session.header.cwd !== cwd) fail('WRONG_WORKSPACE')
    if (!agent) {
      if (resume) {
        await inspect(id, () => true)
        const found = await ctx.sessionController.resolveAgent(id)
        if (found.error) throw found.error
        agent = found.agent
      } else {
        const config = {
          agentOptions: selection,
          setup: async (agentCtx) => {
            await ctx.agentPresets.mount(agentCtx, preset)
          },
        }
        agent = (await ctx.agents.create({ ...config, sessionId: id, meta: { cwd } })).agent
      }
    }
    if (agent.status !== 'idle') fail('SESSION_BUSY')
    const selected = ctx.agentPresets.presetForSession(agent.session)
    if (selected && selected !== preset) fail('OTHER_PRESET')
    if (!selected) await ctx.agentPresets.select(agent, preset)
    await bindTools(agent)
    if (selection) selectForTurn(agent, selection)
    if (!workspace.sessionIds.includes(id)) await workspace.attachSession(id)
    return agent
  }
  async function handle(body, signal, onText, onProgress) {
    const { op, id, text, resume } = body
    if (op === 'ask' && ['image', 'images', 'attachment', 'attachments', 'content'].some(k => k in body))
      fail('BAD_REQUEST')
    if (op === 'models') return standaloneCatalog(ctx.llm)
    if (op === 'companion-complete') return complete(ctx.llm, body, signal)
    // Administrative checks on the existing authenticated local socket. Only DSH
    // owns the screen, user approvals and inputs. No image or app list is returned.
    if (op === 'computer-status' || op === 'computer-permission') {
      const access = ctx.get('cuaAccess')
      if (!access) return { enabled: false }
      const permitted = ['accessibility', 'screenRecording']
      if (op === 'computer-permission' && !permitted.includes(body.permission))
        fail('INVALID_PERMISSION')
      const state = await access.systemStatus()
      if (op === 'computer-permission' && !state[body.permission])
        await access.requestPermission(body.permission, 'zh-CN')
      const current = op === 'computer-status' ? state : await access.systemStatus()
      const info = {
        enabled: true,
        provider: ctx.get('computerUse')?.providerName,
        runtime: !!ctx.get('cuaPrograms'),
        systemInputRequest: access.systemInputConfiguration().blocked === false,
        accessibility: current.accessibility,
        screenRecording: current.screenRecording,
        helper: current.launchApplication?.name ?? current.helper?.name,
      }
      if (body.selection) {
        const { provider, model } = await requireModel(ctx.llm, body.selection)
        const metadata = await ctx.llm.resolveModelInfo(provider, model, signal)
        info.model = model
        info.imageInput = metadata.inputModalities?.includes('image') ?? null
      }
      return info
    }
    if (op === 'status' || op === 'apply-access') {
      const eligible =
        valid.test(id) &&
        workspace.sessionIds.includes(id) &&
        !ctx.workspaceRegistry.archivedSessionIds.includes(id)
      const live = eligible && ctx.agents.get(id)
      const agent =
        live && ctx.agentPresets.presetForSession(live.session) === preset ? live : undefined
      if (op === 'apply-access') {
        if (!agent || active.has(id)) fail('SESSION_BUSY')
        const access = applyAccess(ctx, root, agent)
        await ctx.sessions.flush(agent.session)
        return access
      }
      return {
        access: accessStatus(ctx, root, valid.test(id) ? id : undefined, agent),
        id: workspace.id,
        title: workspace.title,
        cwd,
        sessionIds: workspace.sessionIds,
        toolApproval: readToolMode(root),
        computerApproval: readToolMode(root, 'computer'),
      }
    }
    if (op === 'visible') {
      const { items } = await ctx.sessionController.list({}, signal)
      return {
        items: items
          .filter(
            (x) =>
              x.cwd === cwd &&
              workspace.sessionIds.includes(x.sessionId) &&
              !ctx.workspaceRegistry.archivedSessionIds.includes(x.sessionId),
          )
          .map(({ sessionId, blank, agentAvailable, running, updatedAt }) => ({
            sessionId,
            blank,
            agentAvailable,
            running,
            updatedAt,
          })),
      }
    }
    if (op === 'sync') {
      await synchronize()
      return { count: workspace.sessionIds.length }
    }
    if (!valid.test(id)) fail('BAD_SESSION')
    if (op === 'capabilities' && workspace.sessionIds.includes(id) && existsSync(file(id))) {
      const agent = await getAgent(id, true)
      return toolsFor(agent)
    }
    if (op === 'read' && workspace.sessionIds.includes(id) && existsSync(file(id))) {
      // Read the same paginated wire events as the desktop journal, pinned to one log cut.
      const address = { kind: 'session', sessionId: id }
      const pages = []
      let beforeSeq, throughSeq
      for (;;) {
        const page = await ctx.sessionController.events(
          { address, maxMessages: 256, beforeSeq, throughSeq },
          signal,
        )
        throughSeq ??= page.cursor
        pages.push(page.records)
        if (!page.hasMore) break
        const next = page.records[0]?.event.seq
        if (!Number.isSafeInteger(next) || next >= beforeSeq) fail('PAGE_CURSOR')
        beforeSeq = next
      }
      const messages = pages
        .reverse()
        .flat()
        .flatMap(({ event }) => {
          const msg =
            event.type === 'user/message' && event.data.source?.kind === 'user'
              ? event.data
              : event.type === 'assistant/message'
                ? event.data.message
                : null
          if (!msg) return []
          const content = messageText(msg.content)
          return content
            ? [
                {
                  id: msg.id,
                  role: msg.role === 'user' ? 'human' : 'ai',
                  type: 'text',
                  timestamp: new Date(event.time).toISOString(),
                  content,
                },
              ]
            : []
        })
      return { messages }
    }
    if (op === 'archive' && workspace.sessionIds.includes(id) && existsSync(file(id))) {
      await ctx.workspaceRegistry.archiveSession(id)
      return { archived: true }
    }
    if (op !== 'ask' || typeof text !== 'string' || !text.trim() || text.length > 4096)
      fail('BAD_REQUEST')
    // A second request may arrive before the prior socket's close event finishes
    // cancelling its model run. Wait for that run's finally block to release the Agent.
    const prior = active.get(id)
    if (prior) {
      await Promise.race([prior, new Promise((resolve) => setTimeout(resolve, 4000))])
      signal.throwIfAborted()
      if (active.has(id)) fail('SESSION_BUSY')
    }
    const { promise, resolve } = Promise.withResolvers()
    active.set(id, promise)
    try {
      const selection = await requireModel(ctx.llm, body.selection)
      signal.throwIfAborted()
      const agent = await getAgent(id, resume, selection)
      signal.throwIfAborted()
      applyAccess(ctx, root, agent)
      let approvals, inputId
      const reply = await ctx.agents.withInitiator(agent, () =>
        ask(ctx, agent, text, signal, onText, body.character, {
          onInput: (id) => {
            inputId = id
          },
          run,
          fromPet: body.origin === 'companion-pet' && body.stream === true,
          onProgress,
          onConsent: (counts) => {
            approvals = counts
          },
        }),
      )
      const used = agent.session.requestHeader()?.config
      return {
        reply,
        inputId,
        approvals,
        used: used && { provider: used.provider, model: used.model },
      }
    } finally {
      active.delete(id)
      resolve()
    }
  }
  const server = createServer(async (req, res) => {
    const send = (status, data) => {
      if (res.destroyed) return
      if (res.headersSent) return res.end(JSON.stringify(data) + '\n')
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/' ||
      req.headers.authorization !== 'Bearer ' + access
    )
      return send(403, { error: 'FORBIDDEN' })
    const ctl = new AbortController()
    res.once('close', () => {
      if (!res.writableEnded) ctl.abort()
    })
    try {
      let raw = ''
      for await (const part of req.setEncoding('utf8')) {
        raw += part
        if (raw.length > 32768) return send(413, { error: 'BAD_REQUEST' })
      }
      const body = JSON.parse(raw)
      const frame =
        body.op === 'ask' && body.stream === true
          ? (value) => {
              if (ctl.signal.aborted || res.destroyed || res.writableEnded) return
              if (!res.headersSent)
                res.writeHead(200, {
                  'content-type': 'application/x-ndjson',
                  'cache-control': 'no-store',
                })
              res.write(JSON.stringify(value) + '\n')
            }
          : undefined
      send(
        200,
        await handle(
          body,
          ctl.signal,
          frame &&
            ((delta) => {
              if (delta) frame({ delta })
            }),
          frame && body.progress === true
            ? (activity, info) => frame({ activity, info })
            : undefined,
        ),
      )
    } catch (e) {
      const code = /^[A-Z_0-9]+$/.test(e.message) ? e.message : 'HOST_ERROR'
      if (!ctl.signal.aborted) console.warn('[companion]', code, e.name)
      send(409, { error: code })
    }
  })
  server.on('error', (err) => announce('failed', { error: err.code }))
  const shutdown = () => {
    closed = true
    if (existsSync(descriptor) && JSON.parse(readFileSync(descriptor)).socket === socket)
      unlinkSync(descriptor)
    server.close()
    server.closeAllConnections()
  }
  ctx.effect(() => shutdown)
  announce('loading')
  setImmediate(async () => {
    try {
      await ctx.get('loader')?.await()
      if (closed) return
      workspace = await ctx.workspaceRegistry.create(cwd, 'DSH Companion')
      await synchronize()
      // CLI-only conversations initially have no preset. Bind their first desktop
      // activation to Companion so they cannot inherit a general-purpose toolset.
      for (const id of workspace.sessionIds) {
        if (closed) return
        if (
          !valid.test(id) ||
          !existsSync(file(id)) ||
          ctx.workspaceRegistry.archivedSessionIds.includes(id)
        )
          continue
        const agent = ctx.agents.get(id)
        if (agent && (agent.status !== 'idle' || agent.session.header.cwd !== cwd)) continue
        const selected = agent
          ? ctx.agentPresets.presetForSession(agent.session)
          : await inspect(id, (obs) => obs.projections?.values?.agentPreset)
        if (!selected) {
          const adopted = await getAgent(id, true)
          await ctx.sessions.flush(adopted.session)
        } else if (agent && selected === preset) await bindTools(agent)
      }
      if (!closed)
        server.listen(socket, () => {
          chmodSync(socket, 0o600)
          announce('ready')
          void seedTopics(true).catch(() => console.warn('[companion] group topics unavailable'))
          void seedTopics().catch(() => console.warn('[companion] local topics unavailable'))
        })
    } catch (e) {
      announce('failed', { error: String(e.message).slice(0, 320) })
    }
  })
}
