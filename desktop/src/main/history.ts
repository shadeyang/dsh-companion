import { BrowserWindow, clipboard, dialog } from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { setCompanionLayer } from './window-layer';
import { attachHistory } from '../../../portable/history-panel.mjs';

let panel: BrowserWindow | undefined;

let notify: ((uid: string) => Promise<void>) | undefined;

export function historySaved(uid: string) {
  if (panel && !panel.isDestroyed()) void notify?.(uid);
}

export async function openHistory(target?: { uid: string; inputId: string }) {
  if (panel && !panel.isDestroyed()) {
    if (panel.isMinimized()) panel.restore();
    panel.show();
    panel.focus();
    if (target) panel.webContents.send('history-locate', target);
    return;
  }
  const resources = join(process.resourcesPath, 'companion');
  const win = (panel = new BrowserWindow({
    title: '对话历史',
    width: 938,
    height: 655,
    minWidth: 740,
    minHeight: 475,
    show: false,
    skipTaskbar: true,
    fullscreenable: false,
    webPreferences: {
      preload: join(resources, 'history-preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  }));
  setCompanionLayer(win, 'panel');
  const page = win.webContents;
  notify = attachHistory(
    page, process.env.COMPANION_ROOT!, join(homedir(), '.dsh/sessions'),
    async (id: string, text: string) => {
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: id === 'greetings' ? '导出主动问候为 Markdown' : '导出整段会话为 Markdown',
        defaultPath: id === 'greetings' ? '主动问候.md' : `对话-${id.slice(-8)}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (canceled || !filePath) return false;
      await writeFile(filePath, text, { mode: 0o600 });
      return true;
    },
    (text: string) => clipboard.writeText(text),
  );
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', (event) => event.preventDefault());
  win.on('closed', () => {
    if (panel === win) {
      panel = undefined;
      notify = undefined;
    }
  });
  try {
    await win.loadFile(join(resources, 'history.html'));
    if (win.isDestroyed()) return;
    if (target) page.send('history-locate', target);
    win.show();
  } catch {
    if (!win.isDestroyed()) win.close();
  }
}
