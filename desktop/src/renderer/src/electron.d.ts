import { IpcRenderer } from 'electron';

declare global {
  interface Window {
    // Define the structure of the API exposed by your preload script
    electron?: {
      ipcRenderer: IpcRenderer;
      process: {
        platform: string;
      };
      // Add other methods or properties exposed by preload script if any
    };
    // Add other custom window properties if needed
    api?: import('../../preload/chat-models').ModelAPI & {
      openCompanionSocket: typeof import('../../preload/companion-socket').openCompanionSocket
      onCompanionLocked: (callback: (paused: boolean) => void) => () => void
      onRenderVisibility: (callback: (visible: boolean) => void) => () => void
      setDisconnectedMode: (disconnected: boolean) => void
      setIgnoreMouseEvents: (ignore: boolean) => void
      toggleForceIgnoreMouse: () => void
      onForceIgnoreMouseChanged: (callback: (isForced: boolean) => void) => void
      onModeChanged: (callback: (mode: 'pet' | 'window') => void) => void
      showContextMenu: (x?: number, y?: number) => void
      onMicToggle: (callback: () => void) => void
      onInterrupt: (callback: () => void) => void
      updateComponentHover: (componentId: string, isHovering: boolean) => void
      onToggleInputSubtitle: (callback: () => void) => void
      onToggleScrollToResize: (callback: () => void) => void
      onPetInteraction: (callback: (name: string, data: unknown) => void) => () => void
      onSwitchCharacter: (callback: (filename: string) => void) => void
      setMode: (mode: 'window' | 'pet') => void
      getConfigFiles: () => Promise<any>
      updateConfigFiles: (files: any[]) => void
      getLibsPath: () => Promise<string>
    };
  }
}

// Export {} is needed to make this a module
export {};
