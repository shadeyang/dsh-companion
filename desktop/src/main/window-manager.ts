import {
  BrowserWindow, screen, shell, ipcMain, app,
} from 'electron';
import { join } from 'path';
import { readFileSync,writeFileSync,renameSync } from 'node:fs';
import { is } from '@electron-toolkit/utils';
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
  return { visible: data.visible as boolean, position };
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
  private save() {
    try {
      const settings = { mode: this.currentMode, mouse: this.forcedPassthrough,
        bounds: this.windowedBounds, dialog: this.dialog };
      writeFileSync(this.prefs+'.part', JSON.stringify(settings), {mode:0o600});
      renameSync(this.prefs+'.part',this.prefs);
    } catch { console.warn('Could not save window settings'); }
  }
  constructor() {
    try {
      const data=JSON.parse(readFileSync(this.prefs,'utf8'));
      if(data.mode==='window')this.currentMode='window';
      this.forcedPassthrough=data.mouse===true;
      this.dialog = dialogSettings(data.dialog);
      const b = data.bounds;
      if(b && [b.x,b.y,b.width,b.height].every(Number.isInteger) && b.width>=320 && b.height>=240 &&
        screen.getAllDisplays().some(({workArea:a})=> b.x<a.x+a.width-80 && b.x+b.width>a.x+80 && b.y>=a.y-10 && b.y<a.y+a.height-80))
        this.windowedBounds=b;
    } catch {}
    ipcMain.on('get-pet-mouse',event=>{event.returnValue=this.forcedPassthrough;});
    ipcMain.on('pet-dialog-settings', (event, update) => {
      if (event.sender !== this.getWindow()?.webContents) {
        event.returnValue = null;
        return;
      }
      const value = dialogSettings(update);
      if (value && this.currentMode === 'pet') {
        this.dialog = value;
        this.save();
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
    let initial: ReturnType<typeof setTimeout> | undefined;
    created.once('closed', () => {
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
        const { width, height } = screen.getPrimaryDisplay().workArea;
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
      this.contentWindow.setBounds(this.windowedBounds);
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

    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workArea;

    this.contentWindow.setBounds({
      x: 0,
      y: 0,
      width: screenWidth,
      height: screenHeight,
    });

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
