/* eslint-disable no-use-before-define */
import {
  createContext,
  useContext,
  useRef,
  useState,
  useCallback,
  useEffect,
  useReducer,
  useMemo,
} from 'react';
import { useTranslation } from 'react-i18next';
import { MicVAD } from '@ricky0123/vad-web';
import { useInterrupt } from '@/components/canvas/live2d';
import { audioManager } from '@/utils/audio-manager';
import { audioTaskQueue } from '@/utils/task-queue';
import { useSendAudio } from '@/hooks/utils/use-send-audio';
import { SubtitleContext } from './subtitle-context';
import { AiStateContext, AiState } from './ai-state-context';
import { useLocalStorage } from '@/hooks/utils/use-local-storage';
import { toaster } from '@/components/ui/toaster';
import { showBubbleToast } from '@/components/ui/bubble-toast';

/**
 * VAD settings configuration interface
 * @interface VADSettings
 */
export interface VADSettings {
  /** Threshold for positive speech detection (0-100) */
  positiveSpeechThreshold: number;

  /** Threshold for negative speech detection (0-100) */
  negativeSpeechThreshold: number;

  /** Number of frames for speech redemption */
  redemptionFrames: number;
}

/**
 * VAD context state interface
 * @interface VADState
 */
interface VADState {
  /** Auto stop mic feature state */
  autoStopMic: boolean;

  /** Microphone active state */
  micOn: boolean;
  voiceActive: boolean;
  replyStarted: (id?: string) => void;
  replyEnded: (id?: string) => void;

  /** Set microphone state */
  setMicOn: (value: boolean) => void;

  /** Set Auto stop mic state */
  setAutoStopMic: (value: boolean) => void;

  /** Start microphone and VAD */
  startMic: () => Promise<void>;

  /** Stop microphone and VAD */
  stopMic: () => void;

  /** Previous speech probability value */
  previousTriggeredProbability: number;

  /** Set previous speech probability */
  setPreviousTriggeredProbability: (value: number) => void;

  /** VAD settings configuration */
  settings: VADSettings;

  /** Update VAD settings */
  updateSettings: (newSettings: VADSettings) => void;

  /** Auto start microphone when AI starts speaking */
  autoStartMicOn: boolean;

  /** Set auto start microphone state */
  setAutoStartMicOn: (value: boolean) => void;

  /** Auto start microphone when conversation ends */
  autoStartMicOnConvEnd: boolean;

  /** Set auto start microphone when conversation ends state */
  setAutoStartMicOnConvEnd: (value: boolean) => void;
}

/**
 * Default values and constants
 */
const DEFAULT_VAD_SETTINGS: VADSettings = {
  positiveSpeechThreshold: 50,
  negativeSpeechThreshold: 35,
  redemptionFrames: 35,
};

const DEFAULT_VAD_STATE = {
  micOn: false,
  autoStopMic: false,
  autoStartMicOn: false,
  autoStartMicOnConvEnd: true,
};

/**
 * Create the VAD context
 */
export const VADContext = createContext<VADState | null>(null);

/**
 * VAD Provider Component
 * Manages voice activity detection and microphone state
 *
 * @param {Object} props - Provider props
 * @param {React.ReactNode} props.children - Child components
 */
