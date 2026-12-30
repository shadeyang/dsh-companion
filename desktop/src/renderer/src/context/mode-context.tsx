import React, { createContext, useContext, useState, useEffect } from 'react';
import { modelPrefs } from '@/utils/pet-settings';
import { useTranslation } from 'react-i18next';
import { showBubbleToast } from '../components/ui/bubble-toast';

export type ModeType = 'window' | 'pet';

interface ModeContextType {
  mode: ModeType;
  setMode: (mode: ModeType) => void;
  isElectron: boolean;
}

const ModeContext = createContext<ModeContextType | undefined>(undefined);

export const ModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation();
  const [mode, setModeState] = useState<ModeType>(()=>(window.api as any)?.initialMode?.()==='window'?'window':'pet');
  const isElectron = window.api !== undefined;

  const setMode = (newMode: ModeType) => {
    if (newMode === 'pet' && !isElectron) {
      showBubbleToast(t('mode.petModeUnavailable'), 'info', 2000);
      return;
    }

    // Electron-specific mode change
    if (isElectron && window.api) {
      (window.api as any).setMode(newMode);
    } else {
      setModeState(newMode);
    }
  };

  // Listen for mode changes from main process
  useEffect(() => {
    if (isElectron && window.electron) {
      const handlePreModeChange = (_event: any, newMode: ModeType) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            window.electron?.ipcRenderer.send('renderer-ready-for-mode-change', newMode);
          });
        });
      };

      const handleModeChanged = (_event: any, newMode: ModeType) => {
        console.log('[ModeContext] Received mode-changed:', newMode);
        setModeState(newMode);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            window.electron?.ipcRenderer.send('mode-change-rendered');
          });
        });
      };

      // 接收主进程发送的当前模式
      const handleCurrentMode = (_event: any, currentMode: ModeType) => {
        console.log('[ModeContext] Received current-mode:', currentMode);
        setModeState(currentMode);
      };

      window.electron.ipcRenderer.on('pre-mode-changed', handlePreModeChange);
      window.electron.ipcRenderer.on('mode-changed', handleModeChanged);
      window.electron.ipcRenderer.on('current-mode', handleCurrentMode);

      // 通知主进程渲染器已准备好
      window.electron.ipcRenderer.send('renderer-ready');

      return () => {
        if (window.electron) {
          window.electron.ipcRenderer.removeListener('pre-mode-changed', handlePreModeChange);
          window.electron.ipcRenderer.removeListener('mode-changed', handleModeChanged);
          window.electron.ipcRenderer.removeListener('current-mode', handleCurrentMode);
        }
      };
    }
    return undefined;
  }, [isElectron]);

  // Sync Live2D model offset with mode
  useEffect(() => {
    const isPet = mode === 'pet';
    (window as any).__petOffsetEnabled = isPet;

    const manager = (window as any).getLive2DManager?.();
    if (manager?.setPetOffset) {
      manager.setPetOffset(isPet);
      const model = manager.getModel?.(0);
      model?.interactionView.invalidatePlacement();
      const matrix=model?._modelMatrix?.getArray();
      const pos=modelPrefs((window as any).__companionModel).position;
      if (matrix) {
        matrix[12]=isPet ? (pos?.x ?? 1.5) : 0;
        matrix[13]=isPet ? (pos?.y ?? -0.8) : 0;
      }
    }
  }, [mode]);

  return (
    <ModeContext.Provider value={{ mode, setMode, isElectron }}>
      {children}
    </ModeContext.Provider>
  );
};

export const useMode = (): ModeContextType => {
  const context = useContext(ModeContext);
  if (context === undefined) {
    throw new Error('useMode must be used within a ModeProvider');
  }
  return context;
};
