import { app, BrowserWindow, dialog, shell } from 'electron';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import {
  prepareCharacters,
  ensureBackground,
  installCharacter,
  rememberActive,
} from '../../../portable/characters.mjs';
import { openStorage } from './storage';
import { openCharacters, refreshCharacters } from './characters';
import { omitted, setOmitted } from '../../../portable/storage.mjs';
import { openDownloads, releaseCheck } from './downloads';
import { service } from '../../../portable/host.mjs';
import { syncResources } from '../../../portable/resources.mjs';
import { ensureNatural } from '../../../portable/natural.mjs';
import {
  available,
  selectedVoice,
  naturalPath,
  ready as voiceReady,
  saveVoice,
} from '../../../plugin/natural-settings.mjs';
import { setManager } from './management';
import { setCompanionLayer } from './window-layer';

type View = { title: string; detail: string; value?: number; done?: boolean; retry?: boolean };
const payload = join(process.resourcesPath, 'companion');
// The character window renders the selected model itself. It loads the preview
// bundle from the app and the Cubism core that the pet window uses.
const previewPaths = () => ({
  bundle: app.isPackaged
    ? join(process.resourcesPath, 'app.asar', 'out', 'preview', 'preview.js')
    : join(__dirname, '..', 'preview', 'preview.js'),
  core: app.isPackaged
    ? join(
        process.resourcesPath,
        'app.asar.unpacked',
        'out',
        'renderer',
        'libs',
        'live2dcubismcore.js',
      )
    : join(__dirname, '..', 'renderer', 'libs', 'live2dcubismcore.js'),
});
const home = app.getPath('home');
export const portableRoot = join(home, '.dsh-companion');
const offline = join(dirname(dirname(dirname(process.resourcesPath))), 'DSH-Voice');
const assets = { root: portableRoot, payload, offline: join(dirname(offline), 'DSH-Assets') };
const candidates = ['/Applications', join(home, 'Applications')].map((dir) =>
  join(dir, 'DeepSeek Harness.app'),
);
const cliRelative = 'Contents/Resources/runtime/cli/bin/dsh';
let serviceHost: ReturnType<typeof service>;
let panel: BrowserWindow;
let task: AbortController;
let hidden = false;
let closing = false;
let ready = false;
let last: View;
let timer: NodeJS.Timeout;
let retryAction = () => void update(true);
let starting = true;
let storageBusy = false;
const progress = ({ label, action, detail, value }) =>
  present({ title: action + ' · ' + label, detail, value });

