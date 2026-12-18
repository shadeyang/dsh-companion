// Store presentation preferences only. The server supplies model assets and emotion maps.
type Point = { x: number; y: number }
type ModelPrefs = {
  scale?: number
  position?: Point
  pointerInteractive?: boolean
  scrollToResize?: boolean
}
const key = (name?: string) => 'companion.model.' + (name || 'mianyin')
export function readPosition(obj?: Point, limit = 4): Point | undefined {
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
export function modelPrefs(name?: string): ModelPrefs {
  try {
    const data = JSON.parse(localStorage.getItem(key(name)) || '{}')
    const saved: ModelPrefs = {}
    if (typeof data.pointerInteractive === 'boolean')
      saved.pointerInteractive = data.pointerInteractive
    if (typeof data.scrollToResize === 'boolean') saved.scrollToResize = data.scrollToResize
    if (Number.isFinite(data.scale) && data.scale >= 0.1 && data.scale <= 5)
      saved.scale = data.scale
    saved.position = readPosition(data.position)
    return saved
  } catch {
    return {}
  }
}
export function saveModel(name: string | undefined, update: ModelPrefs) {
  if (!name) return
  try {
    localStorage.setItem(key(name), JSON.stringify({ ...modelPrefs(name), ...update }))
  } catch {
    console.warn('Cannot save Live2D preferences')
  }
}
type DialogPosition = Point & { width: number; height: number }
export type DialogSettings = { visible: boolean; position?: DialogPosition }

// Keep the saved viewport until the user actually moves the dialog. The first
// render can be at the temporary window size, before pet mode fills the screen.
export function readDialog(component: string): DialogSettings {
  const native = (window.api as any)?.petDialogSettings?.()
  if (typeof native?.visible === 'boolean') return native
  const dialog: DialogSettings = { visible: true }
  try {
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
  ;(window.api as any)?.petDialogSettings?.(settings)
  try {
    localStorage.setItem('companion.dialog', String(settings.visible))
    if (settings.position)
      localStorage.setItem('companion.position.' + component, JSON.stringify(settings.position))
  } catch {}
}
