import type { WindowManager } from './window-manager';
import { openSpeakers } from './speaker-panel';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
/* eslint-disable @typescript-eslint/ban-ts-comment */
import {
  app,
  powerMonitor,
  shell,
  Tray,
  nativeImage,
  Menu,
  BrowserWindow,
  ipcMain,
  screen,
  MenuItemConstructorOptions,
} from 'electron';
import { ChatModels } from './chat-models';
import { identityMenu, editCity } from './identity';
import { helper } from './vision';
import { ReminderConfirmation } from './reminder-confirmation';
import { canManageMemory, Management, resourceMenu } from './management';
import { historySaved, openHistory } from './history';
import trayIcon from '../../resources/tray-icon.png?asset';

// Focus changes and multiple pet windows can share one local presence sample.
let fullscreenSample: { until: number; value: Promise<boolean> } | undefined;
function inFullscreen() {
  const now = performance.now();
  if (!fullscreenSample || now >= fullscreenSample.until) {
    const helper = join(process.resourcesPath, 'companion', 'voice', 'fullscreen');
    const value = new Promise<boolean>((resolve) => {
      execFile(helper, { timeout: 1500 }, (error, result) => {
        resolve(error ? BrowserWindow.getAllWindows().some((w) => w.isFullScreen()) : result.trim() === '1');
      });
    });
    fullscreenSample = { until: now + 4000, value };
  }
  return fullscreenSample.value;
}

