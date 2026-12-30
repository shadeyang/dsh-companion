// Store presentation preferences only. The server supplies model assets and emotion maps.
let displayId = typeof window !== 'undefined' ? (window.api as any)?.petDisplay?.() : undefined
if (typeof window !== 'undefined') {
  window.electron?.ipcRenderer.on('pet-desktop', (_, id: number, reset: boolean) => {
    displayId = id
    window.dispatchEvent(new CustomEvent('pet-desktop', { detail: reset }))
  })
}

type Point = { x: number; y: number }
type ModelPrefs = {
  scale?: number
  position?: Point
  pointerInteractive?: boolean
  scrollToResize?: boolean
}
const key = (name?: string) => 'companion.model.' + (name || 'mianyin')
export function readPosition(obj?: Point, limit = 16): Point | undefined {
  if (
    !obj ||
    !Number.isFinite(obj.x) ||
    !Number.isFinite(obj.y) ||
    Math.abs(obj.x) > limit ||
    Math.abs(obj.y) > limit
  )
    return undefined
  return { x: obj.x, y: obj.y }
}
const positionKey = (name?: string) => key(name) + '.display.' + displayId
export function modelPrefs(name?: string): ModelPrefs {
  try {
    const data = JSON.parse(localStorage.getItem(key(name)) || '{}')
    const saved: ModelPrefs = {}
    if (typeof data.pointerInteractive === 'boolean')
      saved.pointerInteractive = data.pointerInteractive
    if (typeof data.scrollToResize === 'boolean') saved.scrollToResize = data.scrollToResize
    if (Number.isFinite(data.scale) && data.scale >= 0.1 && data.scale <= 5)
      saved.scale = data.scale
    saved.position = readPosition(JSON.parse(localStorage.getItem(positionKey(name)) || 'null')) ??
      readPosition(data.position)
    return saved
  } catch {
    return {}
  }
}
export function saveModel(name: string | undefined, update: ModelPrefs) {
  if (!name) return
  try {
    // Migrate the old single position on the first save, only for the active display.
    const { position, ...common } = { ...modelPrefs(name), ...update }
    if (position) localStorage.setItem(positionKey(name), JSON.stringify(position))
    else localStorage.removeItem(positionKey(name))
    localStorage.setItem(key(name), JSON.stringify(common))
  } catch {
    console.warn('Cannot save Live2D preferences')
  }
}
type DialogPosition = Point & { width: number; height: number }
export type DialogSettings = { visible: boolean; auto?: boolean; position?: DialogPosition }

// Keep the saved viewport until the user actually moves the dialog. The first
// render can be at the temporary window size, before pet mode fills the screen.
export function readDialog(component: string): DialogSettings {
  const native = (window.api as any)?.petDialogSettings?.()
  if (typeof native?.visible === 'boolean') return native
  const dialog: DialogSettings = { visible: true }
  try {
    if (localStorage.getItem('companion.dialog.auto') === 'true') dialog.auto = true
    dialog.visible = localStorage.getItem('companion.dialog') !== 'false'
    const data = JSON.parse(localStorage.getItem('companion.position.' + component) || 'null')
    if (
      data &&
      [data.x, data.y, data.width, data.height].every(Number.isSafeInteger) &&
      data.width > 0 &&
      data.height > 0 &&
      Math.abs(data.x) <= data.width &&
      Math.abs(data.y) <= data.height
    )
      dialog.position = data
  } catch {}
  return dialog
}

export function saveDialog(component: string, settings: DialogSettings) {
  ;(window.api as any)?.petDialogSettings?.(settings, displayId)
  try {
    localStorage.setItem('companion.dialog', String(settings.visible))
    localStorage.setItem('companion.dialog.auto', String(!!settings.auto))
    if (settings.position)
      localStorage.setItem('companion.position.' + component, JSON.stringify(settings.position))
  } catch {}
}
