import { installPlans, usePlans } from '@/services/plans';
import {
  createContext,
  useContext,
  ReactNode,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import { useLocalStorage } from '@/hooks/utils/use-local-storage';
import { useWebSocket } from './websocket-context';
import { useVAD } from './vad-context';
import { useAiState, AiStateEnum } from '@/context/ai-state-context';

interface ProactiveSpeakSettings {
  allowButtonTrigger: boolean;
  allowProactiveSpeak: boolean;
  idleSecondsToSpeak: number;
  onIdle: boolean;
  dailyLimit: number;
  dailyCallLimit: number;
  adaptive: boolean;
  cooldownMinutes: number;
  allowOthers: boolean;
  daily: boolean;
  dailyTime: string;
  quietStart: number;
  quietEnd: number;
}

interface ProactiveSpeakContextType {
  settings: ProactiveSpeakSettings;
  updateSettings: (newSettings: ProactiveSpeakSettings) => void;
}

const defaultSettings: ProactiveSpeakSettings = {
  allowProactiveSpeak: false,
  idleSecondsToSpeak: 1800,
  onIdle: true,
  dailyLimit: 3,
  dailyCallLimit: 6,
  adaptive: true,
  cooldownMinutes: 30,
  allowOthers: false,
  daily: false,
  dailyTime: '09:00',
  quietStart: 22,
  quietEnd: 8,
  allowButtonTrigger: false,
};

export const ProactiveSpeakContext = createContext<ProactiveSpeakContextType | null>(null);

export function ProactiveSpeakProvider({ children }: { children: ReactNode }) {
  const [stored, setSettings] = useLocalStorage<ProactiveSpeakSettings>(
    'proactiveSpeakSettings',
    defaultSettings,
  );

  const { aiState } = useAiState();
  const settings = useMemo(
    () => ({
      ...defaultSettings,
      ...stored,
      idleSecondsToSpeak: Math.min(86400, Math.max(30, Number(stored?.idleSecondsToSpeak) || 1800)),
    }),
    [stored],
  );
  const { sendMessage, wsState } = useWebSocket();
  const { voiceActive, autoStopMic, setAutoStopMic } = useVAD();
  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    ipc?.send(
      'companion-feature-state',
      !autoStopMic,
      settings.allowProactiveSpeak,
      settings.allowOthers,
    );
    const toggle = (_event: unknown, key: string, value: boolean) => {
      if (key === 'publicGreetings') setSettings({ ...settings, allowOthers: value });
      if (key === 'duplex') setAutoStopMic(!value);
      if (key === 'proactive') setSettings({ ...settings, allowProactiveSpeak: value });
    };
    ipc?.on('companion-feature', toggle);
    return () => {
      ipc?.removeAllListeners('companion-feature');
    };
  }, [settings, autoStopMic, setAutoStopMic]);
  useEffect(installPlans, []);
  const companionQuiet = usePlans(s => !!(s.focus || s.due || s.preview || s.list || s.custom || s.saving));
  useEffect(() => {
    if (wsState !== 'OPEN') return undefined;
    let current = 0;
    let visible = true;
    const presence = async () => {
      const seq = ++current;
      const ready =
        aiState === AiStateEnum.IDLE &&
        !voiceActive &&
        !document.hidden &&
        !document.querySelector('[role="dialog"][data-state="open"]') &&
        visible &&
        !document.querySelector('[contenteditable=true]:focus') &&
        !document.querySelector<HTMLInputElement>('input:focus,textarea:focus')?.value.trim();
      let activity = 'unknown';
      if (ready && !companionQuiet && settings.allowProactiveSpeak) {
        try {
          activity = await window.electron?.ipcRenderer.invoke('companion-activity');
        } catch {}
      }
      if (seq === current)
        sendMessage({
          ...settings,
          type: 'presence',
          companionQuiet,
          activity,
          ready: ready && activity !== 'locked',
        });
    };
    let timer: ReturnType<typeof setInterval> | undefined;
    const update = (value: boolean) => {
      visible = value;
      clearInterval(timer);
      // Revoke the 13s availability lease immediately, then stop the heartbeat.
      void presence();
      if (visible) timer = setInterval(presence, 5000);
    };
    const offVisibility = window.api?.onRenderVisibility?.(update);
    if (!offVisibility) update(true);
    const events = settings.allowProactiveSpeak
      ? ['visibilitychange', 'focusin', 'focusout', 'input']
      : [];
    events.forEach((e) => document.addEventListener(e, presence));
    return () => {
      current++;
      clearInterval(timer);
      offVisibility?.();
      events.forEach((e) => document.removeEventListener(e, presence));
    };
  }, [settings, voiceActive, aiState, sendMessage, wsState, companionQuiet]);

  const updateSettings = useCallback(
    (newSettings: ProactiveSpeakSettings) => {
      setSettings(newSettings);
    },
    [setSettings],
  );

  const contextValue = useMemo(
    () => ({
      settings,
      updateSettings,
    }),
    [settings, updateSettings],
  );

  return (
    <ProactiveSpeakContext.Provider value={contextValue}>{children}</ProactiveSpeakContext.Provider>
  );
}

export function useProactiveSpeak() {
  const context = useContext(ProactiveSpeakContext);
  if (!context) {
    throw new Error('useProactiveSpeak must be used within a ProactiveSpeakProvider');
  }
  return context;
}
