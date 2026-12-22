import { openSpeakers } from './speaker-panel';
/* eslint-disable @typescript-eslint/ban-ts-comment */
import {
  app, powerMonitor, Tray, nativeImage, Menu, BrowserWindow, ipcMain, screen, MenuItemConstructorOptions,
} from 'electron';
import { ChatModels } from './chat-models';
import { identityMenu, editCity } from './identity';
import { Management } from './management';
import trayIcon from '../../resources/tray-icon.png?asset';

// Resource progress and tool permission windows have their own lifecycle.
const petWindows = () => BrowserWindow.getAllWindows().filter(
  win => win.webContents.getURL().split(/[?#]/)[0].endsWith('/renderer/index.html'),
);

export interface ConfigFile {
  filename: string;
  name: string;
}

export interface MenuState {
  micEnabled: boolean;
  scrollToResize: boolean;
  inputSubtitleVisible: boolean;
  forceIgnoreMouse: boolean;
  currentCharacter: string;
}

export class MenuManager {
  readonly models = new ChatModels(() => this.updateTrayMenu());
  private management = new Management(() => this.updateTrayMenu());
  private duplex = true;
  private proactive = false;
  private optionsMenu(): MenuItemConstructorOptions {
    const feature = (key:string,label:string,checked:boolean):MenuItemConstructorOptions => ({
      label,type:'checkbox',checked,click:item=>petWindows().forEach(win=>win.webContents.send('companion-feature',key,item.checked))
    });
    return {label:'语音与主动交流',submenu:[feature('duplex','全双工语音打断',this.duplex),
      feature('proactive','允许主动问候',this.proactive),
      {label:'设置天气城市…',click:()=>void editCity()},
      {label:'问候使用所选模型，可能产生费用',enabled:false},
      {label:'问候时间可在窗口模式的设置中调整',enabled:false}]};
  }
  private tray: Tray | null = null;

  private currentMode: 'window' | 'pet' = 'pet';

  private configFiles: ConfigFile[] = [];

  private menuState: MenuState = {
    micEnabled: true,
    scrollToResize: true,
    inputSubtitleVisible: true,
    forceIgnoreMouse: false,
    currentCharacter: '',
  };

  constructor(private onModeChange: (mode: 'window' | 'pet') => void) {
    this.setupContextMenu();
    this.models.start();
  }

  getConfigFiles(): ConfigFile[] { return this.configFiles; }

  createTray(): void {
    // macOS 使用模板图片，自动适配深色/浅色模式
    if (process.platform === 'darwin') {
      // Keep both the 18pt and @2x representations. macOS supplies the tint.
      const icon = nativeImage.createFromPath(trayIcon);
      icon.setTemplateImage(true);
      this.tray = new Tray(icon);
    } else {
      const icon = nativeImage.createFromPath(trayIcon);
      const trayIconResized = icon.resize({
        width: process.platform === 'win32' ? 16 : 18,
        height: process.platform === 'win32' ? 16 : 18,
      });
      this.tray = new Tray(trayIconResized);
    }
    this.updateTrayMenu();
    this.management.start();
  }

  private getModeMenuItems(): MenuItemConstructorOptions[] {
    // console.log('Getting mode menu items, current mode:', this.currentMode)
    return [
      {
        label: '窗口模式 · 查看历史',
        type: 'radio' as const,
        checked: this.currentMode === 'window',
        click: () => {
          this.setMode('window');
        },
      },
      {
        label: '桌宠模式',
        type: 'radio' as const,
        checked: this.currentMode === 'pet',
        click: () => {
          this.setMode('pet');
        },
      },
    ];
  }

  private updateTrayMenu(): void {
    if (!this.tray) return;
    // console.log('Updating tray menu, current mode:', this.currentMode)

    this.tray.setToolTip(this.versionLabel());
    this.tray.setContextMenu(this.buildTrayMenu());
  }

  private versionLabel(): string {
    return 'DSH Companion ' + app.getVersion();
  }

  private versionItem(): MenuItemConstructorOptions {
    return { id: 'companion-version', label: this.versionLabel(), enabled: false };
  }

  buildTrayMenu(): Menu {
    return Menu.buildFromTemplate([
      this.versionItem(),
      ...this.management.items(),
      this.models.menu(),
      {label:'声纹与称呼…',click:()=>void openSpeakers()},
      identityMenu(),
      this.optionsMenu(),
      { type: 'separator' },
      ...this.getModeMenuItems(),
      { type: 'separator' as const },
      // Only show toggle mouse ignore in pet mode
      ...(this.currentMode === 'pet'
        ? [
          {
            label: '显示或隐藏对话框',
            click: () => petWindows().forEach(win => win.webContents.send('toggle-input-subtitle')),
          },
          {
            label: '滚轮缩放开关',
            click: () => petWindows().forEach(win => win.webContents.send('toggle-scroll-to-resize')),
          },
          {
            label: '鼠标穿透开关',
            click: () => {
              const windows = petWindows();
              windows.forEach((window) => {
                window.webContents.send('toggle-force-ignore-mouse');
              });
            },
          },
          { type: 'separator' as const },
          {
            label: '重新加载桌宠',
            click: () => {
              const windows = petWindows();
              windows.forEach((window) => {
                // Clear cache and reload
                window.webContents.session.clearCache().then(() => {
                  window.webContents.reloadIgnoringCache();
                });
              });
            },
          },
          { type: 'separator' as const },
        ]
        : []),
      {
        label: '显示桌宠',
        click: () => {
          const windows = petWindows();
          windows.forEach((window) => {
            window.show();
          });
        },
      },
      {
        label: '隐藏桌宠',
        click: () => {
          const windows = petWindows();
          windows.forEach((window) => {
            window.hide();
          });
        },
      },
      this.management.exitItem(),
    ]);

  }

  getContextMenuItems(event: Electron.IpcMainEvent): MenuItemConstructorOptions[] {
    const send = (channel: string) => () => event.sender.send(channel);
    const items: MenuItemConstructorOptions[] = [
      { label: '麦克风开关', click: send('mic-toggle') },
      { label: '打断', click: send('interrupt') },
      this.models.menu(),
    ];
    if (this.currentMode === 'pet') {
      items.push(
        { type: 'separator' },
        { label: '显示或隐藏对话框', click: send('toggle-input-subtitle') },
        {
          label: '切换角色',
          enabled: this.configFiles.length > 0,
          submenu: this.configFiles.map(config => ({
            label: config.name,
            click: () => event.sender.send('switch-character', config.filename),
          })),
        },
      );
    }
    items.push(
      { label: this.currentMode === 'pet' ? '窗口模式 · 查看历史' : '桌宠模式',
        click: () => this.setMode(this.currentMode === 'pet' ? 'window' : 'pet') },
      { type: 'separator' },
      { label: '隐藏桌宠', click: () => petWindows().forEach(win => win.hide()) },
    );
    return items;
  }

  private setupContextMenu(): void {
    ipcMain.handle('companion-activity',(event)=>{
      if(!petWindows().some(w=>w.webContents===event.sender))return 'unknown';
      if(powerMonitor.getSystemIdleState(1)==='locked')return 'locked';
      const idle=powerMonitor.getSystemIdleTime();
      return idle<12?'active':idle>=180?'resting':'unknown';
    });
    ipcMain.on('companion-feature-state', (event,duplex,proactive)=>{
      if(!petWindows().some(w=>w.webContents===event.sender))return;
      this.duplex=duplex===true;
      this.proactive=proactive===true;
      this.updateTrayMenu();
    });
    const lock=(paused:boolean)=>petWindows().forEach(w=>{
      if(paused)w.webContents.send('end-voice-session');
      w.webContents.send('companion-locked',paused);
    });
    powerMonitor.on('lock-screen',()=>lock(true));
    powerMonitor.on('unlock-screen',()=>lock(false));
    powerMonitor.on('suspend',()=>lock(true));
    powerMonitor.on('resume',()=>lock(powerMonitor.getSystemIdleState(1)==='locked'));
    ipcMain.on('show-context-menu', (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win) {
        const screenPoint = screen.getCursorScreenPoint();
        const menu = Menu.buildFromTemplate(this.getContextMenuItems(event));
        menu.popup({
          window: win,
          x: Math.round(screenPoint.x),
          y: Math.round(screenPoint.y),
        });
      }
    });
  }

  restoreMode(mode: 'window' | 'pet'): void { this.currentMode=mode; this.updateTrayMenu(); }

  setMode(mode: 'window' | 'pet'): void {
    // console.log('Setting mode from', this.currentMode, 'to', mode)
    this.currentMode = mode;
    this.updateTrayMenu();
    this.onModeChange(mode);
  }

  destroy(): void {
    this.models.dispose();
    this.management.dispose();
    this.tray?.destroy();
    this.tray = null;
  }

  updateConfigFiles(files: ConfigFile[]): void {
    this.configFiles = files;
  }

  updateMenuState(state: Partial<MenuState>): void {
    this.menuState = { ...this.menuState, ...state };
  }

  getMenuState(): MenuState {
    return this.menuState;
  }
}
