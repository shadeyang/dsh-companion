import { taskHistory } from '@/utils/task-history';
import { presence } from '@/utils/live2d-presence';
import { reading, silent, updateReading, replyVisible } from '@/utils/reading';
import { spokenTurn } from '@/utils/spoken-turn';
import {setSpeakers} from '@/components/ui/speaker-picker';
/* eslint-disable no-sparse-arrays */
/* eslint-disable react-hooks/exhaustive-deps */
// eslint-disable-next-line object-curly-newline
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { wsService, MessageEvent } from '@/services/websocket-service';
import {
  WebSocketContext, HistoryInfo, defaultWsUrl, defaultBaseUrl,
} from '@/context/websocket-context';
import { ModelInfo, useLive2DConfig } from '@/context/live2d-config-context';
import { useSubtitle } from '@/context/subtitle-context';
import { audioManager, AudioFeed } from '@/utils/audio-manager';
import { audioTaskQueue } from '@/utils/task-queue';
import { useAudioTask } from '@/components/canvas/live2d';
import { useBgUrl } from '@/context/bgurl-context';
import { useConfig } from '@/context/character-config-context';
import { useChatHistory } from '@/context/chat-history-context';
import { toaster } from '@/components/ui/toaster';
import { showBubbleToast, voiceHint } from '@/components/ui/bubble-toast';
import { useVAD } from '@/context/vad-context';
import { AiState, useAiState } from "@/context/ai-state-context";
import { useLocalStorage } from '@/hooks/utils/use-local-storage';
import { useGroup } from '@/context/group-context';
import { useInterrupt } from '@/hooks/utils/use-interrupt';
import { useBrowser } from '@/context/browser-context';

