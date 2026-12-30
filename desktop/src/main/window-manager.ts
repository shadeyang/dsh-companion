import {
  BrowserWindow, screen, shell, ipcMain, app, globalShortcut, type MenuItemConstructorOptions,
} from 'electron';
import { join } from 'path';
import { readFileSync,writeFileSync,renameSync } from 'node:fs';
import { is } from '@electron-toolkit/utils';
import { DesktopShortcuts, fitWindow, shortcutKey, type Action } from './desktop-actions';
import { setCompanionLayer } from './window-layer';

const isMac = process.platform === 'darwin';

function dialogSettings(data: any) {
  if (typeof data?.visible !== 'boolean') return;
  const { x, y, width, height } = data.position || {};
  const position =
    [x, y, width, height].every(Number.isSafeInteger) &&
    width > 0 && height > 0 && Math.abs(x) <= width && Math.abs(y) <= height
      ? { x, y, width, height }
      : undefined;
  return { visible: data.visible as boolean, ...(data.auto === true ? { auto: true } : {}), position };
}

export class WindowManager {
  private contentWindow: BrowserWindow | null = null;

  private windowedBounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;

  private hoveringComponents: Set<string> = new Set();

  private currentMode: 'window' | 'pet' = 'pet';

  // 新增：断开连接模式，true 时始终穿透鼠标事件
  private disconnectedMode = false;
  private forcedPassthrough = false;
  private prompts = 0;
  private modeTimer?: ReturnType<typeof setTimeout>;

  private lowerPet() {
    const win = this.contentWindow;
    if (!win || win.isDestroyed() || this.currentMode !== 'pet') return;
    this.hoveringComponents.clear();
    this.dismissDialog();
    win.setIgnoreMouseEvents(true);
    win.setFocusable(false);
    win.setAlwaysOnTop(false);
  }

