import { clearDraft, useDraft } from './composer';
import { scopePlans, receivePlans, openPreview, usePlans, focusAction, loadPlans } from './plans';
import { taskReview } from './task-review';
import { silent } from '@/utils/reading';
/* eslint-disable no-use-before-define */
import { TextSubmission } from './text-submission';
import { Subject } from 'rxjs';
import { ModelInfo } from '@/context/live2d-config-context';
import { HistoryInfo } from '@/context/websocket-context';
import { ConfigFile } from '@/context/character-config-context';
import { toaster } from '@/components/ui/toaster';
import { showBubbleToast, showConnectionToast } from '@/components/ui/bubble-toast';
import i18n from '@/i18n';

export interface DisplayText {
  text: string;
  name: string;
  avatar: string;
}

interface BackgroundFile {
  name: string;
  url: string;
}

export interface AudioPayload {
  type: 'audio';
  audio?: string;
  volumes?: number[];
  slice_length?: number;
  display_text?: DisplayText;
  actions?: Actions;
}

export interface Message {
  id: string;
  content: string;
  role: "ai" | "human";
  timestamp: string;
  name?: string;
  avatar?: string;

  // Fields for different message types (make optional)
  type?: 'text' | 'tool_call_status'; // Add possible types, default to 'text' if omitted
  tool_id?: string; // Specific to tool calls
  tool_name?: string; // Specific to tool calls
  status?: 'running' | 'completed' | 'error'; // Specific to tool calls
}

export interface Actions {
  expressions?: string[] | number [];
  expression_cues?: { at: number; expression: number }[];
  motions?: string[];
  motion_cues?: { at: number; motion: string }[];
  pictures?: string[];
  sounds?: string[];
}

export interface MessageEvent {
  text_only?: boolean;
  clips?: string[];
  request_id?: string;
  people?: {id:string;name:string;alias:string}[];
  lastVoice?: string|null;
  stage?: string;
  count?: number;
  category?: string;
  pending?: number;
  errors?: number;
  stream_id?: string;
  input_kind?: 'voice' | 'text';
  reason?: string;
  caption_part?: number;
  voice_from?: number;
  voice_to?: number;
  part?: number;
  delivery?: number;
  caption_ms?: number;
  progressive?: boolean;
  speech_rate?: number;
  expected_seconds?: number;
  done?: boolean;
  failed?: boolean;
  tool_id: any;
  tool_name: any;
  name: any;
  status: any;
  content: string;
  timestamp: string;
  type: string;
  audio?: string;
  volumes?: number[];
  slice_length?: number;
  files?: BackgroundFile[];
  actions?: Actions;
  text?: string;
  model_info?: ModelInfo;
  conf_name?: string;
  conf_uid?: string;
  uids?: string[];
  messages?: Message[];
  history_uid?: string;
  success?: boolean;
  histories?: HistoryInfo[];
  configs?: ConfigFile[];
  message?: string;
  modelUnavailable?: boolean;
  members?: string[];
  is_owner?: boolean;
  client_uid?: string;
  forwarded?: boolean;
  display_text?: DisplayText;
  live2d_model?: string;
  browser_view?: {
    debuggerFullscreenUrl: string;
    debuggerUrl: string;
    pages: {
      id: string;
      url: string;
      faviconUrl: string;
      title: string;
      debuggerUrl: string;
      debuggerFullscreenUrl: string;
    }[];
    wsUrl: string;
    sessionId?: string;
  };
}

// Get translation function for error messages
const getTranslation = () => {
  return i18n.t.bind(i18n);
};

class CompanionSocket {
  readyState: number = WebSocket.CONNECTING;
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onerror?: () => void;
  onclose?: () => void;

  private transport = window.api!.openCompanionSocket((event, data) => {
    if (event === 'close') {
      this.readyState = WebSocket.CLOSED;
      this.onclose?.();
    } else if (event === 'error') {
      this.onerror?.();
    } else if (event === 'open' && this.readyState === WebSocket.CONNECTING) {
      this.readyState = WebSocket.OPEN;
      this.onopen?.();
    } else if (event === 'message' && this.readyState === WebSocket.OPEN) {
      this.onmessage?.({ data: data! });
    }
  });

  send(text: string) {
    this.transport.send(text);
  }

  close() {
    if (this.readyState >= WebSocket.CLOSING) return;
    this.readyState = WebSocket.CLOSING;
    this.transport.close();
  }
}

class WebSocketService {
  private static instance: WebSocketService;

  private ws: CompanionSocket | null = null;

  readonly textSubmission = new TextSubmission(
    () => this.currentState === 'OPEN' ? this.ws : null,
    () => window.api.chatModels(),
    (id, accepted, person) => taskReview.receipt(id, accepted, person),
  );

