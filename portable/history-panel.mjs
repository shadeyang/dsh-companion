import { watchFile, unwatchFile } from 'node:fs'
import { HistoryIndex } from './conversations.mjs'

// Serialize disk reads with save notifications so an older scan cannot
// overwrite a just-saved turn. A save dialog must never hold up the queue.
export function attachHistory(page, root, sessions, saveMarkdown, writeText) {
  const index = new HistoryIndex(root, sessions)
  let pending = Promise.resolve()
  function enqueue(task) {
    const result = pending.then(task)
    pending = result.catch(() => {})
    return result
  }
  page.ipc.handle('history-list', (_, options) =>
    enqueue(async () => {
      const archived = options.archived === true
      if (index.archived !== archived || options.reload) await index.load(archived)
      return index.list(options)
    }),
  )
  page.ipc.handle('history-body', (_, options) => enqueue(() => index.body(options)))
  page.ipc.handle('history-copy', (_, options) =>
    enqueue(async () => {
      const text = index.copy(options)
      if (!text) throw Error('HISTORY_EMPTY')
      await writeText(text)
      return true
    }),
  )
  page.ipc.handle('history-markdown', async (_, options) => {
    const text = await enqueue(() => index.markdown(options))
    return saveMarkdown(options.id, text)
  })
  const notify = (uid) =>
    enqueue(async () => {
      if ((await index.saved(uid)) && !page.isDestroyed()) page.send('history-changed')
    })
  // Push deliveries have no dialogue save event. Watch only while this window exists.
  const changed = () => notify('greetings')
  watchFile(index.greetingsPath, { interval: 1500, persistent: false }, changed)
  page.once('destroyed', () => unwatchFile(index.greetingsPath, changed))
  return notify
}
