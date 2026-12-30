import { guestSession } from './speakers.mjs'
import { workspace } from './workspace.mjs'
import { request } from 'node:http'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'

// Only a missing host before connection permits a local turn. Never replay a submitted request.
export async function desktop(run, body, signal = AbortSignal.timeout(5000), onText, onProgress) {
  signal.throwIfAborted()
  let host
  try {
    host = JSON.parse(readFileSync(join(run, 'desktop-host.json'), 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
  if (body.op === 'ask' && body.selection && !host.speakerAccess) throw Error('ACCESS_UNAVAILABLE')
  if (body.op === 'ask' && guestSession(body.id) && !host.speakerScopes)
    throw Error('SPEAKER_UPDATE')
  if (
    (body.op === 'ask' && body.selection && host.version !== 2) ||
    host.status !== 'ready' ||
    host.cwd !== workspace(run) ||
    dirname(host.socket) !== run ||
    !/^[0-9a-f]{64}$/.test(host.access)
  )
    throw new Error('HOST_UNAVAILABLE')
  return new Promise((resolve, reject) => {
    let connected = false
    const req = request(
      {
        socketPath: host.socket,
        method: 'POST',
        path: '/',
        agent: false,
        headers: { authorization: 'Bearer ' + host.access, 'content-type': 'application/json' },
        signal,
      },
      async (res) => {
        try {
          let data = ''
          let value
          const streaming = res.headers['content-type'] === 'application/x-ndjson'
          for await (const part of res.setEncoding('utf8')) {
            data += part
            if (!streaming) continue
            let end
            while ((end = data.indexOf('\n')) >= 0) {
              const frame = JSON.parse(data.slice(0, end))
              data = data.slice(end + 1)
              if (value) throw Error('INVALID_STREAM')
              if (typeof frame.delta === 'string') onText?.(frame.delta)
              else if (['model', 'tool', 'approval'].includes(frame.activity))
                onProgress?.(frame.activity, frame.info)
              else value = frame
            }
          }
          if (!streaming) value = JSON.parse(data)
          if (!value || (streaming && data.length)) throw Error('INCOMPLETE_STREAM')
          if (res.statusCode !== 200 || value.error) throw new Error(value.error || 'HOST_ERROR')
          resolve(value)
        } catch (e) {
          reject(e instanceof SyntaxError ? Error('INVALID_STREAM') : e)
        }
      },
    )
    req.on('socket', (socket) =>
      socket.once('connect', () => {
        connected = true
      }),
    )
    req.once('error', (e) => {
      if (!connected && ['ENOENT', 'ECONNREFUSED'].includes(e.code)) return resolve(null)
      reject(e)
    })
    req.end(JSON.stringify(body))
  })
}
