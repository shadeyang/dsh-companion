const key = 'companion.reading';
const defaults = { textOnly: false, until: 0, volume: 100, speed: 1 };
type Preferences = typeof defaults;

function load(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return {
      textOnly: saved.textOnly === true,
      until: Number.isSafeInteger(saved.until) && saved.until > Date.now() ? saved.until : 0,
      volume: [20, 40, 60, 80, 100].includes(saved.volume) ? saved.volume : 100,
      speed: [0.8, 0.9, 1, 1.1, 1.2].includes(saved.speed) ? saved.speed : 1,
    };
  } catch {
    return defaults;
  }
}

export let reading = load();
export const silent = () => reading.textOnly || reading.until > Date.now();

export function updateReading(action: string, value = 0) {
  const next = { ...reading };
  if (action === 'textOnly') next.textOnly = !reading.textOnly;
  if (action === 'volume' && [20, 40, 60, 80, 100].includes(value)) next.volume = value;
  if (action === 'speed' && [0.8, 0.9, 1, 1.1, 1.2].includes(value)) next.speed = value;
  if (action === 'mute') {
    next.until = value === -1 ? new Date().setHours(24, 0, 0, 0)
      : value ? Date.now() + value * 60000 : 0;
  }
  localStorage.setItem(key, JSON.stringify(next));
  reading = next;
}

export const stopReading = () => window.dispatchEvent(new Event('stop-reading'));

// Wait for the matching turn to be painted. Hidden or clipped messages are not receipts.
export async function replyVisible(id: string) {
  await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  if (document.hidden) return false;
  const elements = document.querySelectorAll<HTMLElement>('[data-reading-id]');
  for (const el of Array.from(elements)) {
    if (el.dataset.readingId !== id || !el.innerText.trim() || el.innerText.trim() === '…') continue;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const rect = el.getBoundingClientRect();
    const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
    const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
    if (el.contains(document.elementFromPoint(x, y))) {
      return !!(await window.electron?.ipcRenderer.invoke('reading-visible'));
    }
  }
  return false;
}
