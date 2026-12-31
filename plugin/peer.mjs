import { appointment, followups } from './appointments.mjs'
import { admitTask, recentTasks } from './task-journal.mjs'
import { clearApprovals } from './approval-bridge.mjs'
import { checkClip, transcription, uncertainVoice, unclearHint } from './speech-input.mjs'
import {
  OWNER,
  UNKNOWN,
  guestUid,
  sessionSpeaker,
  participant,
  identifySpeaker,
  RecentVoice,
  registered,
  publicPeopleReader,
} from './speakers.mjs'
import { sameModel } from './models.mjs'
import { watchTurn } from './turn-timeout.mjs'
import { activeCharacter, rememberCharacter } from './expressions.mjs'
import { randomUUID } from 'node:crypto'
import { Dialogue, presentation } from './agent.mjs'
import { join } from 'node:path'

const validText = (text) => typeof text === 'string' && !!text.trim() && text.length <= 4096

const categories = new Set(['system', 'read', 'write', 'command', 'computer'])
const counter = (n) => Number.isSafeInteger(n) && n >= 0 ? n : 0
function taskOutcome(error) {
  const code = error?.code || error?.message
  if (code === 'TURN_ABORTED') return 'interrupted'
  if (['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE', 'TRANSPORT'].includes(code))
    return 'disconnected'
  if (['TIMEOUT', 'ETIMEDOUT', 'MODEL_IDLE', 'TOOL_IDLE', 'TURN_LIMIT', 'EMPTY_ANSWER', 'INCOMPLETE_STREAM', 'INVALID_STREAM'].includes(code))
    return 'unknown'
  return 'failed'
}

const labels = {
  TURN_ABORTED: '本轮已中断，已执行的操作不会撤销。',
  ACCESS_UNAVAILABLE:
    'DSH 无法确认当前身份的权限，已停止发送。请刷新状态栏权限菜单或重启 DSH 桌面端。',
  SPEAKER_UPDATE: '请重新打开 DSH 桌面端，载入声纹隔离功能后再试。',
  BAD_ROSTER: '声纹档案异常，请在声纹管理中检查。',
  MODEL_UNAVAILABLE: '所选模型当前不可用，请在对话框或菜单中重新选择 DSH 模型。',
  QUOTA: '模型余额不足',
  ACCOUNT_QUOTA: 'DeepSeek 账号额度不足',
  ACCOUNT_SIGN_IN_REQUIRED: '请在 DeepSeek Harness 登录',
  ACCOUNT_TOKEN_INVALID: '请重新登录 DeepSeek Harness',
  TIMEOUT: 'DSH 请求超时，请检查当前模型或网络。',
  VOICE_MISSING: '语音输入资源未安装，请在状态栏「存储管理」中恢复或检查语音资源更新。',
  ASR_TIMEOUT: '语音识别超时，本次录音未发送。请重新说一次。',
  MODEL_IDLE: '模型连续 3 分钟没有返回进展，本次请求已停止。请查看会话记录后再决定是否重试。',
  TOOL_IDLE: '工具或授权连续 6 分钟没有进展，已停止等待。请先核对操作结果，避免重复执行。',
  TURN_LIMIT: '任务已达到 30 分钟上限。请先查看完成情况，再继续剩余步骤。',
  ATTACHMENT_NOT_FOUND: '这段会话的历史附件缺失。请恢复 DSH 附件，或新建会话继续。',
  TRANSPORT: '模型连接失败，请检查网络或切换可用模型。',
  RATE_LIMIT: '请求过于频繁，请稍后再试',
  BAD_INPUT: '内容为空或超出限制',
  ARCHIVED: '该会话在 DSH 已归档，请先取消归档',
  POLICY_UNAVAILABLE: '工具授权策略未加载，为保护你的文件，已暂停操作。请重新打开 DSH Companion。',
  HOST_UNAVAILABLE: 'DSH 桌面端正在启动或插件不可用，请稍后重试',
  HOST_ERROR: 'DSH 桌面端处理失败，请先核对会话记录。',
  UNKNOWN_SESSION: '未找到对应的模型会话，请检查会话记录。',
  SESSION_NOT_FOUND: '未找到对应的模型会话，请检查会话记录。',
  EMPTY_ANSWER: '本次没有收到有效回复，请先核对会话记录。',
  OTHER_PRESET: '此会话已切换到其他 DSH 预设，请新建桌宠会话',
  WRONG_WORKSPACE: '工作区不匹配，已停止发送',
  SESSION_BUSY: '该会话正在使用中',
}
import { replyActions, speech, VoiceStream, PlaybackWindow } from './voice.mjs'
export { speech }
// This is a display snapshot only. Live identity and access still come from
// the registered participant and the DSH session, never from history.
export function speakerSnapshot(person, { match, person: choice }, lastVoice, enrolled) {
  const visitor = person.id === UNKNOWN
  const role = visitor ? 'visitor' : person.id === OWNER ? 'owner' : 'member'
  let method
  if (match) {
    if (!visitor) method = 'voiceprint'
    else if (!enrolled) method = 'unenrolled'
    else method = match.reason === 'service' ? 'unavailable' : 'unmatched'
  } else if (choice === 'auto') {
    method = !lastVoice ? 'auto-empty' : visitor ? 'auto-guest' : 'auto'
  } else if (!choice) method = 'default'
  else method = choice !== person.id ? 'expired' : 'fixed'
  return { role, method, name: person.name || '', alias: person.alias || '' }
}