function render() {
  if (!ready || !panel || panel.isDestroyed() || !last) return;
  void panel.webContents
    .executeJavaScript(
      `(()=>{
    const v=${JSON.stringify(last)}, get=id=>document.getElementById(id),bar=document.querySelector('progress');
    get('title').textContent=v.title;get('detail').textContent=v.detail;
    get('number').textContent=v.value==null?'':Math.floor(v.value*100)+'%';
    if(v.value==null)bar.removeAttribute('value');else bar.value=v.value;
    bar.hidden=!!v.done && v.value==null;
    bar.style.display=bar.hidden?'none':'block';
    get('hide').hidden=${starting};get('stop').hidden=!!v.done;get('retry').hidden=!v.retry;
    get('hide').textContent=v.done?'关闭':'转入后台';
    get('hint').textContent=${starting}?'首次启动正在准备角色':v.done?'可在状态栏再次检查':'可继续使用文字对话';
  })()`,
    )
    .catch(() => {});
}
function present(view: View) {
  last = view;
  if (hidden || closing) return;
  if (!panel || panel.isDestroyed()) {
    ready = false;
    const win = (panel = new BrowserWindow({
      width: 400,
      height: 216,
      frame: false,
      transparent: true,
      show: false,
      resizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    }));
    setCompanionLayer(win, 'panel');
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url === 'companion://stop' || url === 'companion://stop/') task?.abort();
      if (url === 'companion://hide' || url === 'companion://hide/') {
        hidden = true;
        win.hide();
      }
      if ((url === 'companion://retry' || url === 'companion://retry/') && !task) retryAction();
      return { action: 'deny' };
    });
    win.on('closed', () => {
      hidden = true;
      ready = false;
    });
    win
      .loadFile(join(payload, 'progress.html'))
      .then(() => {
        if (!win.isDestroyed()) {
          ready = true;
          render();
          if (!hidden) win.showInactive();
        }
      })
      .catch(() => {});
  } else {
    render();
    if (ready && !panel.isVisible()) panel.showInactive();
  }
}
async function update(manual = false) {
  if (closing || storageBusy) return;
  hidden = false;
  if (task) {
    present(last || { title: '正在检查', detail: '正在查询可用版本' });
    return;
  }
  clearTimeout(timer);
  const controller = (task = new AbortController());
  let shown = false;
  const display = (v: View) => {
    shown = true;
    present(v);
  };
  if (manual) display({ title: '正在检查', detail: '正在核对本地语音资源' });
  try {
    retryAction = () => void update(true);
    const report = await syncResources({
      root: portableRoot,
      payload,
      offline,
      manual,
      signal: controller.signal,
      progress: ({ label, action, value, detail }) =>
        display({ title: action + ' · ' + label, detail, value }),
    });
    if (selectedVoice(portableRoot) !== 'melo') {
      try {
        const installed = await ensureNatural({
          root: portableRoot,
          payload,
          manual,
          signal: controller.signal,
          progress: ({ label, action, value, detail }) =>
            display({ title: action + ' · ' + label, detail, value }),
        });
        if (installed) report.changed.push('Qwen3-TTS');
      } catch (error) {
        controller.signal.throwIfAborted();
        hidden = false;
        display({
          title: '自然语音暂不可用',
          detail:
            error.message === 'DISK_SPACE'
              ? '空间不足，请预留约 3 GB。当前可使用轻量语音。'
              : '已保留轻量语音。请检查网络后重试，已下载的内容可继续使用。',
          retry: true,
          done: true,
        });
        return;
      }
    }
    const failed = report.failed;
    if (failed.length) {
      hidden = false;
      display({
        title: '部分语音资源未更新',
        detail:
          failed.map((f) => f.label + (f.retained ? '保留原版本' : '暂时不可用')).join('，') +
          '。请检查网络或磁盘空间后重试。',
        retry: true,
        done: true,
      });
    } else if (report.warnings.length && manual) {
      display({
        title: '本地资源可用',
        detail: '暂时无法核实 ' + report.warnings.join('、') + ' 的网上版本，稍后可再次检查。',
        retry: true,
        done: true,
      });
    } else if (shown || (panel && !panel.isDestroyed() && panel.isVisible())) {
      display({
        title: report.changed.length ? '语音资源已就绪' : '语音资源已是最新版本',
        detail: report.changed.length
          ? report.changed.join('、') + ' 已通过本机试运行。'
          : '已检查保留的语音资源。',
        value: 1,
        done: true,
      });
      timer = setTimeout(
        () => {
          if (panel && !panel.isDestroyed()) panel.close();
        },
        manual ? 4000 : 2400,
      );
    }
  } catch {
    if (!closing)
      display({
        title: controller.signal.aborted ? '已暂停更新' : '资源检查未完成',
        detail: '现有资源仍可使用。可在状态栏重试，已下载的部分会保留。',
        retry: true,
        done: true,
      });
  } finally {
    task = undefined;
    // Keep the final view until the asynchronous window load completes.
  }
}

export async function startPortable() {
  app.on('before-quit', () => {
    closing = true;
    task?.abort();
    clearTimeout(timer);
    void serviceHost?.close();
  });
  while (!closing) {
    const dsh = candidates.find((dir) => existsSync(join(dir, cliRelative))) || candidates[0];
    serviceHost = service({ home, root: portableRoot, payload, cli: join(dsh, cliRelative) });
    try {
      const initialized = existsSync(join(home, '.dsh/profiles/desktop/package.json'));
      if (!existsSync(join(dsh, cliRelative)) || !initialized)
        throw Error('请先安装并打开 DeepSeek Harness，完成登录和模型配置。');
      hidden = false;
      task = new AbortController();
      clearTimeout(timer);
      const retained = await prepareCharacters({ ...assets, signal: task.signal, progress });
      if (closing) return false;
      process.env.COMPANION_KEY = await serviceHost.command('server');
      starting = false;
      task = undefined;
      if (panel && !panel.isDestroyed()) panel.hide();
      if (retained.length)
        present({
          title: '部分角色未能更新',
          detail: retained.join('、') + ' · 可在角色资源菜单重试',
          done: true,
        });
      setManager(
        (op) => serviceHost.command(op),
        () => void update(true),
        dsh,
        resourceItems,
      );
      void update();
      void ensureBackground(assets).catch(() => console.warn('窗口背景未就绪，下次启动重试'));
      return true;
    } catch (error) {
      task = undefined;
      if (closing) return false;
      if (panel && !panel.isDestroyed()) panel.hide();
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        message: 'DSH Companion 暂时无法启动',
        detail:
          error.name === 'AbortError'
            ? '角色下载已暂停。重试将复用已通过校验的文件。'
            : error.message,
        buttons: ['重试', '打开 DeepSeek Harness', '退出', '下载设置…'],
        cancelId: 2,
      });
      if (response === 2) {
        app.quit();
        return false;
      }
      if (response === 1) await shell.openPath(dsh);
      if (response === 3) await openDownloads(portableRoot, payload);
    }
  }
  return false;
}