function WebSocketHandler({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const [wsState, setWsState] = useState<string>('CLOSED');
  const [wsUrl, setWsUrl] = useLocalStorage<string>('wsUrl', defaultWsUrl);
  const [baseUrl, setBaseUrl] = useLocalStorage<string>('baseUrl', defaultBaseUrl);
  const { aiState, setAiState, backendSynthComplete, setBackendSynthComplete } = useAiState();
  const { setModelInfo, modelInfo } = useLive2DConfig();
  const target = useRef<import('@/hooks/utils/use-audio-task').PerformanceTarget>();
  const currentLive = () => (window as any).getLive2DManager?.()?.getModel(0);
  const { setSubtitleText, typeSubtitleText, stopTyping } = useSubtitle();
  const { clearResponse, setForceNewMessage, appendHumanMessage, appendAIMessage, appendOrUpdateToolCallMessage } = useChatHistory();
  const stream = useRef<string>();
  const preview = useRef<string>();
  const playback = useRef({ mode: 'voice', played: false, failed: false, acknowledged: false });
  const captionPart = useRef(-1);
  const feeds = useRef(new Map<number, AudioFeed>());
  const { addAudioTask } = useAudioTask();
  const bgUrlContext = useBgUrl();
  const { confUid, setConfName, setConfUid, setConfigFiles } = useConfig();
  const [pendingModelInfo, setPendingModelInfo] = useState<ModelInfo | undefined>(undefined);
  const { setSelfUid, setGroupMembers, setIsOwner } = useGroup();
  const { stopMic, replyStarted, replyEnded } = useVAD();
  const { interrupt } = useInterrupt();
  const { setBrowserViewData } = useBrowser();

  useEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      const id = stream.current;
      if (id && playback.current.mode !== 'voice') return;
      audioManager.stopCurrentAudioAndLipSync();
      if (preview.current) {
        preview.current = undefined;
        wsService.sendMessage({ type: 'stop-preview' });
      }
      if (!id) return;
      playback.current.mode = 'stopped';
      feeds.current.clear();
      audioTaskQueue.clearQueue();
      spokenTurn.showText(id, 'stopped');
      wsService.sendMessage({ type: 'stop-reading', stream_id: id });
      showBubbleToast('已停止本轮朗读，文字和任务继续', 'info', 2300);
    };
    const sync = () => {
      clearTimeout(timer);
      if (reading.until && reading.until <= Date.now()) updateReading('mute', 0);
      if (reading.until) timer = setTimeout(sync, reading.until - Date.now());
      ipc?.send('reading-state', reading);
      audioManager.configure(reading.volume, reading.speed);
      if (wsState === 'OPEN') wsService.sendMessage({ type: 'reading-mode', text_only: silent() });
      if (silent()) stop();
    };
    const control = (_: unknown, action: string, value?: number) => {
      if (action === 'stop') return stop();
      if (action === 'preview') {
        if (!silent() && !stream.current) {
          preview.current = crypto.randomUUID();
          wsService.sendMessage({ type: 'voice-preview', request_id: preview.current });
        } else showBubbleToast('请先恢复语音并等待回复结束', 'info', 2000);
        return;
      }
      updateReading(action, value);
      sync();
      const label = reading.until ? '临时静音至 ' + new Date(reading.until).toLocaleString('zh-CN')
        : reading.textOnly ? '仅文字模式' : '已启用朗读';
      showBubbleToast(action === 'volume' ? '朗读音量 ' + reading.volume + '%'
        : action === 'speed' ? '下一段语速 ' + reading.speed + '×' : label, 'info', 2400);
    };
    sync();
    ipc?.on('reading-control', control);
    window.addEventListener('stop-reading', stop);
    window.addEventListener('focus', sync);
    return () => {
      clearTimeout(timer);
      ipc?.removeAllListeners('reading-control');
      window.removeEventListener('stop-reading', stop);
      window.removeEventListener('focus', sync);
    };
  }, [wsState]);

  useEffect(() => {
    if (pendingModelInfo && confUid) {
      setModelInfo(pendingModelInfo,true);
      setPendingModelInfo(undefined);
    }
  }, [pendingModelInfo, setModelInfo, confUid]);

  const {
    setCurrentHistoryUid, setMessages, setHistoryList,
  } = useChatHistory();

  const handleControlMessage = useCallback((controlText: string, id?:string) => {
    switch (controlText) {
      case 'start-mic':
        // Microphone sessions begin only through a user action.
        break;
      case 'stop-mic':
        console.log('Stopping microphone...');
        stopMic();
        break;
      case 'conversation-chain-start':
        replyStarted(id);
        setBackendSynthComplete(false);
        setAiState('thinking-speaking');
        feeds.current.clear();
        audioTaskQueue.clearQueue();
        clearResponse();
        break;
      case 'conversation-chain-end':
        audioTaskQueue.addTask(async () => {
          setAiState((current:AiState) => current === 'thinking-speaking' ? 'idle' : current);
          replyEnded(id);
        });
        break;
      default:
        console.warn('Unknown control command:', controlText);
    }
  }, [setAiState, clearResponse, setForceNewMessage, replyStarted, replyEnded, stopMic]);

  const handleWebSocketMessage = useCallback((message: MessageEvent) => {

    switch (message.type) {
      case 'speaker-state':
        setSpeakers(message.people || [], message.lastVoice || null);
        break;
      case 'voice-preview': {
        if (!preview.current || message.request_id !== preview.current) break;
        preview.current = undefined;
        if (stream.current || silent() || !message.clips?.length) break;
        const feed = new AudioFeed(3);
        message.clips.slice(1).forEach((clip) => feed.push(clip));
        feed.push(undefined, true);
        void audioManager.play(message.clips[0], () => {}, undefined, feed)
          .catch(() => showBubbleToast('音色试听播放失败', 'error', 2000));
        break;
      }
      case 'interrupt-result':
        if (message.stream_id && message.stream_id !== (stream.current ?? taskHistory.snapshot()[0]?.id)) break;
        if (message.text) showBubbleToast(message.text, 'info', 3000);
        break;
      case 'voice-notice':
        if (message.text) showBubbleToast(message.text,'info',3000);
        break;
      case 'audio-chunk':
        if (playback.current.mode === 'voice' && message.stream_id === stream.current && message.part !== undefined) {
          feeds.current.get(message.part)?.push(message.audio,message.done,message.failed);
          if(message.done) feeds.current.delete(message.part);
        }
        break;
      case 'voice-rejected':
        voiceHint(message.text || '没听清，请再说一次');
        break;
      case 'memory-search':
        if (message.text) window.electron?.ipcRenderer.send('memory-search', message.text);
        break;
      case 'speaker-heard':
        if(message.text) showBubbleToast(message.text,'info',2300);
        break;
      case 'turn-input':
        if (message.stream_id && message.text)
          spokenTurn.receive(message.stream_id, message.text, message.input_kind || 'text');
        break;
      case 'speaker-session':
        taskHistory.scope(message.history_uid);
        if (!stream.current) spokenTurn.begin();
        if(message.history_uid) setCurrentHistoryUid(message.history_uid);
        setMessages(message.messages || []);
        if(message.text) appendHumanMessage(message.text);
        setSubtitleText('');
        break;
      case 'task-progress':
        if (message.stream_id && message.stream_id === stream.current) {
          presence.progress(message.stream_id, message.stage);
          taskHistory.progress(message.stream_id, message);
        }
        break;
      case 'control':
        if (message.text === 'conversation-chain-start') {
          taskHistory.finish(stream.current, 'unknown');
          preview.current = undefined;
          stream.current = message.stream_id;
          target.current = { model: currentLive(), interaction: modelInfo?.interaction };
          captionPart.current = -1;
          audioManager.stopCurrentAudioAndLipSync();
          presence.begin(message.stream_id);
          spokenTurn.begin(message.stream_id);
          playback.current = { mode: message.text_only ? 'text' : 'voice', played: false, failed: false, acknowledged: false };
          if (message.text_only && message.stream_id) spokenTurn.showText(message.stream_id, 'text');
          else if (silent()) window.dispatchEvent(new Event('stop-reading'));
          else audioManager.prepare();
        }
        if (message.text === 'conversation-chain-end') {
          if (message.stream_id !== stream.current) break;
          taskHistory.finish(stream.current, 'unknown');
          audioTaskQueue.addTask(async () => {
            spokenTurn.finish(message.stream_id);
            presence.finish(message.stream_id);
          });
          stream.current = undefined;
        }
        if (message.text) {
          handleControlMessage(message.text,message.stream_id);
        }
        break;
      case 'set-model-and-conf':
        setAiState('loading');
        if (message.conf_name) {
          setConfName(message.conf_name);
        }
        if (message.conf_uid) {
          setConfUid(message.conf_uid);
        }
        if (message.client_uid) {
          setSelfUid(message.client_uid);
        }
        setPendingModelInfo(message.model_info);
        // setModelInfo(message.model_info);
        // We don't know when the confRef in live2d-config-context will be updated, so we set a delay here for convenience
        if (message.model_info && !message.model_info.url.startsWith("http")) {
          const modelUrl = baseUrl + message.model_info.url;
          // eslint-disable-next-line no-param-reassign
          message.model_info.url = modelUrl;
        }

        setAiState('idle');
        break;
      case 'full-text':
        if (message.text) {
          // Use typewriter effect for AI messages
          typeSubtitleText(message.text, 25);
        }
        break;
      case 'config-files':
        if (message.configs) {
          setConfigFiles(message.configs);
        }
        break;
      case 'config-switched':
        wsService.sendMessage({ type: 'fetch-configs' });
        break;
      case 'background-files':
        if (message.files) {
          bgUrlContext?.setBackgroundFiles(message.files);
        }
        break;
      case 'stream-reset':
        if (message.stream_id === stream.current) {
          captionPart.current = -1;
          if (message.reason) {
            presence.cancel();
            spokenTurn.interrupt();
          } else if (message.stream_id) {
            presence.begin(message.stream_id);
            spokenTurn.retry(message.stream_id);
            const { mode } = playback.current;
            playback.current = { mode, played: false, failed: false, acknowledged: false };
            if (mode === 'text' || mode === 'stopped') spokenTurn.showText(message.stream_id, mode);
          }
          taskHistory.reset(message.stream_id, message.reason);
          feeds.current.clear();
          audioTaskQueue.clearQueue();
          audioManager.stopCurrentAudioAndLipSync();
          clearResponse();
          setSubtitleText('');
        }
        break;
      case 'reply-text': {
        // History receives complete text. Live captions advance only on playback.
        const line = message.display_text;
        const part = message.part;
        if (!message.stream_id || message.stream_id !== stream.current || !line?.text
          || part === undefined || !Number.isSafeInteger(part) || part <= captionPart.current) break;
        spokenTurn.add(message.stream_id, part, line.text);
        if (playback.current.mode !== 'voice') setSubtitleText(line.text);
        const live = currentLive();
        if (playback.current.mode === 'text' && live && target.current?.model === live && message.actions) {
          live.feedback.caption(live, presence.generation, target.current.interaction,
            message.actions.expressions?.at(-1), message.actions.motions?.at(-1));
        }
        appendAIMessage(line.text, line.name, line.avatar, message.stream_id, captionPart.current < 0 ? 0 : part);
        captionPart.current = part;
        break;
      }
      case 'audio': {
        const state = playback.current;
        if (state.mode !== 'voice' || (message.stream_id && message.stream_id !== stream.current)) break;
        if (message.caption_ms && !message.audio) state.failed = true;
        if (aiState !== 'interrupted' && aiState !== 'listening') {
          const feed = message.progressive ? new AudioFeed(message.expected_seconds || 1) : undefined;
          if (feed && message.part !== undefined) feeds.current.set(message.part,feed);
          addAudioTask({
            target: message.stream_id ? target.current : undefined,
            feed,
            onPlayback: (ok) => { if (ok) state.played = true; else state.failed = true; },
            speed:message.speech_rate,
            streamId: message.stream_id,
            part: message.part,
            progress: spokenTurn.bind(message.stream_id, message.caption_part ?? message.part,
              message.display_text?.text, message.voice_from, message.voice_to),
            alreadyDisplayed: !!message.stream_id && message.part !== undefined && message.part <= captionPart.current,
            captionMs: message.caption_ms,
            audioBase64: message.audio || '',
            volumes: message.volumes || [],
            sliceLength: message.slice_length || 0,
            displayText: message.display_text || null,
            expressions: message.actions?.expressions || null,
            expressionCues: message.actions?.expression_cues,
            motions: message.actions?.motions || null,
            motionCues: message.actions?.motion_cues,
            forwarded: message.forwarded || false,
          });
        }
        if (message.delivery && message.stream_id) {
          audioTaskQueue.addTask(async () => {
            if (message.stream_id === stream.current) {
              wsService.sendMessage({ type: 'audio-consumed', stream_id: message.stream_id, delivery: message.delivery });
            }
          });
        }
        break;
      }
      case 'history-data':
        taskHistory.scope(message.history_uid);
        spokenTurn.begin();
        stopMic();
        if (message.history_uid) setCurrentHistoryUid(message.history_uid);
        if (message.messages) {
          setMessages(message.messages);
        }
        break;
      case 'new-history-created':
        taskHistory.scope(message.history_uid);
        spokenTurn.begin();
        stopMic();
        setAiState('idle');
        setSubtitleText(t('notification.newConversation'));
        // No need to open mic here
        if (message.history_uid) {
          setCurrentHistoryUid(message.history_uid);
          setMessages([]);
          const newHistory: HistoryInfo = {
            uid: message.history_uid,
            latest_message: null,
            timestamp: new Date().toISOString(),
          };
          setHistoryList((prev: HistoryInfo[]) => [newHistory, ...prev]);
        }
        break;
      case 'history-deleted':
        if (message.success) {
          showBubbleToast(
            t('notification.historyDeleteSuccess'),
            'success',
            2000
          );
        } else {
          showBubbleToast(
            t('notification.historyDeleteFail'),
            'error',
            2000
          );
        }
        break;
      case 'history-list':
        if (message.histories) {
          setHistoryList(message.histories);
          if (message.histories.length > 0) {
            setCurrentHistoryUid(message.histories[0].uid);
          }
        }
        break;
      case 'user-input-transcription':
        if (message.text) {
          appendHumanMessage(message.text);
        }
        break;
      case 'error':
        if (message.modelUnavailable) void window.api?.chatModels?.('refresh');
        setSubtitleText(message.message || '连接失败');
        showBubbleToast(message.message, 'error', 2000);
        break;
      case 'group-update':
        if (message.members) {
          setGroupMembers(message.members);
        }
        if (message.is_owner !== undefined) {
          setIsOwner(message.is_owner);
        }
        break;
      case 'group-operation-result':
        showBubbleToast(
          message.message,
          message.success ? 'success' : 'error',
          2000
        );
        break;
      case 'backend-synth-complete': {
        const id = message.stream_id;
        const state = playback.current;
        if (id !== stream.current || state.acknowledged || state.mode === 'stopped') break;
        state.acknowledged = true;
        const acknowledge = (type: string) => {
          if (id === stream.current && playback.current === state && state.mode !== 'stopped')
            wsService.sendMessage({ type, stream_id: id });
        };
        if (id && state.mode === 'text') {
          void replyVisible(id).then((visible) => {
            acknowledge(visible ? 'frontend-text-displayed' : 'frontend-playback-failed');
          }).catch(() => acknowledge('frontend-playback-failed'));
        } else {
          audioTaskQueue.addTask(async () => {
            acknowledge(state.played && !state.failed ? 'frontend-playback-complete' : 'frontend-playback-failed');
          });
        }
        break;
      }
      case 'conversation-chain-end':
        if (!audioTaskQueue.hasTask()) {
          setAiState((currentState: AiState) => {
            if (currentState === 'thinking-speaking') {
              return 'idle';
            }
            return currentState;
          });
        }
        break;
      case 'force-new-message':
        setForceNewMessage(true);
        break;
      case 'interrupt-signal':
        // Handle forwarded interrupt
        interrupt(false); // do not send interrupt signal to server
        break;
      case 'tool_call_status':
        if (message.tool_id && message.tool_name && message.status) {
          // If there's browser view data included, store it in the browser context
          if (message.browser_view) {
            setBrowserViewData(message.browser_view);
          }

          appendOrUpdateToolCallMessage({
            id: message.tool_id,
            type: 'tool_call_status',
            role: 'ai',
            tool_id: message.tool_id,
            tool_name: message.tool_name,
            name: message.name,
            status: message.status as ('running' | 'completed' | 'error'),
            content: message.content || '',
            timestamp: message.timestamp || new Date().toISOString(),
          });
        } else {
          console.warn('Received incomplete tool_call_status message');
        }
        break;
      default:
        console.warn('Unknown message type:', message.type);
    }
  }, [modelInfo, aiState, addAudioTask, appendHumanMessage, appendAIMessage, baseUrl, bgUrlContext, setAiState, setConfName, setConfUid, setConfigFiles, setCurrentHistoryUid, setHistoryList, setMessages, setModelInfo, setSubtitleText, typeSubtitleText, stopTyping, replyStarted, replyEnded, stopMic, setSelfUid, setGroupMembers, setIsOwner, backendSynthComplete, setBackendSynthComplete, clearResponse, handleControlMessage, appendOrUpdateToolCallMessage, interrupt, setBrowserViewData, t]);

  useEffect(() => {
    console.log('[WebSocketHandler] Connecting to:', wsUrl);
    wsService.connect(wsUrl);
  }, [wsUrl]);

  useEffect(() => {
    const stateSubscription = wsService.onStateChange((next) => {
      setWsState(next);
      if (next === 'CLOSED') {
        presence.cancel();
        spokenTurn.interrupt();
        taskHistory.finish(stream.current, 'disconnected');
        stopMic();
        stream.current = undefined;
        preview.current = undefined;
        feeds.current.clear();
        audioTaskQueue.clearQueue();
        audioManager.stopCurrentAudioAndLipSync();
      }
    });
    const messageSubscription = wsService.onMessage(handleWebSocketMessage);
    return () => {
      stateSubscription.unsubscribe();
      messageSubscription.unsubscribe();
    };
  }, [wsUrl, handleWebSocketMessage]);

  const webSocketContextValue = useMemo(() => ({
    sendMessage: wsService.sendMessage.bind(wsService),
    wsState,
    reconnect: () => wsService.connect(wsUrl),
    wsUrl,
    setWsUrl,
    baseUrl,
    setBaseUrl,
  }), [wsState, wsUrl, baseUrl]);

  return (
    <WebSocketContext.Provider value={webSocketContextValue}>
      {children}
    </WebSocketContext.Provider>
  );
}

export default WebSocketHandler;