  private messageSubject = new Subject<MessageEvent>();

  private stateSubject = new Subject<'CONNECTING' | 'OPEN' | 'CLOSING' | 'CLOSED'>();

  private currentState: 'CONNECTING' | 'OPEN' | 'CLOSING' | 'CLOSED' = 'CLOSED';

  private reconnectAttempts = 0;

  private maxReconnectAttempts = 10;

  private baseReconnectDelay = 1000;

  private maxReconnectDelay = 30000;

  private reconnectTimeoutId: ReturnType<typeof setTimeout> | null = null;

  private shouldReconnect = true;

  private isReconnecting = false;

  private hasShownDisconnectedToast = false;

  private currentUrl: string = '';

  static getInstance() {
    if (!WebSocketService.instance) {
      WebSocketService.instance = new WebSocketService();
    }
    return WebSocketService.instance;
  }

  private getReconnectDelay(): number {
    const delay = Math.min(
      this.baseReconnectDelay * Math.pow(2, this.reconnectAttempts),
      this.maxReconnectDelay,
    );
    return delay;
  }

  private scheduleReconnect() {
    if (!this.shouldReconnect || this.reconnectAttempts >= this.maxReconnectAttempts) {
      if (this.reconnectAttempts >= this.maxReconnectAttempts) {
        showConnectionToast(getTranslation()('error.maxReconnectAttemptsReached'), 'failed');
      }
      this.isReconnecting = false;
      this.hasShownDisconnectedToast = false;
      return;
    }

    if (!this.hasShownDisconnectedToast) {
      console.log('[WebSocket] Showing disconnected toast');
      showConnectionToast(getTranslation()('error.networkDisconnected'), 'retrying');
      this.hasShownDisconnectedToast = true;
    }

    if (this.isReconnecting) {
      return;
    }

    this.isReconnecting = true;
    const delay = this.getReconnectDelay();
    this.reconnectAttempts++;

    this.reconnectTimeoutId = setTimeout(() => {
      this.isReconnecting = false;
      this.connect(this.currentUrl);
    }, delay);
  }

  private probe?: ReturnType<typeof setTimeout>;

