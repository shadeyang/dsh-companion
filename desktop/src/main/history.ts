import { BrowserWindow } from 'electron';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { setCompanionLayer } from './window-layer';
import { conversations } from '../../../portable/conversations.mjs';

let panel: BrowserWindow | undefined;

export async function openHistory() {
  if (panel && !panel.isDestroyed()) {
    if (panel.isMinimized()) panel.restore();
    panel.show();
    panel.focus();
    return;
  }
  const win = (panel = new BrowserWindow({
    title: '对话历史',
    width: 938,
    height: 655,
    minWidth: 740,
    minHeight: 475,
    show: false,
    skipTaskbar: true,
    fullscreenable: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  }));
  setCompanionLayer(win, 'panel');
  const page = win.webContents;
  let loading = false;
  async function load(archived = false) {
    if (loading || win.isDestroyed()) return;
    loading = true;
    try {
      const payload = await conversations(
        process.env.COMPANION_ROOT!,
        join(homedir(), '.dsh/sessions'),
        archived,
      ).catch(() => ({ rows: [], skipped: -1 }));
      if (!win.isDestroyed())
        await page.executeJavaScript('window.receive(' + JSON.stringify(payload) + ')');
    } catch {
      if (!win.isDestroyed()) win.close();
    } finally {
      loading = false;
    }
  }
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (url === 'companion://history/active' || url === 'companion://history/archived')
      void load(url.endsWith('/archived'));
  });
  win.on('closed', () => {
    if (panel === win) panel = undefined;
  });
  try {
    await win.loadFile(join(process.resourcesPath, 'companion/history.html'));
    if (!win.isDestroyed()) {
      win.show();
      await load();
    }
  } catch {
    if (!win.isDestroyed()) win.close();
  }
}