export class Peer {
  id = randomUUID()
  queue = Promise.resolve()
  samples = []
  generation = 0
  constructor(ws, env) {
    this.ws = ws
    Object.assign(this, env)
    this.readPeople = publicPeopleReader(this.root)
    const characters = this.assets.characters
    const selected = this.pet || activeCharacter(this.root)
    this.character =
      characters.find((c) => c.name === selected) ||
      characters.find((c) => c.name === 'mianyin') ||
      characters[0]
    this.dialogue = new Dialogue(this.ctx, join(this.root, 'run/history'))
    this.configure()
    this.notifyPeople()
    ws.on('error', () => ws.terminate())
    ws.on('message', (raw, binary) => {
      try {
        if (binary) throw new Error()
        this.receive(JSON.parse(raw))
      } catch {
        this.send('error', { message: '无法解析请求' })
      }
    })
    ws.once('close', () => {
      this.recognition?.listen?.(this.id, false)
      this.recentVoice.clear()
      this.stop()
      this.enqueue(() => this.dialogue.close())
    })
  }
  send(type, data = {}) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ type, ...data }))
  }
  speakers = new Map()
  recentVoice = new RecentVoice()
  lastVoice = null
  notifyPeople() {
    let people = []
    let valid = true
    try {
      people = this.readPeople()
    } catch {
      valid = false
    }
    if (this.lastVoice && !people.some((p) => p.id === this.lastVoice)) this.lastVoice = UNKNOWN
    const state = { people, lastVoice: this.lastVoice }
    const key = JSON.stringify([valid, state])
    if (key !== this.lastPeople) {
      this.lastPeople = key
      this.send('speaker-state', { ...state, task_status: true })
    }
  }
  async switchSpeaker(target, voice, typed) {
    const current = this.dialogue.record
    const prev = sessionSpeaker(this.root, current.uid).id
    // A removed person's session also resolves to UNKNOWN. Never inherit it,
    // even when its history is still open. Only continue a guest thread we
    // created as anonymous on this connection.
    if (target === prev && (target !== UNKNOWN || (!voice && this.anonymous === current.uid)))
      return
    if (prev !== UNKNOWN && current.messages.length) this.speakers.set(prev, current.uid)
    const saved = this.speakers.get(target)
    const resume = saved && this.dialogue.hasHistory(saved)
    await clearApprovals(join(this.root, 'run'), current.uid)
    await this.dialogue.select(
      resume ? saved : null,
      !resume && target !== OWNER ? guestUid(this.root, target) : undefined,
    )
    const { uid, messages } = this.dialogue.record
    this.anonymous = target === UNKNOWN ? uid : null
    this.send('speaker-session', { history_uid: uid, messages, text: typed, owner: target === OWNER })
  }
  refreshCharacter() {
    const next = this.assets.characters.find((c) => c.name === this.character.name)
    if (next && JSON.stringify(next.model) !== JSON.stringify(this.character.model))
      this.character = next
  }
  configure() {
    const { model, name } = this.character
    // The active character changes on connect and on switch, not per turn.
    // Record it here so the desktop and the character window agree with the
    // session even before the next reply starts.
    rememberCharacter(this.root, name)
    this.send('set-model-and-conf', {
      model_info: model,
      conf_name: name,
      conf_uid: 'dsh-' + name,
      client_uid: this.id,
    })
  }
  enqueue(task) {
    this.queue = this.queue.then(task).catch((err) => {
      this.stats.errors++
      console.error(
        'companion operation failed',
        Object.hasOwn(labels, err.message) ? err.message : err.name,
      )
      this.send('error', {
        message: labels[err.message] || (['disconnected', 'unknown'].includes(taskOutcome(err))
          ? '未能确认结果，请先核对对话历史和实际操作。'
          : '操作失败，请查看服务日志'),
        ...(err.message === 'MODEL_UNAVAILABLE' ? { modelUnavailable: true } : {}),
      })
    })
    return this.queue
  }
  end(outcome = 'unconfirmed') {
    const acknowledge = this.greetingReceipt
    this.greetingReceipt = undefined
    if (acknowledge) {
      try {
        acknowledge(outcome)
      } catch {
        console.warn('[companion] greeting receipt not saved')
      }
    }
    clearTimeout(this.ackTimer)
    this.ackTimer = undefined
    this.send('control', { text: 'conversation-chain-end', stream_id: this.turnId })
    this.turnId = undefined
    const next = this.pendingCharacter
    this.pendingCharacter = undefined
    if (next && this.ws.readyState === 1) this.changeCharacter(next)
  }
  changeCharacter(next) {
    if (next === this.character) return
    this.schedule?.cancel?.(this)
    this.character = next
    this.configure()
    this.send('config-switched')
  }
  cancelVoice() {
    this.samples = []
    this.discardAudio = false
    this.checkingVoice?.abort()
    this.checkingVoice = undefined
  }
  async checkVoice(samples) {
    // This work must run independently of the active dialogue, playback
    // acknowledgements and speech synthesis. Only a validated turn can stop them.
    const reject = (text) => this.send('voice-rejected', { text })
    const problem = checkClip(samples)
    if (problem) return reject(problem)
    if (this.checkingVoice) return reject('正在辨认上一句，请稍后再说')
    const ctl = new AbortController()
    const { signal } = ctl
    this.checkingVoice = ctl
    const selection = this.choice.selected
    try {
      const result = await this.recognition.request({ op: 'asr', samples }, signal)
      signal.throwIfAborted()
      const text = transcription(result?.text)
      if (!text) return reject(unclearHint)
      let match
      const notice = setTimeout(() => {
        if (!signal.aborted)
          this.send('speaker-heard', { text: '声纹确认中，如有钥匙串提示请先授权' })
      }, 2500)
      try {
        match = await identifySpeaker(this.root, samples, signal, this.recentVoice)
      } finally {
        clearTimeout(notice)
      }
      signal.throwIfAborted()
      const hint = uncertainVoice(match)
      if (hint) return reject(hint)
      this.checkingVoice = undefined
      this.stats.asr++
      return this.turn({ text, match, selection })
    } catch (err) {
      if (!signal.aborted) reject(labels[err.message] || '暂时无法识别语音，请稍后再试')
    } finally {
      if (this.checkingVoice === ctl) this.checkingVoice = undefined
    }
  }
  stop(notify = false) {
    this.schedule?.cancel?.(this)
    this.currentTask?.finish(this.ws.readyState === 1 ? 'interrupted' : 'disconnected')
    this.currentTask = undefined
    this.generation++
    this.cancelVoice()
    this.preview?.abort()
    this.controller?.abort()
    this.busy = false
    if (this.streaming && this.turnId)
      this.send('stream-reset', { stream_id: this.turnId, reason: 'interrupted' })
    if (notify) this.send('interrupt-signal')
    this.end('interrupted')
  }
  async previewVoice(requestId) {
    if (this.busy || this.ackTimer || this.preview) {
      return this.send('voice-notice', { text: '请等当前回复或试听结束后再试听' })
    }
    const preview = (this.preview = new AbortController())
    const signal = AbortSignal.any([preview.signal, AbortSignal.timeout(20000)])
    try {
      const text = '你好，我是暖暖。今天过得怎么样？'
      const clips = []
      if (this.acceptsChunks && this.natural) {
        await this.natural.stream(text, signal, ({ audio }) => clips.push(audio))
      }
      signal.throwIfAborted()
      if (!clips.length) {
        clips.push((await this.media.request({ op: 'tts', text }, signal)).audio)
      }
      signal.throwIfAborted()
      if (!clips.length || clips.some((clip) => !clip)) throw new Error('EMPTY_PREVIEW')
      this.send('voice-preview', { clips, request_id: requestId })
    } catch {
      if (!preview.signal.aborted) this.send('voice-notice', { text: '音色试听失败，请检查语音服务' })
    } finally {
      this.preview = undefined
    }
  }
  receive(m) {
    switch (m.type) {
      case 'connection-check':
        return this.send('connection-ok')
      case 'presence':
        return this.schedule?.presence(this, m)
      case 'fetch-configs':
        return this.send('config-files', {
          configs: this.assets.characters.map(({ name, filename }) => ({ name, filename })),
        })
      case 'fetch-backgrounds':
        return this.send('background-files', { files: this.assets.backgrounds })
      case 'followups':
      case 'task-status': {
        const uid = this.dialogue.record.uid
        let speaker
        try {
          if (!this.checkingVoice && !this.switchingSpeaker && uid === m.history_uid) {
            const selected = m.person === 'auto' ? this.lastVoice || UNKNOWN : m.person
            const current = sessionSpeaker(this.root, uid).id
            if (selected && selected === current) speaker = current
          }
        } catch { /* Fail closed on an unreadable speaker registry. */ }
        if (m.type === 'followups') {
          const result = { query: m.query, history_uid: uid }
          try {
            if (speaker === OWNER) return this.send('followups', {
              ...result, rows: followups(this.dialogue.dir, uid, m.action),
            })
          } catch { /* No private data or filesystem errors in receipts. */ }
          return this.send('followups', { ...result, error: true })
        }
        const reviewed = Array.isArray(m.reviewed) ? m.reviewed.slice(0, 8) : undefined
        const tasks = speaker === OWNER ? recentTasks(this.dialogue.dir, reviewed) : []
        return this.send('task-status', { query: m.query, history_uid: uid, speaker, tasks })
      }
      case 'fetch-history-list':
        return this.enqueue(() => this.send('history-list', { histories: this.dialogue.history() }))
      case 'delete-history':
        return this.enqueue(async () =>
          this.send('history-deleted', {
            success: await this.dialogue.archiveShared(m.history_uid),
          }),
        )
      case 'create-new-history':
      case 'fetch-and-set-history': {
        this.stop()
        const id = m.type === 'create-new-history' ? undefined : m.history_uid
        return this.enqueue(async () => {
          if (id !== this.dialogue.record.uid)
            await clearApprovals(join(this.root, 'run'), this.dialogue.record.uid)
          await this.dialogue.select(id)
          this.speakers.clear()
          this.anonymous = null
          this.recentVoice.clear()
          this.lastVoice = null
          this.notifyPeople()
          const { uid, messages } = this.dialogue.record
          this.send(id ? 'history-data' : 'new-history-created', { history_uid: uid, messages })
        })
      }
      case 'switch-config': {
        const next = this.assets.characters.find((c) => c.filename === m.file)
        if (!next) return this.send('error', { message: '角色不存在' })
        // Keep the current model through the last playback receipt. Last choice wins.
        if (this.busy || this.ackTimer) {
          this.pendingCharacter = next
          return
        }
        return this.changeCharacter(next)
      }
      case 'voice-preview':
        return this.previewVoice(m.request_id)
      case 'stop-preview':
        this.preview?.abort()
        return
      case 'interrupt-signal': {
        if (m.stream_id && m.stream_id !== this.turnId)
          return this.send('interrupt-result', { stream_id: m.stream_id, text: '该任务已结束' })
        const text = this.busy && !this.generated
          ? '已请求取消任务，已执行的操作不会撤销'
          : this.turnId ? '已收到回复，已停止朗读' : '没有正在执行的任务'
        this.stats.interrupts++
        this.stop()
        return this.send('interrupt-result', { stream_id: m.stream_id, text })
      }
      case 'stop-reading':
        if (this.turnId && m.stream_id === this.turnId) {
          this.readingStopped = true
          this.voiceStream?.stopReading()
          if (this.ackTimer) this.end('stopped')
        }
        return
      case 'reading-mode':
        this.textOnly = this.streaming && m.text_only === true
        return
      case 'playback-window':
        this.textOnly = this.streaming && m.text_only === true
        this.paced = this.streaming
        this.acceptsChunks = this.streaming && m.chunks === true
        return
      case 'audio-consumed':
        if (m.stream_id === this.turnId) this.playback?.acknowledge(m.delivery)
        return
      case 'audio-play-start':
        this.stats.playStarts++
        if (this.turnId && m.stream_id === this.turnId && this.timing && this.timing.firstPlayMs == null) {
          this.timing.firstPlayMs = Math.round(performance.now() - this.turnStarted)
          this.stats.lastSpeech = this.timing
        }
        return
      case 'frontend-text-displayed':
        if (this.ackTimer && this.turnTextOnly && m.stream_id === this.turnId) this.end('displayed')
        return
      case 'frontend-playback-failed':
        if (this.ackTimer && m.stream_id === this.turnId) this.end()
        return
      case 'frontend-playback-complete':
        if (this.ackTimer && !this.turnTextOnly && (!this.streaming || m.stream_id === this.turnId)) {
          this.stats.played++
          this.ctx.emit('companion/played', { client: this.id, session: this.dialogue.record.uid })
          this.end('played')
        }
        return
      case 'voice-session':
        if (typeof m.active === 'boolean') this.recognition.listen(this.id, m.active)
        return
      case 'mic-audio-cancel':
        return this.cancelVoice()
      case 'mic-audio-data':
        if (this.discardAudio) return
        if (
          !Array.isArray(m.audio) ||
          m.audio.length > 8192 ||
          this.samples.length + m.audio.length > 960000 ||
          !m.audio.every((x) => Number.isFinite(x) && Math.abs(x) <= 1.1)
        ) {
          this.samples = []
          this.discardAudio = true
          return this.send('voice-rejected', { text: '录音无效或超过 60 秒' })
        }
        this.samples.push(...m.audio)
        return
      case 'mic-audio-end': {
        const samples = this.samples
        this.samples = []
        if (this.discardAudio) {
          this.discardAudio = false
          return
        }
        return this.checkVoice(samples)
      }
      case 'ai-speak-signal':
        if (this.companionQuiet) return
        return this.turn({ text: '请主动和我打个招呼，聊一个轻松的话题。', proactive: true })
      case 'text-input': {
        // turn() cancels the current work synchronously. Reject before entering it.
        const id = m.request_id
        const unsupported = ['image', 'images', 'attachment', 'attachments', 'content'].some(k => k in m)
        if (id === undefined) {
          if (unsupported || m.followup) return this.send('error', { message: labels.BAD_INPUT })
          if (!validText(m.text)) return this.send('error', { message: labels.BAD_INPUT })
          return this.turn({ text: m.text, person: m.person })
        }
        if (typeof id !== 'string' || !id || id.length > 64)
          return this.send('error', { message: labels.BAD_INPUT })
        const receipt = (status) => this.send('text-receipt', { request_id: id, status })
        if (unsupported || !validText(m.text)) return receipt('invalid')
        if (m.followup) {
          const uid = this.dialogue.record.uid
          try {
            if (this.checkingVoice || this.switchingSpeaker || m.followup.uid !== uid ||
                (m.person === 'auto' ? this.lastVoice : m.person) !== OWNER ||
                sessionSpeaker(this.root, uid).id !== OWNER ||
                !followups(this.dialogue.dir, uid).some(row => row.id === m.followup.id &&
                  row.at === m.followup.at && row.at <= Date.now() && row.text === m.followup.text))
              return receipt('invalid')
          } catch { return receipt('invalid') }
        }
        const selection = this.choice.selected
        if (!sameModel(selection, m.selection)) return receipt('model-changed')
        const queued = this.turn({
          text: m.text, person: m.person, selection, requestId: id,
          ...(m.followup ? { followupQuestion: m.followup.text } : {}),
        })
        if (m.followup) {
          try { followups(this.dialogue.dir, m.followup.uid, { op: 'remove', id: m.followup.id }) }
          catch { /* Admission already succeeded. Never retry the turn. */ }
        }
        receipt('accepted')
        return queued
      }
      case 'ping':
        return this.send('pong')
    }
  }
  turn(input) {
    this.preview?.abort()
    this.refreshCharacter()
    const submitted = new Date().toISOString()
    this.cancelVoice()
    if (!input.proactive && !input.push) this.schedule?.cancel(this)
    if (this.busy || this.ackTimer) this.stop(true)
    // Capture at submission so a change during transcription or speech applies to the next turn.
    const selection = input.selection ?? this.choice.selected
    const stream_id = randomUUID()
    const requestId = input.requestId ?? randomUUID()
    if (!input.proactive && !input.push) {
      const chosen = input.match ? input.match.id :
        input.person === 'auto' ? this.lastVoice || UNKNOWN : input.person || OWNER
      try {
        if (chosen === OWNER && participant(this.root, chosen).id === OWNER) {
          this.currentTask = admitTask(this.dialogue.dir, requestId, stream_id, Date.parse(submitted))
          // A disconnect may arrive synchronously, before the queued turn begins.
          this.currentTask?.attach(this.dialogue.record.uid)
        }
      } catch { /* Speaker resolution below reports the error without saving private state. */ }
    }
    const ticket = ++this.generation
    this.generated = false
    this.busy = true
    return this.enqueue(async () => {
      if (ticket !== this.generation) return
      const ctl = new AbortController()
      this.busy = true
      this.controller = ctl
      let deadline
      const { signal } = ctl
      this.greetingReceipt = input.acknowledge
      this.turnId = stream_id
      this.turnStarted = performance.now()
      const timing = {}
      this.timing = timing
      let generation = 0
      const synthesized = (started) => {
        if (this.turnId !== stream_id) return
        generation += performance.now() - started
        timing.generationMs = Math.round(generation)
        this.stats.lastSpeech = timing
      }
      this.turnTextOnly = !!this.textOnly
      this.readingStopped = false
      this.send('control', { text: 'conversation-chain-start', stream_id, text_only: this.turnTextOnly })
      let awaiting = false
      try {
        const { text, match } = input
        let preview
        let localReply
        let target = OWNER,
          speakerInfo
        if (match) {
          target = match.id
          if (target === UNKNOWN || target !== this.lastVoice) this.recentVoice.clear()
          if (target !== UNKNOWN && match.voiced >= 16000)
            this.recentVoice.remember(target, match.vector, match.version)
          this.lastVoice = target
          this.notifyPeople()
          const enrolled = registered(this.root)
          const p = participant(this.root, target)
          speakerInfo = speakerSnapshot(p, input, this.lastVoice, enrolled)
          if (enrolled) {
            this.send('speaker-heard', {
              text: p.alias ? '当前说话人 · ' + p.alias : '声纹匹配偏低 · 本轮为访客',
            })
          }
        } else if (!input.push && !input.proactive) {
          const chosen = input.person === 'auto' ? this.lastVoice || UNKNOWN : input.person || OWNER
          const person = participant(this.root, chosen)
          target = person.id
          speakerInfo = speakerSnapshot(person, input, this.lastVoice)
        }
        if (!validText(text)) throw Error('BAD_INPUT')
        if (!input.push && !input.proactive) {
          this.switchingSpeaker = true
          try {
            await this.switchSpeaker(target, !!match, match ? undefined : text)
          } finally {
            this.switchingSpeaker = false
          }
          signal.throwIfAborted()
          this.currentTask?.attach(this.dialogue.record.uid)
          const plan = appointment(text)
          const forget = /^(?:请|请你|帮我)?(?:忘掉|忘记)关于(.{1,80}?)的记忆[。！!]?$/u.exec(text.trim())
          if (forget?.[1].trim()) {
            if (target === OWNER) {
              this.send('memory-search', { text: forget[1].trim() })
              localReply = '请在分身记忆里核对匹配项，确认隐藏或删除。目前没有改动，原对话会保留。'
            } else localReply = '只有本人可以管理私人记忆。'
          } else if (plan) {
            if (target !== OWNER) localReply = '只有本人可以设置约定或提醒。这次没有创建提醒。'
            else {
              preview = plan
              localReply = plan.kind === 'followup' ? '请核对问句和时间，确认后才会保存约定。'
                : '请核对内容和时间，选择列表并确认后，我会添加一次系统提醒。'
            }
          } else localReply = this.schedule?.touch(this, text.trim())
          if (localReply) {
            this.dialogue.inputId = null
            this.dialogue.lastUsed = null
          }
          if (this.streaming)
            this.send('turn-input', {
              stream_id,
              input_kind: match ? 'voice' : 'text',
              text: text.trim(),
            })
          if (match) this.send('user-input-transcription', { text })
        }
        const { model, speaker: original } = this.character
        const speaker = this.soul?.enabled() ? { ...original, name: '暖暖' } : original
        this.playback = this.paced ? new PlaybackWindow() : undefined
        const context = {
          input: input.push || input.proactive ? '' : text.trim(),
          previous: this.dialogue.record.messages.slice(-4),
          proactive: !!input.proactive,
        }
        if (!this.turnTextOnly && !this.readingStopped) {
          if (this.acceptsChunks) this.natural?.wake()
          if (this.media?.status?.() === 'idle' && this.natural?.status?.() === 'melo')
            this.media.request({ op: 'warm' }).catch(() => {})
        }
        const pipe = this.streaming
          ? new VoiceStream({
              model,
              speaker,
              signal,
              send: this.send.bind(this),
              media: this.media,
              natural: this.acceptsChunks ? this.natural : undefined,
              stats: this.stats,
              synthesized,
              turn: stream_id,
              context,
              onCaption: (packet) => this.send('reply-text', packet),
              playback: this.playback,
            })
          : null
        this.voiceStream = pipe
        if (this.turnTextOnly || this.readingStopped) pipe?.stopReading()
        if (pipe) this.send('force-new-message')
        if (!input.push) deadline = watchTurn(ctl)
        const tracked = this.streaming && !input.push && !input.proactive && localReply == null
        if (tracked) this.send('task-progress', {
          stream_id, request_id: requestId, stage: 'start', history_uid: this.dialogue.record.uid,
        })
        let toolCount = 0
        let previous
        const progress = (stage, info) => {
          if (signal.aborted || ticket !== this.generation) return
          deadline?.progress(stage)
          // An assistant step may end without punctuation, followed by minutes of tool work.
          if (stage === 'tool' && info?.count > toolCount) {
            toolCount = info.count
            pipe?.flushStep()
          }
          if (!tracked || !['model', 'tool', 'approval'].includes(stage)) return
          const frame = {
            stage,
            count: counter(info?.count),
            pending: counter(info?.pending),
            errors: counter(info?.errors),
            category: categories.has(info?.category) ? info.category : 'other',
          }
          // Keep watchdog heartbeats private. Only changed public state is progress.
          if (previous && Object.keys(frame).every((key) => previous[key] === frame[key])) return
          previous = frame
          this.send('task-progress', { stream_id, ...frame })
        }
        const answer = input.push
          ? text
          : localReply ??
            await this.dialogue.request(
              input.followupQuestion
                ? `你按约定问我「${input.followupQuestion}」\n我的回答是「${text.trim()}」`
                : text.trim(),
              signal,
              pipe?.feed.bind(pipe),
              selection,
              this.character.name,
              {
                fromPet: this.streaming === true && !input.proactive,
                onProgress: progress,
                onConsent: ({ application, input }) => {
                  this.stats.computerApps += application
                  this.stats.computerInput += input
                },
              },
            )
        deadline?.stop()
        signal.throwIfAborted()
        if (typeof answer !== 'string' || !answer.trim()) throw new Error('EMPTY_ANSWER')
        const reply = presentation(answer, model)
        if (!reply.text) throw new Error('EMPTY_ANSWER')
        if (!input.push) {
          this.stats.turns++
          const inputId = this.dialogue.remember(text, reply.text, speaker, {
            followup: !!input.followupQuestion,
            timestamp: submitted,
            speakerInfo,
            kind: input.proactive ? 'proactive' : match ? 'voice' : 'text',
          })
          const outcome = previous?.pending || previous?.stage === 'approval'
            ? 'unknown' : previous?.errors ? 'tool-error' : 'completed'
          this.currentTask?.finish(outcome, inputId)
          this.currentTask = undefined
          this.send('history-saved', { history_uid: this.dialogue.record.uid })
          if (preview) this.send('plan-preview', { history_uid: this.dialogue.record.uid, ...preview })
        } else this.stats.pushes++
        this.generated = true
        if (tracked) this.send('task-progress', { stream_id, stage: 'done' })
        let duration
        if (pipe) {
          duration = await pipe.finish(answer)
        } else {
          this.send('force-new-message')
          this.send('full-text', { text: reply.text })
          let payload = { audio: null, volumes: [], slice_length: 20 }
          const spoken = speech(reply.text)
          if (spoken) {
            try {
              const started = performance.now()
              payload = await this.media.request({ op: 'tts', text: spoken }, signal)
              if (payload.audio) synthesized(started)
              this.stats.synth++
            } catch {
              signal.throwIfAborted()
              this.stats.errors++
              this.send('error', { message: '本地语音不可用，已切换为字幕' })
            }
          }
          signal.throwIfAborted()
          this.send('audio', {
            ...payload,
            display_text: { ...speaker, text: reply.text },
            actions: replyActions(answer, model, context),
          })
          duration = payload.volumes.length * payload.slice_length
        }
        this.send('backend-synth-complete', { stream_id })
        if (this.readingStopped) return
        this.ackTimer = setTimeout(() => this.end(), Math.max(10000, duration / 0.8 + 10000))
        awaiting = true
      } catch (err) {
        if (ticket === this.generation) {
          this.currentTask?.finish(taskOutcome(signal.reason || err))
          this.currentTask = undefined
          if (!signal.aborted) ctl.abort(err)
          if (this.streaming) this.send('stream-reset', { stream_id, reason: taskOutcome(signal.reason || err) })
          throw signal.reason || err
        }
      } finally {
        deadline?.stop()
        this.controller = undefined
        this.voiceStream = undefined
        this.playback = undefined
        this.busy = false
        if (!awaiting && ticket === this.generation) this.end(this.readingStopped ? 'stopped' : 'unconfirmed')
      }
    })
  }
}
