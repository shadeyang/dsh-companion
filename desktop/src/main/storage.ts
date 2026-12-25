import { BrowserWindow, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inventory, moveResources, setOmitted } from '../../../portable/storage.mjs';
import { list, restore as restoreTrashed } from '../../../portable/trash.mjs';
import { setCompanionLayer } from './window-layer';

let panel: BrowserWindow | undefined;
export async function openStorage(
  root: string,
  payload: string,
  options: {
    available: () => boolean;
    lock: (value: boolean) => void;
    download: () => void;
  },
) {
  if (panel && !panel.isDestroyed()) {
    panel.show();
    return;
  }
  const window = (panel = new BrowserWindow({
    width: 510,
    height: 554,
    minWidth: 430,
    minHeight: 440,
    show: false,
    skipTaskbar: true,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#212328',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  }));
  setCompanionLayer(window, 'panel');
  const file = join(payload, 'storage.html');
  const page = window.webContents;
  let rows: Awaited<ReturnType<typeof inventory>> = [];
  let trashed: { id: string; label: string; stamp: number }[] = [];
  let pending = false;
  const refresh = async (message = '') => {
    try {
      rows = await inventory(root, payload);
      trashed = list(root)
        .filter((entry) => entry.kind === 'resource')
        .map((entry) => ({ id: entry.id, label: entry.label, stamp: entry.stamp }));
    } catch {
      rows = [];
      message = '无法确认资源目录或占用情况，请稍后重试。';
    }
    if (!window.isDestroyed())
      await page.executeJavaScript(
        'window.showResources(' +
          JSON.stringify(rows) +
          ',' +
          JSON.stringify(message) +
          ',' +
          JSON.stringify(trashed) +
          ')',
      );
  };
  const act = async (url: URL) => {
    if (!options.available()) return refresh('资源正在更新，请稍后再试。');
    options.lock(true);
    let notice = '',
      restore = false;
    try {
      const ids = JSON.parse(url.searchParams.get('ids') || '[]');
      if (url.hostname === 'recover') {
        if (!Array.isArray(ids) || ids.length !== 1) throw Error();
        const entry = await restoreTrashed(root, ids[0]);
        const tracked = entry.meta?.id;
        if (tracked && ['asr', 'tts'].includes(tracked)) setOmitted(root, tracked, false);
        notice = '已从废纸篓恢复 ' + entry.label + '。';
      } else if (url.hostname === 'restore') {
        if (
          !Array.isArray(ids) ||
          ids.length !== 1 ||
          !rows.some((row) => row.id === ids[0] && row.restore)
        )
          throw Error();
        setOmitted(root, ids[0], false);
        restore = true;
      } else if (url.hostname === 'remove') {
        const r = await fetch('http://127.0.0.1:12493/health', {
          headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
          signal: AbortSignal.timeout(3000),
        });
        const state = await r.json();
        if (
          !r.ok ||
          state.busy !== false ||
          BrowserWindow.getAllWindows().some((w) =>
            w.webContents.getURL().endsWith('/speaker.html'),
          )
        ) {
          notice = '请等播报和语音输入结束、关闭声纹登记后再试。';
        } else {
          const moved = await moveResources(root, payload, ids, rows, (path: string) =>
            shell.trashItem(path),
          );
          notice = '已将 ' + moved.length + ' 项移入废纸篓，可在回收站恢复。清倒废纸篓后会释放空间。';
        }
      }
    } catch (error) {
      notice = error.message?.startsWith('已移入废纸篓')
        ? error.message
        : '当前无法清理，请检查资源状态或稍后重试。';
    } finally {
      options.lock(false);
    }
    if (restore) {
      if (!window.isDestroyed()) window.close();
      options.download();
    } else await refresh(notice);
  };
  window.once('closed', () => {
    if (panel === window) panel = undefined;
  });
  page.on('will-navigate', (e) => e.preventDefault());
  page.setWindowOpenHandler(({ url }) => {
    if (
      !pending &&
      page.getURL() === pathToFileURL(file).href &&
      /^companion:\/\/(remove|restore|recover)\?/.test(url)
    ) {
      pending = true;
      setImmediate(
        () =>
          void act(new URL(url))
            .catch(() => {})
            .finally(() => {
              pending = false;
            }),
      );
    }
    return { action: 'deny' };
  });
  try {
    await window.loadFile(file);
    await refresh();
    if (!window.isDestroyed()) window.show();
  } catch {
    if (!window.isDestroyed()) window.close();
  }
}
