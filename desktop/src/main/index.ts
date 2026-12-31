import { openMemorySearch } from './identity';
import { setupSpeakers } from './speaker-panel';
/* eslint-disable no-shadow */
import { installVision } from './vision';
import { app, ipcMain, globalShortcut, BrowserWindow } from 'electron';
import { electronApp, optimizer } from '@electron-toolkit/utils';
import { WindowManager } from './window-manager';
import { MenuManager } from './menu-manager';
import { join } from 'path';
import { mkdirSync } from 'node:fs';

import { installPromptGuard } from './prompt';
import { serveApprovals } from './tool-approval';
import { installMicPolicy } from './permissions';
import { portableRoot, startPortable } from './portable';
app.setName('DSH Companion');
if (process.platform === 'darwin') {
  app.setActivationPolicy('accessory');
  app.dock?.hide();
}
const portable = app.isPackaged;
if (portable) {
  process.env.COMPANION_ROOT = portableRoot;
  mkdirSync(join(portableRoot, 'run', 'desktop-profile'), { recursive: true, mode: 0o700 });
}
if (process.env.COMPANION_ROOT) {
  app.setPath('userData', join(process.env.COMPANION_ROOT, 'run', 'desktop-profile'));
}
if (!app.requestSingleInstanceLock()) app.exit();

let windowManager: WindowManager;
let menuManager: MenuManager;
let isQuitting = false;

function setupIPC(): void {
  ipcMain.on('memory-search', (event, query) => {
    if (event.sender === windowManager.getWindow()?.webContents && typeof query === 'string' && query.trim() && query.length <= 80)
      void openMemorySearch(query.trim());
  });
  ipcMain.handle('get-platform', () => process.platform);

  ipcMain.on('set-ignore-mouse-events', (_event, ignore: boolean) => {
    const window = windowManager.getWindow();
    if (window) {
      windowManager.setIgnoreMouseEvents(ignore);
    }
  });

  ipcMain.on('get-current-mode', (event) => {
    event.returnValue = windowManager.getCurrentMode();
  });

  ipcMain.on('pre-mode-changed', (_event, newMode) => {
    if (newMode === 'window' || newMode === 'pet') {
      menuManager.setMode(newMode);
    }
  });

  ipcMain.on('window-minimize', () => {
    windowManager.getWindow()?.minimize();
  });

  ipcMain.on('window-maximize', () => {
    const window = windowManager.getWindow();
    if (window) {
      windowManager.maximizeWindow();
    }
  });

  ipcMain.on('window-close', () => {
    const window = windowManager.getWindow();
    if (window) {
      if (process.platform === 'darwin') {
        window.hide();
      } else {
        window.close();
      }
    }
  });

  ipcMain.on('update-component-hover', (_event, componentId: string, isHovering: boolean) => {
    windowManager.updateComponentHover(componentId, isHovering);
  });

  ipcMain.handle('get-config-files', () => {
    return menuManager.getConfigFiles();
  });

  ipcMain.on('update-config-files', (_event, files) => {
    menuManager.updateConfigFiles(files);
  });

  ipcMain.on('update-menu-state', (_event, state) => {
    menuManager.updateMenuState(state);
  });

  ipcMain.handle('get-libs-path', () => {
    // In production: app.asar.unpacked/out/renderer/libs
    // In development: out/renderer/libs
    if (app.isPackaged) {
      return join(process.resourcesPath, 'app.asar.unpacked', 'out', 'renderer', 'libs');
    }
    return join(__dirname, '..', 'renderer', 'libs');
  });

  ipcMain.on('window-start-drag', () => {
    const wins = [windowManager.getWindow()].filter(Boolean);
    if (wins.length > 0) {
      const win = wins[0];
      win.webContents
        .executeJavaScript(
          "document.body.style.cssText += '-webkit-app-region: drag'; document.documentElement.style.cssText += '-webkit-app-region: drag'",
        )
        .catch(() => {});
      win.webContents
        .executeJavaScript(
          'document.addEventListener("mouseup", () => { document.body.style.cssText = document.body.style.cssText.replace("-webkit-app-region: drag", ""); document.documentElement.style.cssText = document.documentElement.style.cssText.replace("-webkit-app-region: drag", ""); }, { once: true });',
        )
        .catch(() => {});
    }
  });

  ipcMain.on('app-quit', () => {
    isQuitting = true;
    app.quit();
  });
}

app.whenReady().then(async () => {
  if (portable && !(await startPortable())) return;
  electronApp.setAppUserModelId('local.dsh-companion.pet');

  windowManager = new WindowManager(() => menuManager.updateTrayMenu());
  menuManager = new MenuManager(windowManager);

  const window = windowManager.createWindow({
    titleBarOverlay: {
      color: '#111111',
      symbolColor: '#FFFFFF',
      height: 30,
    },
  });
  installPromptGuard(() => windowManager.suspendPetForPrompt(), window);
  window.on('hide', () => {
    if (!window.isDestroyed()) window.webContents.send('end-voice-session');
  });
  installMicPolicy(window);
  installVision(window);
  serveApprovals(process.env.COMPANION_ROOT!, setupSpeakers(window),
    (speaker, uid) => menuManager.pendingApproval(speaker, uid));
  menuManager.createTray();
  if (windowManager.getCurrentMode() === 'window') menuManager.restoreMode('window');
  app.on('before-quit', () => {
    if (!window.isDestroyed()) window.webContents.session.flushStorageData();
  });
  window.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      window.hide();
    }
    return false;
  });

  setupIPC();

  app.on('activate', () => {
    const window = windowManager.getWindow();
    if (window) {
      window.show();
    }
  });

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  menuManager?.destroy();
  globalShortcut.unregisterAll();
});