  // Mousemove and delayed mode callbacks must not rearm the overlay during a prompt.
  public suspendPetForPrompt() {
    this.prompts++;
    this.lowerPet();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.prompts) return;
      const win = this.contentWindow;
      if (!win || win.isDestroyed() || this.currentMode !== 'pet') return;
      this.hoveringComponents.clear();
      setCompanionLayer(win, 'pet');
      this.updateMouseEvents();
    };
  }

  private prefs = join(app.getPath('userData'), 'pet-window.json');
  private dialog: ReturnType<typeof dialogSettings>;
  private moving = true;
  private preferredDisplay?: number;
  private displayId = screen.getPrimaryDisplay().id;
  private dialogPositions = new Map<number, NonNullable<typeof this.dialog>['position']>();
  private shortcutEditor?: BrowserWindow;
  private previewShortcut?: (key: string) => boolean;

  private editShortcuts() {
    if (this.shortcutEditor) {
      this.shortcutEditor.show();
      this.shortcutEditor.focus();
      return;
    }
    const win = new BrowserWindow({
      title: '全局快捷键', width: 528, height: 348, useContentSize: true,
      show: false, resizable: false, maximizable: false, fullscreenable: false, autoHideMenuBar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    this.shortcutEditor = win;
    setCompanionLayer(win, 'panel');
    win.once('closed', () => {
      this.shortcutEditor = undefined;
      this.previewShortcut = undefined;
    });
    win.once('ready-to-show', () => {
      win.show();
      if (isMac) app.focus({ steal: true });
      win.focus();
    });

    let recording: Action | undefined;
    const contents = win.webContents;
    const render = (message = '') => {
      const rows = this.shortcuts.rows();
      const failed = rows.some(row => row.failed);
      const html = rows.map(({ action, label, key, enabled, failed }) => `
        <div class="row">
          <a role="switch" aria-label="${label}" aria-checked="${enabled}" href="shortcut:toggle/${action}"></a>
          <span>${label}${failed ? '<small>被占用或不可用</small>' : ''}</span>
          <a class="key" aria-label="录入${label}快捷键" aria-pressed="${recording === action}"
            href="shortcut:record/${action}">${recording === action ? '请按下组合键…' : key}</a>
          <a href="shortcut:default/${action}">恢复默认</a>
        </div>`).join('');
      return html + `<output aria-live="polite">${message || (recording ? '按 Esc 取消录入' :
        failed ? '请更换被占用的组合键，或释放后重试' : '修改自动保存，录入快捷键不会改变开关状态')}</output>
        <footer>${rows.some(row => row.enabled) ? '<a href="shortcut:retry">' +
          (failed ? '重试不可用的快捷键' : '重新注册已启用的快捷键') + '</a>' : ''}
          <a class="done" href="shortcut:done">完成</a></footer>`;
    };
    // All dynamic markup comes from fixed labels and validated accelerator tokens.
    const update = (message = '') => {
      void contents.executeJavaScript('document.querySelector("main").innerHTML=' +
        JSON.stringify(render(message))).catch(() => {});
    };
    this.previewShortcut = key => {
      if (!recording) return false;
      const error = this.shortcuts.replace(recording, key);
      if (!error) recording = undefined;
      update(error || '快捷键已保存');
      return true;
    };
    win.on('blur', () => {
      if (recording) { recording = undefined; update(); }
    });
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, url) => {
      event.preventDefault();
      if (url === 'shortcut:done') return win.close();
      const [command, id] = url.split('/');
      const action = this.shortcuts.rows().find(row => row.action === id)?.action;
      const previous = recording;
      recording = undefined;
      if (command === 'shortcut:retry') this.shortcuts.retry();
      if (action && command === 'shortcut:toggle') this.shortcuts.toggle(action);
      if (action && command === 'shortcut:record' && previous !== action) recording = action;
      if (action && command === 'shortcut:default') return update(this.shortcuts.reset(action) || '已恢复默认快捷键');
      update();
    });
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'Escape') {
        event.preventDefault();
        if (input.isAutoRepeat) return;
        if (!recording) return win.close();
        recording = undefined;
        return update();
      }
      if (!recording || input.key === 'Tab') return;
      event.preventDefault();
      if (input.isAutoRepeat || ['Shift', 'Control', 'Alt', 'Meta'].includes(input.key)) return;
      const key = shortcutKey(input);
      if (!key) return update('请按修饰键加字母、数字、空格或 F1–F24');
      this.previewShortcut?.(key);
    });
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
      <style>
        :root { color-scheme: light dark; font: 14px system-ui; --blue: light-dark(#1262cc, #85baff) }
        body { margin: 20px 24px } h1 { font-size: 18px; margin: 0 0 5px }
        p, output { font-size: 13px; opacity: .82; margin: 0 0 12px }
        .row { display: grid; grid-template-columns: 36px 1fr 146px 56px; align-items: center;
          gap: 14px; height: 56px; border-bottom: 1px solid #8883 }
        a { text-decoration: none; font-size: 13px; color: var(--blue) }
        a:hover { text-decoration: underline } a:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px }
        [role=switch] { background: #8888; border-radius: 12px; padding: 2px }
        [role=switch]::before { content: ''; display: block; width: 18px; height: 18px;
          border-radius: 50%; background: white; box-shadow: 0 1px 3px #0003 }
        [aria-checked=true] { background: #1974dd } [aria-checked=true]::before { margin-left: auto }
        .key { border: 1px solid #8885; border-radius: 7px; text-align: center; padding: 6px;
          font: 600 15px system-ui; color: inherit; background: #8881 }
        .key:hover, [aria-pressed=true] { border-color: var(--blue); color: var(--blue); text-decoration: none }
        small { display: block; color: light-dark(#bd4412,#ffa575) }
        output { display: block; margin: 10px 0 } footer { display: flex; align-items: center }
        .done { margin-left: auto; border-radius: 7px; padding: 6px 24px; background: #1766cc; color: white }
      </style><h1>全局快捷键</h1><p>点击当前快捷键，再按下新组合。请至少包含 ${isMac ? '⌘、⌥ 或 ⌃' : 'Ctrl 或 Alt'}。</p>
      <main>${render()}</main></html>`;
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {
      if (!win.isDestroyed()) win.close();
    });
  }

  private shortcuts = new DesktopShortcuts(globalShortcut, action => {
    const win = this.getWindow();
    if (!win) return;
    // A registered key can reach Electron before the editor receives a keyDown.
    if (this.shortcutEditor?.isFocused() && this.previewShortcut?.(this.shortcuts.keySettings()[action])) return;
    if (action === 'chat') this.quickChat();
    if (action === 'stop') win.webContents.send('reading-control', 'stop');
    if (action === 'toggle') {
      if (win.isVisible() && !win.isMinimized()) win.hide();
      else this.show();
    }
  }, () => { this.save(); this.refreshMenu(); });

  show() {
    const win = this.getWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
  }

  quickChat() {
    const win = this.getWindow();
    if (!win || this.prompts) return;
    win.setFocusable(true);
    this.show();
    if (isMac && !win.isFocused()) app.focus({ steal: true });
    win.focus();
    win.webContents.send('focus-chat');
  }

  private placePet(reset = false) {
    const win = this.getWindow();
    if (!win) return;
    const display = screen.getAllDisplays().find(d => d.id === this.preferredDisplay)
      ?? screen.getPrimaryDisplay();
    this.displayId = display.id;
    this.preferredDisplay ??= display.id;
    if (reset) this.dialogPositions.delete(display.id);
    if (this.dialog || reset) {
      this.dialog = { ...this.dialog, visible: this.dialog?.visible ?? true, position: this.dialogPositions.get(display.id) };
    }
    win.setBounds(display.workArea);
    this.hoveringComponents.clear();
    this.updateMouseEvents();
    win.webContents.send('pet-desktop', display.id, reset);
    this.save();
  }

  private watchOutside?: (handle?: Buffer, clicked?: () => void) => void;
  private watchingDialog?: () => void;

  private dismissDialog() {
    if (!this.watchingDialog) return;
    this.stopWatchingDialog();
    this.getWindow()?.webContents.send('pet-dialog-dismiss');
  }

  private stopWatchingDialog() {
    if (!this.watchingDialog) return;
    this.watchingDialog = undefined;
    this.watchOutside?.();
  }

  private watchDialog(win: BrowserWindow) {
    if (this.watchingDialog || !this.dialog?.auto || this.currentMode !== 'pet' || !win.isVisible()) return;
    const clicked = () => {
      if (this.watchingDialog === clicked && this.getWindow() === win) this.dismissDialog();
    };
    this.watchingDialog = clicked;
    if (!isMac) return;
    try {
      this.watchOutside ??= require(app.isPackaged
        ? join(process.resourcesPath, 'companion', 'pet-click.node')
        : join(__dirname, '../../../run/payload/pet-click.node'));
      this.watchOutside(win.getNativeWindowHandle(), clicked);
    } catch (error) {
      console.warn('Outside click monitor unavailable', error);
    }
  }

  dialogMenu(): MenuItemConstructorOptions {
    const selected = this.dialog?.auto ? 'auto' : this.dialog?.visible === false ? 'hide' : 'show';
    const modes = { show: '始终显示', auto: '跟随焦点', hide: '隐藏' };
    return {
      label: '桌宠对话框',
      submenu: Object.entries(modes).map(([mode, label]) => ({
        label, type: 'radio', checked: mode === selected,
        click: () => {
          this.dialog = dialogSettings({ ...this.dialog, visible: mode === 'show', auto: mode === 'auto' });
          this.save();
          this.stopWatchingDialog();
          this.getWindow()?.webContents.send('pet-dialog-mode', this.dialog);
          this.refreshMenu();
        },
      })),
    };
  }

  shortcutMenuItem(): MenuItemConstructorOptions {
    return { label: '全局快捷键…', click: () => this.editShortcuts() };
  }

  desktopMenu(): MenuItemConstructorOptions[] {
    const items: MenuItemConstructorOptions[] = [];
    if (this.currentMode !== 'pet') return items;
    const primary = screen.getPrimaryDisplay();
    items.push({
      label: '移到显示器',
      submenu: screen.getAllDisplays().map((display, i) => ({
        type: 'radio' as const,
        label: (i + 1) + ' · ' + (display.label || '显示器') + (display.id === primary.id ? '（主屏）' : ''),
        checked: display.id === this.displayId,
        click: () => {
          this.preferredDisplay = display.id;
          this.placePet();
          this.show();
          this.refreshMenu();
        },
      })),
    }, {
      label: '恢复桌宠与对话框位置和大小',
      click: () => { this.placePet(true); this.show(); },
    });
    return items;
  }

  private save() {
    try {
      const settings = { mode: this.currentMode, mouse: this.forcedPassthrough,
        bounds: this.windowedBounds, dialog: this.dialog, display: this.preferredDisplay,
        dialogPositions: Object.fromEntries(this.dialogPositions), shortcuts: this.shortcuts.settings(),
        shortcutKeys: this.shortcuts.keySettings() };
      writeFileSync(this.prefs+'.part', JSON.stringify(settings), {mode:0o600});
      renameSync(this.prefs+'.part',this.prefs);
    } catch { console.warn('Could not save window settings'); }
  }
  constructor(private refreshMenu: () => void) {
    try {
      const data=JSON.parse(readFileSync(this.prefs,'utf8'));
      if(data.mode==='window')this.currentMode='window';
      this.forcedPassthrough=data.mouse===true;
      this.shortcuts.restore(data.shortcuts, data.shortcutKeys);
      if (Number.isSafeInteger(data.display)) this.preferredDisplay = data.display;
      this.displayId = screen.getAllDisplays().find(d => d.id === this.preferredDisplay)?.id ?? this.displayId;
      this.dialog = dialogSettings(data.dialog);
      if (data.dialogPositions) {
        for (const [id, value] of Object.entries(data.dialogPositions)) {
          const p = dialogSettings({ visible: true, position: value })?.position;
          if (Number.isSafeInteger(Number(id)) && p) this.dialogPositions.set(Number(id), p);
        }
        if (this.dialog) this.dialog.position = this.dialogPositions.get(this.displayId);
      } else if (this.dialog?.position) this.dialogPositions.set(this.displayId, this.dialog.position);
      const b = data.bounds;
      if(b && [b.x,b.y,b.width,b.height].every(Number.isInteger) && b.width>=320 && b.height>=240 &&
        screen.getAllDisplays().some(({workArea:a})=> b.x<a.x+a.width-80 && b.x+b.width>a.x+80 && b.y>=a.y-10 && b.y<a.y+a.height-80))
        this.windowedBounds=b;
    } catch {}
    ipcMain.on('get-pet-display', event => { event.returnValue = this.displayId; });
    ipcMain.on('pet-dialog-active', (event, active) => {
      const win = this.getWindow();
      if (!win || event.sender !== win.webContents) return;
      if (active === true) this.watchDialog(win);
      else this.stopWatchingDialog();
    });
    ipcMain.on('quick-chat', event => {
      if (event.sender === this.getWindow()?.webContents && !this.forcedPassthrough && this.currentMode === 'pet')
        this.quickChat();
    });
    ipcMain.on('get-pet-mouse',event=>{event.returnValue=this.forcedPassthrough;});
    ipcMain.on('pet-dialog-settings', (event, update, displayId) => {
      if (event.sender !== this.getWindow()?.webContents) {
        event.returnValue = null;
        return;
      }
      const value = dialogSettings(update);
      if (value && this.currentMode === 'pet' && displayId === this.displayId) {
        this.dialogPositions.set(this.displayId, value.position);
        const changed = value.visible !== this.dialog?.visible || value.auto !== this.dialog?.auto;
        this.dialog = value;
        this.save();
        if (changed) this.refreshMenu();
      }
      event.returnValue = this.dialog ?? null;
    });
    // 渲染器准备好时，发送当前模式
    ipcMain.on('renderer-ready', () => {
      console.log('[WindowManager] Renderer ready, sending current mode:', this.currentMode);
      this.getWindow()?.webContents.send('current-mode', this.currentMode);
    });

    ipcMain.on('renderer-ready-for-mode-change', (event, newMode) => {
      const win = this.getWindow();
      if (!win || event.sender !== win.webContents || newMode !== this.currentMode) return;
      clearTimeout(this.modeTimer);
      this.modeTimer = setTimeout(() => {
        if (this.getWindow() !== win || this.currentMode !== newMode) return;
        if (newMode === 'pet') this.continueSetWindowModePet();
        else this.continueSetWindowModeWindow();
      }, 500);
    });

    ipcMain.on('mode-change-rendered', () => {
      this.getWindow()?.setOpacity(1);
    });

    ipcMain.on('window-unfullscreen', () => {
      const window = this.getWindow();
      if (window && window.isFullScreen()) {
        window.setFullScreen(false);
      }
    });

    ipcMain.on('toggle-force-ignore-mouse', () => {
      this.forcedPassthrough = !this.forcedPassthrough;
      this.save();
      this.getWindow()?.webContents.send('force-ignore-mouse-changed', this.forcedPassthrough);
      this.updateMouseEvents();
    });

    // 新增：设置断开连接模式
    ipcMain.on('set-disconnected-mode', (_event, disconnected: boolean) => {
      this.setDisconnectedMode(disconnected);
    });
  }

  createWindow(options: Electron.BrowserWindowConstructorOptions): BrowserWindow {
    this.contentWindow = new BrowserWindow({
      width: 900,
      height: 670,
      show: false,
      transparent: true,
      backgroundColor: '#00000000',
      autoHideMenuBar: true,
      frame: false,
      icon: process.platform === 'win32'
        ? join(__dirname, '../../resources/icon.ico')
        : join(__dirname, '../../resources/companion.png'),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        backgroundThrottling: false,
        nodeIntegration: false,
        webSecurity: true,
      },
      hasShadow: false,
      paintWhenInitiallyHidden: true,
      ...options,
    });

    const saveBounds=()=>{
      const win=this.contentWindow;
      if(!win || win.isDestroyed() || this.currentMode!=='window' || this.moving || win.isMaximized() || win.isFullScreen())return;
      this.windowedBounds=win.getBounds();
      this.save();
    };
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const schedule=()=>{
      if(this.currentMode!=='window'||this.moving) return;
      clearTimeout(waiting);
      waiting=setTimeout(saveBounds,150);
    };
    this.contentWindow.on('move',schedule);
    this.contentWindow.on('resize',schedule);
    app.on('before-quit',saveBounds);
    const created = this.contentWindow;
    const screensChanged = () => {
      if (this.currentMode === 'pet') this.placePet();
      else if (!this.moving && !created.isFullScreen() && !created.isMaximized()) {
        const bounds = created.getBounds();
        created.setBounds(fitWindow(bounds, screen.getDisplayMatching(bounds).workArea));
      }
      this.refreshMenu();
    };
    screen.on('display-added', screensChanged);
    screen.on('display-removed', screensChanged);
    screen.on('display-metrics-changed', screensChanged);
    let initial: ReturnType<typeof setTimeout> | undefined;
    const visibility = () =>
      created.webContents.send('companion-render-visible', created.isVisible() && !created.isMinimized());
    created.on('show', visibility);
    created.on('hide', visibility);
    created.on('minimize', visibility);
    created.on('restore', visibility);
    created.webContents.on('did-finish-load', visibility);
    created.on('show', this.refreshMenu);
    created.on('minimize', this.refreshMenu);
    created.on('restore', this.refreshMenu);
    created.on('hide', () => {
      this.refreshMenu();
      this.hoveringComponents.clear();
      this.dismissDialog();
      this.updateMouseEvents();
    });
    created.webContents.on('did-start-loading', () => this.stopWatchingDialog());
    created.once('closed', () => {
      this.stopWatchingDialog();
      screen.off('display-added', screensChanged);
      screen.off('display-removed', screensChanged);
      screen.off('display-metrics-changed', screensChanged);
      clearTimeout(initial);
      clearTimeout(waiting);
      app.off('before-quit', saveBounds);
      if (this.contentWindow !== created) return;
      clearTimeout(this.modeTimer);
      this.contentWindow = null;
      this.hoveringComponents.clear();
    });
    this.setupWindowEvents();
    this.loadContent();

    // 根据当前模式设置窗口
    this.contentWindow.webContents.once('did-finish-load', () => {
      console.log('[WindowManager] did-finish-load, currentMode:', this.currentMode);
      initial = setTimeout(() => {
        if (this.getWindow() === created) this.setWindowMode(this.currentMode);
      }, 100);
    });

    this.contentWindow.on('enter-full-screen', () => {
      this.getWindow()?.webContents.send('window-fullscreen-change', true);
    });

    this.contentWindow.on('leave-full-screen', () => {
      this.getWindow()?.webContents.send('window-fullscreen-change', false);
    });

    return this.contentWindow;
  }

  private setupWindowEvents(): void {
    if (!this.contentWindow) return;

    this.contentWindow.on('ready-to-show', () => {
      this.contentWindow?.showInactive();
      this.getWindow()?.webContents.send(
        'window-maximized-change',
        this.contentWindow.isMaximized(),
      );
    });

    this.contentWindow.on('maximize', () => {
      this.getWindow()?.webContents.send('window-maximized-change', true);
    });

    this.contentWindow.on('unmaximize', () => {
      this.getWindow()?.webContents.send('window-maximized-change', false);
    });

    this.contentWindow.on('resize', () => {
      const window = this.getWindow();
      if (window) {
        const bounds = window.getBounds();
        const { width, height } = screen.getDisplayMatching(bounds).workArea;
        const isMaximized = bounds.width >= width && bounds.height >= height;
        window.webContents.send('window-maximized-change', isMaximized);
      }
    });

    this.contentWindow.webContents.on('will-navigate', event => event.preventDefault());
    this.contentWindow.webContents.setWindowOpenHandler((details) => {
      if (/^https?:\/\//i.test(details.url)) shell.openExternal(details.url);
      return { action: 'deny' };
    });
  }

  private loadContent(): void {
    if (!this.contentWindow) return;

    if (is.dev && process.env.ELECTRON_RENDERER_URL) {
      this.contentWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
    } else {
      this.contentWindow.loadFile(join(__dirname, '../renderer/index.html'));
    }
  }

  setWindowMode(mode: 'window' | 'pet'): void {
    if (!this.getWindow()) return;
    clearTimeout(this.modeTimer);

    if (this.currentMode !== mode) this.contentWindow.setOpacity(0);
    if(this.currentMode==='window' && mode==='pet' && !this.contentWindow.isFullScreen() && !this.contentWindow.isMaximized())this.windowedBounds=this.contentWindow.getBounds();
    this.moving=true;
    if (mode !== 'pet') this.stopWatchingDialog();
    this.currentMode = mode;
    this.save();

    if (mode === 'window') {
      this.setWindowModeWindow();
    } else {
      this.setWindowModePet();
    }
  }

  private setWindowModeWindow(): void {
    if (!this.contentWindow) return;

    this.contentWindow.setAlwaysOnTop(false);
    this.contentWindow.setIgnoreMouseEvents(false);
    this.contentWindow.setSkipTaskbar(false);
    this.contentWindow.setResizable(true);
    this.contentWindow.setFocusable(true);

    this.contentWindow.setBackgroundColor('#ffffff');
    this.contentWindow.webContents.send('pre-mode-changed', 'window');
  }

  private continueSetWindowModeWindow(): void {
    if (!this.getWindow()) return;
    if (this.windowedBounds) {
      this.contentWindow.setBounds(fitWindow(this.windowedBounds, screen.getDisplayMatching(this.windowedBounds).workArea));
    } else {
      this.contentWindow.setSize(900, 670);
      this.contentWindow.center();
    }

    if (isMac) {
      this.contentWindow.setWindowButtonVisibility(true);
      this.contentWindow.setVisibleOnAllWorkspaces(false, {
        visibleOnFullScreen: false,
      });
    }

    // Window 模式下不穿透鼠标事件
    this.contentWindow.setIgnoreMouseEvents(false);
    this.moving=false;
    this.contentWindow.webContents.send('mode-changed', 'window');
  }

  private setWindowModePet(): void {
    if (!this.contentWindow) return;

    this.moving=false;

    if (this.contentWindow.isFullScreen()) {
      this.contentWindow.setFullScreen(false);
    }

    this.contentWindow.setBackgroundColor('#00000000');
    setCompanionLayer(this.contentWindow, 'pet');

    this.placePet();

    if (isMac) this.contentWindow.setWindowButtonVisibility(false);
    this.contentWindow.setResizable(false);
    this.contentWindow.setMovable(true);
    this.contentWindow.setSkipTaskbar(true);
    this.contentWindow.setFocusable(false);

    // Mac 上使用 forward: true 让透明区域穿透
    if (isMac) {
      this.contentWindow.setIgnoreMouseEvents(true, { forward: true });
      this.contentWindow.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true,
      });
    } else {
      this.contentWindow.setIgnoreMouseEvents(false, { forward: true });
    }

    if (this.prompts) this.lowerPet();
    this.contentWindow.setMenuBarVisibility(false);

    this.contentWindow.webContents.send('pre-mode-changed', 'pet');
  }

  private continueSetWindowModePet(): void {
    this.getWindow()?.webContents.send('mode-changed', 'pet');
  }

  public getWindow(): BrowserWindow | null {
    const win = this.contentWindow;
    return !win || win.isDestroyed() || win.webContents.isDestroyed() ? null : win;
  }

  public setIgnoreMouseEvents(ignore: boolean): void {
    if (!this.contentWindow) return;
    if (this.prompts && this.currentMode === 'pet') return;
    this.contentWindow.setIgnoreMouseEvents(this.currentMode==='pet' && this.shouldIgnoreMouse(ignore), { forward: true });
  }

  public updateComponentHover(componentId: string, isHovering: boolean): void {
    if (this.currentMode === 'window' || this.prompts) return;

    if (isHovering) {
      this.hoveringComponents.add(componentId);
    } else {
      this.hoveringComponents.delete(componentId);
    }

    this.updateMouseEvents();
  }

  private shouldIgnoreMouse(ignore: boolean): boolean {
    if (this.forcedPassthrough) return true;
    if (this.disconnectedMode) return !this.hoveringComponents.has('input-subtitle') && !this.hoveringComponents.has('task-panel');
    return ignore;
  }

  private updateMouseEvents(): void {
    if (!this.contentWindow) return;

    if (this.currentMode === 'window') {
      this.contentWindow.setIgnoreMouseEvents(false);
      return;
    }
    if (this.prompts) return;
    const ignore = this.shouldIgnoreMouse(this.hoveringComponents.size === 0);
    this.contentWindow.setIgnoreMouseEvents(ignore, { forward: true });
    if (!ignore) this.contentWindow.setFocusable(true);
  }

  public setDisconnectedMode(disconnected: boolean): void {
    this.disconnectedMode = disconnected;
    this.updateMouseEvents();
    console.log('[WindowManager] Disconnected mode:', disconnected);
  }

  public getCurrentMode(): 'window' | 'pet' {
    return this.currentMode;
  }

  public maximizeWindow(): void {
    if (this.contentWindow?.isMaximized()) {
      this.contentWindow.unmaximize();
    } else {
      this.contentWindow?.maximize();
    }
  }
}