export function VADProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  // Refs for VAD instance and state
  const vadRef = useRef<MicVAD | null>(null);
  const previousTriggeredProbabilityRef = useRef(0);
  const previousAiStateRef = useRef<AiState>('idle');

  // Persistent state management
  const [micOn, setMicOn] = useState(false);
  // User intent lasts through the reply but never through a reload or disconnect.
  const [voiceActive, setVoiceActive] = useState(false);
  const active = useRef(false);
  const pendingMic = useRef(false);
  const waiting = useRef(false);
  const reply = useRef<string>();
  const resumeTimer = useRef<ReturnType<typeof setTimeout>>();
  const startRef = useRef<(resume: boolean) => Promise<void>>();
  const micGeneration = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const autoStopMicRef = useRef(true);
  const [autoStopMic, setAutoStopMicState] = useLocalStorage(
    'autoStopMic',
    DEFAULT_VAD_STATE.autoStopMic,
  );
  const [settings, setSettings] = useLocalStorage<VADSettings>('vadSettings', DEFAULT_VAD_SETTINGS);
  const [autoStartMicOn, setAutoStartMicOnState] = useLocalStorage(
    'autoStartMicOn',
    DEFAULT_VAD_STATE.autoStartMicOn,
  );
  const autoStartMicRef = useRef(false);
  const [autoStartMicOnConvEnd, setAutoStartMicOnConvEndState] = useLocalStorage(
    'companion.voiceFollowUp',
    DEFAULT_VAD_STATE.autoStartMicOnConvEnd,
  );
  const autoStartMicOnConvEndRef = useRef(false);

  // Force update mechanism for ref updates
  const [, forceUpdate] = useReducer((x) => x + 1, 0);

  // External hooks and contexts
  const { interrupt } = useInterrupt();
  const { sendAudioPartition } = useSendAudio();
  const { setSubtitleText } = useContext(SubtitleContext)!;
  const { aiState, setAiState } = useContext(AiStateContext)!;

  // Refs for callback stability
  const interruptRef = useRef(interrupt);
  const sendAudioPartitionRef = useRef(sendAudioPartition);
  const aiStateRef = useRef<AiState>(aiState);
  const setSubtitleTextRef = useRef(setSubtitleText);
  const setAiStateRef = useRef(setAiState);

  const isProcessingRef = useRef(false);

  // Update refs when dependencies change
  useEffect(() => {
    aiStateRef.current = aiState;
  }, [aiState]);

  useEffect(() => {
    interruptRef.current = interrupt;
  }, [interrupt]);

  useEffect(() => {
    sendAudioPartitionRef.current = sendAudioPartition;
  }, [sendAudioPartition]);

  useEffect(() => {
    setSubtitleTextRef.current = setSubtitleText;
  }, [setSubtitleText]);

  useEffect(() => {
    setAiStateRef.current = setAiState;
  }, [setAiState]);

  useEffect(() => {
    autoStopMicRef.current = autoStopMic;
  }, [autoStopMic]);

  useEffect(() => {
    autoStartMicRef.current = autoStartMicOn;
  }, [autoStartMicOn]);

  useEffect(() => {
    autoStartMicOnConvEndRef.current = autoStartMicOnConvEnd;
  }, [autoStartMicOnConvEnd]);

  /**
   * Update previous triggered probability and force re-render
   */
  const setPreviousTriggeredProbability = useCallback((value: number) => {
    previousTriggeredProbabilityRef.current = value;
    forceUpdate();
  }, []);

  /**
   * Handle speech start event (initial detection)
   */
  const distinct = useRef(0);
  const confirmed = useRef(false);
  const real = useRef(false);
  const handleSpeechStart = useCallback(() => {
    previousAiStateRef.current = aiStateRef.current;
    isProcessingRef.current = true;
    real.current = false;
    confirmed.current = false;
  }, []);

  const acceptVoice = useCallback(() => {
    if (!isProcessingRef.current || confirmed.current || !real.current) return;
    if (!autoStopMicRef.current && distinct.current < 4) return;
    confirmed.current = true;
    if (reply.current || aiStateRef.current === 'thinking-speaking') {
      interruptRef.current(true, true);
    }
    aiStateRef.current = 'listening';
    setAiStateRef.current('listening');
  }, []);

  const handleSpeechRealStart = useCallback(() => {
    real.current = true;
    acceptVoice();
  }, [acceptVoice]);

  const handleFrameProcessed = useCallback(
    (probs: { isSpeech: number }, frame: Float32Array) => {
      if (!autoStopMicRef.current) {
        const voiced = probs.isSpeech >= settings.positiveSpeechThreshold / 100;
        // MicVAD enqueues this frame after invoking onFrameProcessed.
        // Erase matched playback from both the pre-roll and the ASR segment.
        if (audioManager.isEcho(frame)) {
          frame.fill(0);
          distinct.current = 0;
        } else if (voiced) {
          distinct.current++;
          acceptVoice();
        } else if (!confirmed.current) distinct.current = Math.max(0, distinct.current - 1);
      }
      if (probs.isSpeech > previousTriggeredProbabilityRef.current) {
        setPreviousTriggeredProbability(probs.isSpeech);
      }
    },
    [acceptVoice, settings],
  );

  const resetDetection = useCallback(() => {
    distinct.current = 0;
    confirmed.current = false;
    real.current = false;
    isProcessingRef.current = false;
    setPreviousTriggeredProbability(0);
  }, []);

  const handleSpeechEnd = useCallback(
    (audio: Float32Array) => {
      if (!confirmed.current || !isProcessingRef.current || !active.current) {
        resetDetection();
        return;
      }
      resetDetection();
      audioTaskQueue.clearQueue();
      if (autoStopMicRef.current) pauseForReply();
      aiStateRef.current = 'thinking-speaking';
      setAiStateRef.current('thinking-speaking');
      sendAudioPartitionRef.current(audio);
    },
    [resetDetection],
  );

  const handleVADMisfire = useCallback(() => {
    resetDetection();
  }, [resetDetection]);

  const updateSettings = useCallback((newSettings: VADSettings) => {
    setSettings(newSettings);
    vadRef.current?.setOptions({
      positiveSpeechThreshold: newSettings.positiveSpeechThreshold / 100,
      negativeSpeechThreshold: newSettings.negativeSpeechThreshold / 100,
      redemptionFrames: newSettings.redemptionFrames,
    });
  }, []);

  /**
   * Initialize new VAD instance
   */
  const initVAD = async (stream: MediaStream, generation: number) => {
    // Get libs path from main process (works in both dev and production)
    let libsPath = './libs/';
    try {
      if (window.api?.getLibsPath) {
        const resolvedPath = await window.api.getLibsPath();
        // Convert to file:// URL for Electron
        if (resolvedPath.startsWith('/')) {
          libsPath = `file://${resolvedPath}/`;
        } else {
          libsPath = resolvedPath;
        }
        console.log('VAD libs path resolved to:', libsPath);
      }
    } catch (error) {
      console.warn('Failed to get libs path from main process, using default:', error);
    }

    return MicVAD.new({
      stream,
      model: 'v5',
      ortConfig: (runtime) => { runtime.env.wasm.numThreads = 1; runtime.env.wasm.simd = true; },
      preSpeechPadFrames: 10,
      minSpeechFrames: 5,
      positiveSpeechThreshold: settings.positiveSpeechThreshold / 100,
      negativeSpeechThreshold: settings.negativeSpeechThreshold / 100,
      redemptionFrames: settings.redemptionFrames,
      baseAssetPath: libsPath,
      onnxWASMBasePath: libsPath,
      onSpeechStart: () => {
        if (generation === micGeneration.current) handleSpeechStart();
      },
      onSpeechRealStart: () => {
        if (generation === micGeneration.current) handleSpeechRealStart();
      },
      onFrameProcessed: (value, frame) => {
        if (generation === micGeneration.current) handleFrameProcessed(value, frame);
      },
      onSpeechEnd: (value) => {
        if (generation === micGeneration.current) handleSpeechEnd(value);
      },
      onVADMisfire: () => {
        if (generation === micGeneration.current) handleVADMisfire();
      },
    });
  };

  const releaseMic = useCallback((pause = false) => {
    ++micGeneration.current;
    resetDetection();
    const vad = vadRef.current;
    vadRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    window.electron?.ipcRenderer.send(pause ? 'companion-mic-pause' : 'companion-mic-stop');
    if (vad) {
      vad.pause();
      vad.destroy();
    }
    setPreviousTriggeredProbability(0);
    setMicOn(false);
  }, []);

  const stopMic = useCallback(() => {
    clearTimeout(resumeTimer.current);
    waiting.current = false;
    active.current = false;
    reply.current = undefined;
    setVoiceActive(false);
    releaseMic();
  }, [releaseMic]);

  const pauseForReply = useCallback(() => {
    if (!active.current) return;
    if (!autoStartMicOnConvEndRef.current && !autoStartMicRef.current) {
      stopMic();
      return;
    }
    waiting.current = true;
    releaseMic(true);
  }, [releaseMic, stopMic]);

  const openMic = useCallback(
    async (resume: boolean) => {
      if (pendingMic.current || vadRef.current || (resume && !active.current)) return;
      pendingMic.current = true;
      const generation = ++micGeneration.current;
      const stale = () => generation !== micGeneration.current;
      try {
        if (
          window.electron &&
          !(await window.electron.ipcRenderer.invoke('companion-microphone', resume))
        ) {
          if (!stale()) {
            stopMic();
            showBubbleToast('麦克风未开启，可从桌宠菜单「系统设置 · 麦克风」检查权限', 'info', 4500);
          }
          return;
        }
        if (stale()) return;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            autoGainControl: true,
            noiseSuppression: true,
          },
          video: false,
        });
        if (stale()) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const vad = await initVAD(stream, generation);
        if (stale()) {
          vad.destroy();
          return;
        }
        vadRef.current = vad;
        active.current = true;
        waiting.current = false;
        setVoiceActive(true);
        vad.start();
        setMicOn(true);
        if (!autoStopMicRef.current && !resume)
          showBubbleToast('全双工已开启，回答时可以直接插话', 'info', 2500);
      } catch (error) {
        if (!stale()) {
          stopMic();
          console.error('Failed to start VAD:', error);
          showBubbleToast(
            '语音输入启动失败，请检查输入设备和「系统设置 · 麦克风」',
            'error',
            4000,
          );
        }
      } finally {
        pendingMic.current = false;
      }
    },
    [settings, stopMic],
  );
  startRef.current = openMic;
  const startMic = useCallback(() => openMic(false), [openMic]);

  const replyStarted = useCallback(
    (id?: string) => {
      clearTimeout(resumeTimer.current);
      reply.current = id;
      if (active.current && autoStopMicRef.current && !waiting.current) pauseForReply();
    },
    [pauseForReply],
  );

  const replyEnded = useCallback(
    (id?: string) => {
      if (!id || id !== reply.current) return;
      reply.current = undefined;
      if (!active.current) return;
      if (!waiting.current) {
        if (
          !autoStopMicRef.current &&
          !autoStartMicOnConvEndRef.current &&
          !isProcessingRef.current
        )
          stopMic();
        return;
      }
      if (
        !(aiStateRef.current === 'interrupted'
          ? autoStartMicRef.current
          : autoStartMicOnConvEndRef.current)
      ) {
        stopMic();
        return;
      }
      // Let output buffers drain. A stop, a new reply or a changed session cancels this timer.
      const generation = micGeneration.current;
      resumeTimer.current = setTimeout(() => {
        if (
          generation === micGeneration.current &&
          active.current &&
          waiting.current &&
          !reply.current
        )
          void startRef.current?.(true);
      }, 180);
    },
    [stopMic],
  );

  useEffect(() => {
    const end = () => {
      if (active.current || pendingMic.current) stopMic();
    };
    window.electron?.ipcRenderer.on('end-voice-session', end);
    window.addEventListener('pagehide', end);
    return () => {
      window.electron?.ipcRenderer.removeAllListeners('end-voice-session');
      window.removeEventListener('pagehide', end);
      clearTimeout(resumeTimer.current);
    };
  }, [stopMic]);

  /**
   * Set Auto stop mic state
   */
  const setAutoStopMic = useCallback((value: boolean) => {
    if (value !== autoStopMicRef.current && active.current) {
      stopMic();
      showBubbleToast('语音模式已切换，请点击麦克风重新开始对话', 'info', 3000);
    }
    autoStopMicRef.current = value;
    setAutoStopMicState(value);
    forceUpdate();
  }, []);

  const setAutoStartMicOn = useCallback((value: boolean) => {
    autoStartMicRef.current = value;
    setAutoStartMicOnState(value);
    forceUpdate();
  }, []);

  const setAutoStartMicOnConvEnd = useCallback((value: boolean) => {
    autoStartMicOnConvEndRef.current = value;
    if (!value && waiting.current) stopMic();
    setAutoStartMicOnConvEndState(value);
    forceUpdate();
  }, []);

  // Memoized context value
  const contextValue = useMemo(
    () => ({
      autoStopMic,
      micOn,
      voiceActive,
      replyStarted,
      replyEnded,
      setMicOn,
      setAutoStopMic,
      startMic,
      stopMic,
      previousTriggeredProbability: previousTriggeredProbabilityRef.current,
      setPreviousTriggeredProbability,
      settings,
      updateSettings,
      autoStartMicOn,
      setAutoStartMicOn,
      autoStartMicOnConvEnd,
      setAutoStartMicOnConvEnd,
    }),
    [
      autoStopMic,
      autoStartMicOn,
      autoStartMicOnConvEnd,
      micOn,
      voiceActive,
      replyStarted,
      replyEnded,
      startMic,
      stopMic,
      settings,
      updateSettings,
    ],
  );

  return <VADContext.Provider value={contextValue}>{children}</VADContext.Provider>;
}

/**
 * Custom hook to use the VAD context
 * @throws {Error} If used outside of VADProvider
 */
export function useVAD() {
  const context = useContext(VADContext);

  if (!context) {
    throw new Error('useVAD must be used within a VADProvider');
  }

  return context;
}
