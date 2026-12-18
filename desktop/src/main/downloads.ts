import { app, BrowserWindow, shell } from 'electron';
import { join } from 'node:path';
import { settings, saveSettings, checkRelease } from '../../../portable/channel.mjs';
import { setCompanionLayer } from './window-layer';
import { showPrompt } from './prompt';

let session: Promise<void> | undefined;
let window: BrowserWindow | undefined;
export function openDownloads(root: string, payload: string) {
  if (session) {
    window?.show();
    return session;
  }
  session = new Promise<void>((resolve) => {
    const win = (window = new BrowserWindow({
      width: 458,
      height: 425,
      show: false,
      resizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      backgroundColor: '#24262b',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    }));
    setCompanionLayer(win, 'panel');
    win.once('closed', () => {
      session = undefined;
      window = undefined;
      resolve();
    });
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(({ url }) => {
      const link = new URL(url);
      if (link.protocol === 'companion:' && link.hostname === 'cancel')
        setImmediate(() => win.close());
      if (link.protocol === 'companion:' && link.hostname === 'save') {
        try {
          saveSettings(root, {
            repository: link.searchParams.get('repo') || '',
            mirror: link.searchParams.get('mirror') || '',
          });
          setImmediate(() => win.close());
        } catch (e) {
          void win.webContents.executeJavaScript(
            "document.getElementById('error').textContent=" + JSON.stringify(e.message),
          );
        }
      }
      return { action: 'deny' };
    });
    void win
      .loadFile(join(payload, 'downloads.html'))
      .then(async () => {
        if (win.isDestroyed()) return;
        await win.webContents.executeJavaScript(`(()=>{
        const values=${JSON.stringify(settings(root, payload))},id=x=>document.getElementById(x);
        for(const n of ['repository','mirror'])id(n).value=values[n];
        id('cancel').onclick=()=>window.open('companion://cancel');
        id('save').onclick=()=>window.open('companion://save?'+new URLSearchParams({repo:id('repository').value,mirror:id('mirror').value}));
        document.onkeydown=e=>{if(e.key==='Escape')id('cancel').click();if(e.key==='Enter')id('save').click()};
      })()`);
        if (!win.isDestroyed()) win.show();
      })
      .catch(() => {
        if (!win.isDestroyed()) win.close();
      });
  });
  return session;
}
export async function releaseCheck(root: string, payload: string) {
  const { repository } = settings(root, payload);
  if (!repository) return openDownloads(root, payload);
  try {
    const info = await checkRelease(repository, app.getVersion());
    const { response } = await showPrompt({
      message: info.newer ? '发现新版 ' + info.version : '已是最新正式版',
      detail: repository + ' · 当前版本 ' + app.getVersion(),
      buttons: info.newer ? ['查看发布页', '稍后'] : ['好'],
      cancelId: info.newer ? 1 : 0,
    });
    if (info.newer && response === 0) await shell.openExternal(info.url);
  } catch {
    await showPrompt({
      message: '暂时无法检查更新',
      detail: '请确认网络可用且 ' + repository + ' 已有公开的正式 Release。',
      buttons: ['好'],
    });
  }
}
