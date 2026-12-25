/* eslint-disable no-use-before-define */
import { Subject } from 'rxjs';
import { ModelInfo } from '@/context/live2d-config-context';
import { HistoryInfo } from '@/context/websocket-context';
import { ConfigFile } from '@/context/character-config-context';
import { toaster } from '@/components/ui/toaster';
import { showBubbleToast } from '@/components/ui/bubble-toast';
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
  people?: {id:string;name:string;alias:string}[];
  lastVoice?: string|null;
  stage?: string;
  count?: number;
  category?: string;
  pending?: number;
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

class WebSocketService {
  private static instance: WebSocketService;

  private ws: WebSocket | null = null;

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
        showBubbleToast(
          getTranslation()('error.maxReconnectAttemptsReached'),
          'error',
          3000
        );
      }
      this.isReconnecting = false;
      this.hasShownDisconnectedToast = false;
      return;
    }

    if (!this.hasShownDisconnectedToast) {
      console.log('[WebSocket] Showing disconnected toast');
      showBubbleToast(
        getTranslation()('error.networkDisconnected'),
        'warning',
        0  // 不自动消失，直到连接恢复
      );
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

  cancelReconnect() {
    this.shouldReconnect = false;
    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }
  }

  private initializeConnection() {
    this.sendMessage({ type: 'playback-window', chunks: true });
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
      const selected = localStorage.getItem('companion.character') || '';
      const pet = /^[a-zA-Z0-9_-]{1,50}$/.test(selected) ? selected : 'mianyin';
      this.ws = new WebSocket(url + '?pet=' + pet, window.api!.companionProtocol);
      this.currentState = 'CONNECTING';
      this.stateSubject.next('CONNECTING');

      this.ws.onopen = () => {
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
        showBubbleToast(
          getTranslation()('error.networkConnected'),
          'success',
          2000
        );
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'new-history-created') sessionStorage.removeItem('companion-active');
          if (message.type === 'history-data' || message.type === 'history-saved') {
            sessionStorage.setItem('companion-active', message.history_uid);
          }
          if (message.type === 'history-saved') return;
          this.messageSubject.next(message);
        } catch (error) {
          console.error('Failed to parse WebSocket message:', error);
          showBubbleToast(
            getTranslation()('error.failedParseWebSocket'),
            'error',
            2000
          );
        }
      };

      this.ws.onclose = () => {
        window.api?.setDisconnectedMode(true);
        this.currentState = 'CLOSED';
        this.stateSubject.next('CLOSED');
        this.scheduleReconnect();
      };

      this.ws.onerror = () => {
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
      console.warn('WebSocket is not open. Unable to send message:', message);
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
    this.ws?.close();
    this.ws = null;
  }

  getCurrentState() {
    return this.currentState;
  }
}

export const wsService = WebSocketService.getInstance();