  recover() {
    if (!this.currentUrl || !this.shouldReconnect || this.probe) return;
    const socket = this.ws;
    const retry = () => {
      this.probe = undefined;
      if (this.ws !== socket || !this.shouldReconnect) return;
      this.disconnect();
      this.connect(this.currentUrl);
    };
    if (socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) {
      this.probe = setTimeout(retry, 5000);
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'connection-check' }));
      }
    } else retry();
  }

  private clearProbe() {
    clearTimeout(this.probe);
    this.probe = undefined;
  }

  cancelReconnect() {
    this.clearProbe();
    this.shouldReconnect = false;
    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }
  }

  private voiceSession = false;

  setVoiceSession(active: boolean) {
    if (active === this.voiceSession) return;
    this.voiceSession = active;
    if (this.ws?.readyState === WebSocket.OPEN)
      this.sendMessage({ type: 'voice-session', active });
  }

  private initializeConnection() {
    if (this.voiceSession) this.sendMessage({ type: 'voice-session', active: true });
    this.sendMessage({ type: 'playback-window', chunks: true, text_only: silent() });
    this.sendMessage({
      type: 'fetch-backgrounds',
    });
    this.sendMessage({
      type: 'fetch-configs',
    });
    this.sendMessage({
      type: 'fetch-history-list',
    });
    const uid = sessionStorage.getItem('companion-active');
    this.sendMessage(uid ? { type: 'fetch-and-set-history', history_uid: uid } : { type: 'create-new-history' });
  }

  connect(url: string) {
    console.log('[WebSocketService] Attempting to connect to:', url);
    if (this.currentUrl === url && (this.ws?.readyState === WebSocket.CONNECTING || this.ws?.readyState === WebSocket.OPEN)) return;
    if (this.ws?.readyState === WebSocket.CONNECTING ||
        this.ws?.readyState === WebSocket.OPEN) {
      console.log('[WebSocketService] Already connected, disconnecting first...');
      this.disconnect();
    }

    this.currentUrl = url;
    this.shouldReconnect = true;
    this.isReconnecting = false;

    // 断开连接时启用穿透模式
    if (window.api?.setDisconnectedMode) {
      window.api.setDisconnectedMode(true);
    }

    try {
      console.log('[WebSocketService] Creating new WebSocket connection...');
      if (url !== 'ws://127.0.0.1:12493/client-ws') throw new Error('DSH Companion 仅连接本机服务');
      // The service restores the last installed character, including imported Unicode names.
      const socket = new CompanionSocket();
      this.ws = socket;
      this.currentState = 'CONNECTING';
      this.stateSubject.next('CONNECTING');

      socket.onopen = () => {
        if (this.ws !== socket) return;
        this.clearProbe();
        this.currentState = 'OPEN';
        this.stateSubject.next('OPEN');
        this.reconnectAttempts = 0;
        this.isReconnecting = false;
        this.hasShownDisconnectedToast = false;
        this.initializeConnection();
        // 重连成功后恢复鼠标事件响应
        if (window.api?.setDisconnectedMode) {
          window.api.setDisconnectedMode(false);
        }
        showConnectionToast(getTranslation()('error.networkConnected'), 'connected');
      };

      socket.onmessage = (event) => {
        if (this.ws !== socket) return;
        try {
          const message = JSON.parse(event.data);
          this.clearProbe();
          if (message.type === 'connection-ok') return;
          if (message.type === 'speaker-state' && message.task_status) taskReview.connect(socket);
          if (message.type === 'task-status') {
            if (taskReview.receive(message)) {
              if (message.speaker === 'owner') scopePlans(message.history_uid, socket);
              else {
                scopePlans();
                if (message.speaker) focusAction('end');
              }
            }
            return;
          }
          if (message.type === 'followups') return receivePlans(message);
          if (message.type === 'plan-preview') return openPreview(message);
          if (message.type === 'history-deleted') loadPlans();
          if (message.type === 'text-receipt') {
            this.textSubmission.receive(socket, message.request_id, message.status);
            return;
          }
          if (message.type === 'new-history-created') sessionStorage.removeItem('companion-active');
          if (message.type === 'history-data' || message.type === 'history-saved') {
            sessionStorage.setItem('companion-active', message.history_uid);
          }
          if (message.type === 'history-saved') {
            taskReview.refresh();
            window.electron?.ipcRenderer?.send('history-saved', message.history_uid);
            return;
          }
          this.messageSubject.next(message);
          if (message.type === 'speaker-session') {
            if (message.owner === false) focusAction('end');
            if (useDraft.getState().image) clearDraft();
          }
          const started = message.type === 'task-progress' && message.stage === 'start';
          if (started) taskReview.started(message.request_id);
          if (started || ['speaker-session', 'history-data', 'new-history-created'].includes(message.type)) {
            if (message.history_uid !== usePlans.getState().owner) scopePlans();
            taskReview.scope(message.history_uid);
          }
          if (message.type === 'history-deleted' || message.type === 'stream-reset')
            taskReview.refresh();
        } catch {
          console.error('Failed to parse WebSocket message');
          showBubbleToast(
            getTranslation()('error.failedParseWebSocket'),
            'error',
            2000
          );
        }
      };

      socket.onclose = () => {
        this.textSubmission.disconnected(socket);
        if (this.ws === socket) scopePlans();
        taskReview.disconnect(socket);
        if (this.ws !== socket) return;
        window.api?.setDisconnectedMode(true);
        this.currentState = 'CLOSED';
        this.stateSubject.next('CLOSED');
        this.scheduleReconnect();
      };

      socket.onerror = () => {
        this.textSubmission.disconnected(socket);
        if (this.ws === socket) scopePlans();
        taskReview.disconnect(socket);
        if (this.ws !== socket) return;
        this.currentState = 'CLOSED';
        this.stateSubject.next('CLOSED');
        this.scheduleReconnect();
      };
    } catch (error) {
      console.error('Failed to connect to WebSocket:', error);
      this.currentState = 'CLOSED';
      this.stateSubject.next('CLOSED');
      this.scheduleReconnect();
    }
  }

  cancelVoiceInput() {
    if (this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ type: 'mic-audio-cancel' }));
  }

  sendMessage(message: object) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    } else {
      console.warn('WebSocket is not open. Unable to send message');
      showBubbleToast(
        getTranslation()('error.websocketNotOpen'),
        'error',
        2000
      );
    }
  }

  onMessage(callback: (message: MessageEvent) => void) {
    return this.messageSubject.subscribe(callback);
  }

  onStateChange(callback: (state: 'CONNECTING' | 'OPEN' | 'CLOSING' | 'CLOSED') => void) {
    return this.stateSubject.subscribe(callback);
  }

  disconnect() {
    this.cancelReconnect();
    this.reconnectAttempts = 0;
    if (this.ws) {
      this.textSubmission.disconnected(this.ws);
      scopePlans();
      taskReview.disconnect(this.ws);
    }
    this.ws?.close();
    this.ws = null;
  }

  getCurrentState() {
    return this.currentState;
  }
}

export const wsService = WebSocketService.getInstance();
window.electron?.ipcRenderer.on('companion-recover', () => wsService.recover());
