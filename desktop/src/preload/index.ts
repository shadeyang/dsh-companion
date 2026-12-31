/* eslint-disable @typescript-eslint/ban-ts-comment */
import electron from 'electron';
import { openCompanionSocket } from './companion-socket';
import type { ModelAPI, ModelState } from './chat-models';
const { contextBridge, ipcRenderer } = electron;
import { electronAPI } from '@electron-toolkit/preload';
import { ConfigFile } from '../main/menu-manager';

declare global {
  interface Window {
    electron: typeof electronAPI;
    // @ts-ignore
    api: typeof api;
  }
}

const chat: ModelAPI = {
  chatModels: (action) => ipcRenderer.invoke('chat-models', action),
  onChatModels: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, state: ModelState) => callback(state);
    ipcRenderer.on('chat-models-changed', handler);
    return () => { ipcRenderer.removeListener('chat-models-changed', handler); };
  },
};

let visible = true;
let paused = false;
const renderListeners = new Set<(value: boolean) => void>();
const notifyVisibility = () => renderListeners.forEach((fn) => fn(visible && !paused));
ipcRenderer.on('companion-render-visible', (_, value) => {
  visible = value === true;
  notifyVisibility();
});
ipcRenderer.on('companion-locked', (_, value) => {
  paused = value === true;
  notifyVisibility();
});

const api = {
  onCompanionLocked(fn: (value: boolean) => void) {
    const handler = (_: Electron.IpcRendererEvent, value: boolean) => fn(value === true);
    ipcRenderer.on('companion-locked', handler);
    fn(paused);
    return () => { ipcRenderer.removeListener('companion-locked', handler); };
  },
  onRenderVisibility(fn: (value: boolean) => void) {
    renderListeners.add(fn);
    fn(visible && !paused);
    return () => { renderListeners.delete(fn); };
  },
  ...chat,
  onPetInteraction: (callback: (name: string, data: unknown) => void) => {
    const handler = (_: Electron.IpcRendererEvent, name: string, data: unknown) => callback(name, data);
    ipcRenderer.on('companion-interaction', handler);
    return () => { ipcRenderer.removeListener('companion-interaction', handler); };
  },
  getPetMouse: () => ipcRenderer.sendSync('get-pet-mouse'),
  petDisplay: () => ipcRenderer.sendSync('get-pet-display'),
  petDialogSettings: (settings?: { visible: boolean; auto?: boolean; position?: { x: number; y: number; width: number; height: number } }, displayId?: number) =>
    ipcRenderer.sendSync('pet-dialog-settings', settings, displayId),
  initialMode: () => ipcRenderer.sendSync('get-current-mode'),
  openCompanionSocket,
  setIgnoreMouseEvents: (ignore: boolean) => {
    ipcRenderer.send('set-ignore-mouse-events', ignore);
  },
  toggleForceIgnoreMouse: () => {
    ipcRenderer.send('toggle-force-ignore-mouse');
  },
  onForceIgnoreMouseChanged: (callback: (isForced: boolean) => void) => {
    const handler = (_event: any, isForced: boolean) => callback(isForced);
    ipcRenderer.on('force-ignore-mouse-changed', handler);
    return () => ipcRenderer.removeListener('force-ignore-mouse-changed', handler);
  },
  showContextMenu: () => {
    console.log('Preload showContextMenu');
    ipcRenderer.send('show-context-menu');
  },
  onModeChanged: (callback: (mode: string) => void) => {
    ipcRenderer.on('mode-changed', (_, mode) => callback(mode));
  },
  onMicToggle: (callback: () => void) => {
    const handler = (_event: any) => callback();
    ipcRenderer.on('mic-toggle', handler);
    return () => ipcRenderer.removeListener('mic-toggle', handler);
  },
  onInterrupt: (callback: () => void) => {
    const handler = (_event: any) => callback();
    ipcRenderer.on('interrupt', handler);
    return () => ipcRenderer.removeListener('interrupt', handler);
  },
  updateComponentHover: (componentId: string, isHovering: boolean) => {
    ipcRenderer.send('update-component-hover', componentId, isHovering);
  },
  setDisconnectedMode: (disconnected: boolean) => {
    ipcRenderer.send('set-disconnected-mode', disconnected);
  },
  onToggleInputSubtitle: (callback: () => void) => {
    const handler = (_event: any) => callback();
    ipcRenderer.on('toggle-input-subtitle', handler);
    return () => ipcRenderer.removeListener('toggle-input-subtitle', handler);
  },
  onToggleScrollToResize: (callback: () => void) => {
    const handler = (_event: any) => callback();
    ipcRenderer.on('toggle-scroll-to-resize', handler);
    return () => ipcRenderer.removeListener('toggle-scroll-to-resize', handler);
  },
  onSwitchCharacter: (callback: (filename: string) => void) => {
    const handler = (_event: any, filename: string) => callback(filename);
    ipcRenderer.on('switch-character', handler);
    return () => ipcRenderer.removeListener('switch-character', handler);
  },
  setMode: (mode: 'window' | 'pet') => {
    ipcRenderer.send('pre-mode-changed', mode);
  },
  getConfigFiles: () => ipcRenderer.invoke('get-config-files'),
  updateConfigFiles: (files: ConfigFile[]) => {
    ipcRenderer.send('update-config-files', files);
  },
  updateMenuState: (state: {
    micEnabled?: boolean;
    scrollToResize?: boolean;
    inputSubtitleVisible?: boolean;
    forceIgnoreMouse?: boolean;
    currentCharacter?: string;
  }) => {
    ipcRenderer.send('update-menu-state', state);
  },
  startWindowDrag: () => {
    ipcRenderer.send('window-start-drag');
  },
  quit: () => {
    ipcRenderer.send('app-quit');
  },
  getLibsPath: () => ipcRenderer.invoke('get-libs-path'),
};

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', {
      ...electronAPI,
      ipcRenderer: {
        invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
        on: (channel, func) => ipcRenderer.on(channel, func),
        once: (channel, func) => ipcRenderer.once(channel, func),
        removeListener: (channel, func) => ipcRenderer.removeListener(channel, func),
        removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
        send: (channel, ...args) => ipcRenderer.send(channel, ...args),
      },
      process: {
        platform: process.platform,
      },
    });
    contextBridge.exposeInMainWorld('api', api);
  } catch (error) {
    console.error(error);
  }
} else {
  window.electron = electronAPI;
  (window as any).api = api;
}