function resourceItems(): Electron.MenuItemConstructorOptions[] {
  const voice = selectedVoice(portableRoot);
  const voices: Electron.MenuItemConstructorOptions[] = [
    ['serena', 'Serena · 温柔自然'],
    ['vivian', 'Vivian · 清晰明快'],
    ['melo', 'MeloTTS · 轻量'],
  ].map(([id, label]) => ({
    label,
    type: 'radio',
    checked: voice === id,
    enabled: id === 'melo' || available,
    click: () => {
      if (storageBusy || task) return;
      const restore = id === 'melo' && omitted(portableRoot, 'tts');
      if (restore) setOmitted(portableRoot, 'tts', false);
      saveVoice(portableRoot, id);
      if (restore) void update();
      if (id !== 'melo' && !voiceReady(naturalPath(portableRoot, payload))) void update();
    },
  }));
  voices.push(
    { type: 'separator' },
    {
      label: available
        ? '自然语音在本机合成，首次下载约 1.83 GB'
        : '自然语音需要 macOS 15 或更高版本',
      enabled: false,
    },
  );
  return [
    { id: 'pet-voice', label: '播报音色', submenu: voices },
    { id: 'pet-character', label: '角色管理…', click: () => void openCharacterManager() },
    {
      label: '存储管理…',
      click: () =>
        void openStorage(portableRoot, payload, {
          available: () => !task && !storageBusy && !closing,
          lock: (value) => {
            storageBusy = value;
          },
          download: () => void update(),
        }),
    },
    { label: '下载与更新设置…', click: () => void openDownloads(portableRoot, payload) },
    { label: '检查应用更新…', click: () => void releaseCheck(portableRoot, payload) },
  ];
}
function switchRole(name: string) {
  // The plugin records the active character when it configures the session,
  // which only happens on the next turn. Write it here as well so the
  // character window does not show the previous character as in use.
  rememberActive(portableRoot, name);
  for (const win of BrowserWindow.getAllWindows()) {
    if (
      win.isDestroyed() ||
      !win.webContents.getURL().split(/[?#]/)[0].endsWith('/renderer/index.html')
    )
      continue;
    win.webContents.send('switch-character', name + '.yaml');
  }
  refreshCharacters();
}
function openCharacterManager() {
  void openCharacters(portableRoot, payload, {
    available: () => !task && !storageBusy && !closing,
    install: (name) => chooseRole(name),
    switchTo: (name) => switchRole(name),
    preview: previewPaths(),
  });
}
async function chooseRole(name: string): Promise<{ ok: boolean; error?: string }> {
  if (closing || storageBusy) return { ok: false, error: '资源正在更新，请稍后重试。' };
  if (task) {
    hidden = false;
    present(last || { title: '资源正在下载', detail: '请等待下载完成，或暂停后再切换角色。' });
    return { ok: false, error: '已有资源正在下载，请等待完成。' };
  }
  clearTimeout(timer);
  hidden = false;
  task = new AbortController();
  retryAction = () => void chooseRole(name);
  try {
    await installCharacter({ ...assets, signal: task.signal, progress }, name);
    switchRole(name);
    refreshCharacters();
    present({
      title: name + ' 已就绪',
      detail: '已校验角色、纹理和动作文件',
      done: true,
      value: 1,
    });
    timer = setTimeout(() => {
      if (panel && !panel.isDestroyed()) panel.close();
    }, 1800);
    return { ok: true };
  } catch (e) {
    const failed = task.signal.aborted;
    if (!closing) {
      hidden = false;
      present({
        title: failed ? '下载已暂停' : '角色下载未完成',
        detail: name + ' · 现有角色仍可用。请检查网络或更换镜像。',
        done: true,
        retry: true,
      });
    }
    return {
      ok: false,
      error: failed
        ? '下载已暂停，可重试。'
        : '无法从公共资源下载该角色，请检查网络或「下载与更新设置」里的镜像。',
    };
  } finally {
    task = undefined;
  }
}