// Resource progress and tool permission windows have their own lifecycle.
const petWindows = () =>
  BrowserWindow.getAllWindows().filter((win) =>
    win.webContents.getURL().split(/[?#]/)[0].endsWith('/renderer/index.html'),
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
  private publicGreetings = false;
  private reading = { textOnly: false, until: 0, volume: 100, speed: 1 };

  private readingAction(key: string, value?: number) {
    return () => petWindows().forEach((win) => win.webContents.send('reading-control', key, value));
  }

  private readingShortcuts(): MenuItemConstructorOptions[] {
    const { textOnly, until } = this.reading;
    const muted = until > Date.now();
    const end = new Date(until).toLocaleString('zh-CN', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    return [
      { label: '停止本轮朗读', click: this.readingAction('stop') },
      { label: '仅文字', type: 'checkbox', checked: textOnly, click: this.readingAction('textOnly') },
      {
        label: muted ? '临时静音至 ' + end : '临时静音',
        submenu: [
          { label: '30 分钟', click: this.readingAction('mute', 30) },
          { label: '1 小时', click: this.readingAction('mute', 60) },
          { label: '直到明天 00:00', click: this.readingAction('mute', -1) },
          ...(muted ? [{ label: '解除临时静音', click: this.readingAction('mute', 0) }] : []),
        ],
      },
    ];
  }

  private playbackItems(voices: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
    const { textOnly, until, volume, speed } = this.reading;
    const choice = (key: string, values: number[], selected: number, unit: string) =>
      values.map((n): MenuItemConstructorOptions => ({
        label: n + unit, type: 'radio', checked: n === selected, click: this.readingAction(key, n),
      }));
    return [
      ...voices,
      {
        label: '试听当前音色',
        enabled: until <= Date.now() && !textOnly,
        click: this.readingAction('preview'),
      },
      { type: 'separator' },
      { label: '朗读音量', submenu: choice('volume', [20, 40, 60, 80, 100], volume, '%') },
      { label: '朗读语速', submenu: choice('speed', [0.8, 0.9, 1, 1.1, 1.2], speed, '×') },
    ];
  }

  private voiceMenus(voices: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
    const feature = (key: string, label: string, checked: boolean): MenuItemConstructorOptions => ({
      label,
      type: 'checkbox',
      checked,
      click: (item) =>
        petWindows().forEach((win) => win.webContents.send('companion-feature', key, item.checked)),
    });
    return [
      {
        label: '语音与朗读',
        submenu: [
          ...this.readingShortcuts(),
          { type: 'separator' },
          { label: '音色与播放', submenu: this.playbackItems(voices) },
          {
            label: '语音输入与声纹',
            submenu: [
              feature('duplex', '全双工语音打断', this.duplex),
              { label: '声纹与称呼…', click: () => void openSpeakers() },
              this.management.microphoneItem(),
            ],
          },
        ],
      },
      {
        label: '主动问候',
        submenu: [
          feature('proactive', '允许主动问候', this.proactive),
          feature('publicGreetings', '也向成员和访客问候（仅公共话题）', this.publicGreetings),
          { type: 'separator' },
          this.management.greetingItem(),
          { label: '设置天气城市…', click: () => void editCity() },
          { type: 'separator' },
          { label: '问候使用所选模型，可能产生费用', enabled: false },
          { label: '问候时间可在窗口模式的设置中调整', enabled: false },
        ],
      },
    ];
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

  constructor(private windows: WindowManager) {
    this.setupContextMenu();
    this.models.start();
  }

  getConfigFiles(): ConfigFile[] {
    return this.configFiles;
  }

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
        label: '窗口模式',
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

  private focus?: { until: number; remaining: number; duration: number };
  private attention?: { speaker: string; uid: string; unread: boolean };
  private approvals = new Set<{ speaker: string; uid: string }>();

  pendingApproval(speaker: string, uid: string) {
    const approval = { speaker, uid };
    this.approvals.add(approval);
    this.updateTrayMenu();
    return () => {
      if (this.approvals.delete(approval)) this.updateTrayMenu();
    };
  }

  private pending() {
    const state = this.attention;
    return !!state?.speaker && (state.unread || [...this.approvals].some(
      (a) => a.speaker === state.speaker && a.uid === state.uid,
    ));
  }

  updateTrayMenu(): void {
    if (!this.tray) return;
    // console.log('Updating tray menu, current mode:', this.currentMode)

    const win = this.windows.getWindow();
    const marked = this.pending() && (!win?.isVisible() || win.isMinimized());
    if (process.platform === 'darwin') this.tray.setTitle(marked ? '•' : '');
    this.tray.setToolTip(this.versionLabel() + (marked ? ' · 待处理' : ''));
    this.tray.setContextMenu(this.buildTrayMenu());
  }

  private versionLabel(): string {
    return 'DSH Companion ' + app.getVersion();
  }

  private versionItem(): MenuItemConstructorOptions {
    return { id: 'companion-version', label: this.versionLabel(), enabled: false };
  }

  buildTrayMenu(): Menu {
    const [access, approval, shared] = this.management.items();
    const resources = resourceMenu();
    const pick = (id: string) => resources.filter((item) => item.id === id);
    const send = (channel: string) => () =>
      petWindows().forEach((win) => win.webContents.send(channel));
    const pet = this.currentMode === 'pet';
    const view: MenuItemConstructorOptions[] = [
      ...this.getModeMenuItems(),
      ...(pet ? [this.windows.dialogMenu(), ...this.windows.desktopMenu()] : []),
      { type: 'separator' },
      ...(pet && this.configFiles.length ? [{
        label: '切换角色',
        submenu: this.configFiles.map((config) => ({
          label: config.name,
          click: () => this.windows.getWindow()?.webContents.send('switch-character', config.filename),
        })),
      }] : []),
      ...pick('pet-character'),
      ...(pet
        ? [
            { type: 'separator' as const },
            { label: '滚轮缩放开关', click: send('toggle-scroll-to-resize') },
            { label: '鼠标穿透开关', click: send('toggle-force-ignore-mouse') },
            {
              label: '重新加载桌宠',
              click: () =>
                petWindows().forEach(async (win) => {
                  await win.webContents.session.clearCache();
                  if (!win.isDestroyed()) win.webContents.reloadIgnoringCache();
                }),
            },
          ]
        : []),
    ];
    const identity = identityMenu();
    if (Array.isArray(identity.submenu)) identity.submenu.splice(2, 0, shared);
    if (Array.isArray(access.submenu)) access.submenu.push({ type: 'separator' }, approval);
    const win = this.windows.getWindow();
    const visible = win && win.isVisible() && !win.isMinimized();
    return Menu.buildFromTemplate([
      this.versionItem(),
      this.management.statusItem(),
      { type: 'separator' },
      visible
        ? { label: '隐藏桌宠', click: () => this.windows.getWindow()?.hide() }
        : { label: '显示桌宠', click: () => this.windows.show() },
      { label: '查询对话历史…', click: () => void openHistory() },
      { label: !visible && this.pending() ? '任务面板… · 待处理' : '任务面板…', click: () => {
        this.windows.show();
        this.windows.getWindow()?.webContents.send('show-task-panel');
      } },
      this.models.menu(),
      { type: 'separator' },
      { label: '桌宠与窗口', submenu: view },
      this.windows.shortcutMenuItem(),
      { type: 'separator' },
      ...this.voiceMenus(pick('pet-voice')),
      identity,
      access,
      { type: 'separator' },
      this.management.resourceItem(
        resources.filter((item) => !['pet-voice', 'pet-character'].includes(item.id || '')),
      ),
      this.management.serviceItem(),
      { type: 'separator' },
      this.management.exitItem(),
    ]);
  }

  private focusMenu(sender: Electron.WebContents): MenuItemConstructorOptions[] {
    if (this.attention?.speaker !== 'owner') return [];
    const action = (label: string, command: string, minutes?: number) => ({
      label,
      click: () => {
        const win = this.windows.getWindow();
        if (!win || win.webContents !== sender || this.attention?.speaker !== 'owner') return;
        if (command === 'custom') {
          win.setFocusable(true);
          win.focus();
        }
        sender.send('companion-focus', command, minutes);
      },
    });
    const f = this.focus;
    const ms = f?.until ? Math.max(0, f.until - Date.now()) : f?.remaining ?? 0;
    const seconds = Math.ceil(ms / 1000);
    const time = Math.floor(seconds / 60) + ' 分 ' + seconds % 60 + ' 秒';
    return [{
      label: !f ? '开始专注' : ms ? (f.until ? '专注中 · ' : '已暂停 · ') + time : '专注已结束',
      submenu: !f ? [
        ...[5, 15, 30, 60].map(n => action(n === 60 ? '1 小时' : n + ' 分钟', 'start', n)),
        action('自定义时长…', 'custom'),
      ] : [
        ms ? (f.until ? action('暂停', 'pause') : action('继续', 'resume'))
          : action('继续专注', 'start', f.duration),
        action('结束', 'end'),
      ],
    }];
  }

  getContextMenuItems(event: Electron.IpcMainEvent): MenuItemConstructorOptions[] {
    const send = (channel: string) => () => event.sender.send(channel);
    const pet = this.currentMode === 'pet';
    return [
      { label: '麦克风开关', click: send('mic-toggle') },
      { label: '停止本轮朗读', click: this.readingAction('stop') },
      { label: '中断任务', click: send('interrupt') },
      ...this.focusMenu(event.sender),
      { type: 'separator' },
      { label: '查询对话历史…', click: () => void openHistory() },
      pet ? this.windows.dialogMenu() : { label: '任务面板…', click: send('show-task-panel') },
      { type: 'separator' },
      { label: '隐藏桌宠', click: () => this.windows.getWindow()?.hide() },
    ];
  }

  private setupContextMenu(): void {
    const observed = new WeakSet<Electron.WebContents>();
    const reminders = new ReminderConfirmation(
      async uid => await canManageMemory() && this.attention?.speaker === 'owner' && this.attention.uid === uid,
      async request => JSON.parse(await helper('reminders', Buffer.from(JSON.stringify(request)), 90000)),
    );
    ipcMain.handle('local-reminder', ({ sender, senderFrame }, request) => {
      const win = this.windows.getWindow();
      if (win?.webContents !== sender || senderFrame !== sender.mainFrame || !win.isVisible() ||
          this.attention?.speaker !== 'owner' || request?.uid !== this.attention.uid) return { status: 'owner' };
      if (request?.op === 'open') return shell.openPath('/System/Applications/Reminders.app');
      return reminders.handle(request);
    });
    ipcMain.on('focus-state', ({ sender }, focus) => {
      if (this.windows.getWindow()?.webContents === sender) this.focus = focus;
    });
    ipcMain.on('task-attention', ({ sender }, state) => {
      if (this.windows.getWindow()?.webContents !== sender) return;
      if (!observed.has(sender)) {
        observed.add(sender);
        const clear = () => {
          this.focus = undefined;
          reminders.reset();
          this.attention = undefined;
          this.updateTrayMenu();
        };
        sender.on('did-start-loading', clear);
        sender.once('destroyed', clear);
      }
      if (this.attention?.uid !== state?.uid || state?.speaker !== 'owner') reminders.reset();
      this.attention = typeof state?.speaker === 'string' && typeof state.uid === 'string'
        ? { speaker: state.speaker, uid: state.uid, unread: state.unread === true } : undefined;
      this.updateTrayMenu();
    });
    ipcMain.on('task-history-open', (event, target) => {
      if (!petWindows().some((w) => w.webContents === event.sender)) return;
      if (!target) void openHistory();
      else if (/^session-[a-f0-9-]{36}$/.test(target.uid) && /^[\w.:-]{1,128}$/.test(target.inputId))
        void openHistory({ uid: target.uid, inputId: target.inputId });
    });
    ipcMain.on('history-saved', (event, uid) => {
      if (petWindows().some((w) => w.webContents === event.sender)) historySaved(uid);
    });
    ipcMain.on('reading-state', (event, state) => {
      if (!petWindows().some((w) => w.webContents === event.sender)) return;
      this.reading = state;
      this.updateTrayMenu();
    });
    ipcMain.handle('reading-visible', (event) =>
      petWindows().some((w) => w.webContents === event.sender && w.isVisible() && !w.isMinimized()),
    );
    ipcMain.handle('companion-activity', async (event) => {
      if (!petWindows().some((w) => w.webContents === event.sender)) return 'unknown';
      if (powerMonitor.getSystemIdleState(1) === 'locked') return 'locked';
      const idle = powerMonitor.getSystemIdleTime();
      if (idle >= 900) return 'away';
      if (await inFullscreen()) return 'fullscreen';
      return idle < 12 ? 'active' : idle >= 180 ? 'resting' : 'unknown';
    });
    ipcMain.on('companion-feature-state', (event, duplex, proactive, publicGreetings) => {
      if (!petWindows().some((w) => w.webContents === event.sender)) return;
      this.duplex = duplex === true;
      this.proactive = proactive === true;
      this.publicGreetings = publicGreetings === true;
      this.updateTrayMenu();
    });
    const lock = (paused: boolean) =>
      petWindows().forEach((w) => {
        if (paused) w.webContents.send('end-voice-session');
        w.webContents.send('companion-locked', paused);
      });
    powerMonitor.on('lock-screen', () => lock(true));
    powerMonitor.on('unlock-screen', () => lock(false));
    powerMonitor.on('suspend', () => lock(true));
    powerMonitor.on('resume', () => {
      lock(powerMonitor.getSystemIdleState(1) === 'locked');
      void this.management.check();
    });
    ipcMain.on('show-context-menu', (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win) {
        const screenPoint = screen.getCursorScreenPoint();
        const origin = win.getContentBounds();
        const menu = Menu.buildFromTemplate(this.getContextMenuItems(event));
        menu.popup({
          window: win,
          x: Math.round(screenPoint.x - origin.x),
          y: Math.round(screenPoint.y - origin.y),
        });
      }
    });
  }

  restoreMode(mode: 'window' | 'pet'): void {
    this.currentMode = mode;
    this.updateTrayMenu();
  }

  setMode(mode: 'window' | 'pet'): void {
    // console.log('Setting mode from', this.currentMode, 'to', mode)
    this.currentMode = mode;
    this.windows.setWindowMode(mode);
    this.updateTrayMenu();
  }

  destroy(): void {
    this.models.dispose();
    this.management.dispose();
    this.tray?.destroy();
    this.tray = null;
  }

  updateConfigFiles(files: ConfigFile[]): void {
    this.configFiles = files;
    this.updateTrayMenu();
  }

  updateMenuState(state: Partial<MenuState>): void {
    this.menuState = { ...this.menuState, ...state };
  }

  getMenuState(): MenuState {
    return this.menuState;
  }
}
