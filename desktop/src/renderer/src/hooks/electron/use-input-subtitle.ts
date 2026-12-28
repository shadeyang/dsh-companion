import { captionSentences, spokenTurn } from '@/utils/spoken-turn';
import {
  ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useChatHistory } from '@/context/chat-history-context';
import { useMicToggle } from '@/hooks/utils/use-mic-toggle';
import { useTextInput } from '@/hooks/footer/use-text-input';
import { useAiState, AiStateEnum } from '@/context/ai-state-context';
import { useInterrupt } from '@/hooks/utils/use-interrupt';

const idleMs = 5 * 60 * 1000;

// Only hide the presentation. A late reply can resume after a long tool call,
// and neither a timeout nor reopening the dialog should change DSH history.
function useDisplayTimeout(activity: number, compact: boolean) {
  const [edit, setEdit] = useState({ activity: 0, time: 0 });
  const [, refresh] = useReducer((n) => n + 1, 0);
  // Native scrolling can outlast the original five-minute timeout. Read the
  // latest motion at timeout instead of triggering a React render every frame.
  const scroll = useRef({ activity: 0, time: 0 });
  const lastEdit = !compact && edit.activity === activity ? edit.time : 0;
  const deadline = useCallback(() => {
    const lastScroll = compact && scroll.current.activity === activity ? scroll.current.time : 0;
    return Math.max(activity, lastEdit, lastScroll) + idleMs;
  }, [activity, compact, lastEdit]);
  const expired = Date.now() >= deadline();
  useEffect(() => {
    if (expired) return;
    let timer: number;
    const check = () => {
      window.clearTimeout(timer);
      const remaining = deadline() - Date.now();
      if (remaining <= 0) refresh();
      else timer = window.setTimeout(check, remaining);
    };
    check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [deadline, expired]);
  return {
    expired,
    noteScroll: () => {
      scroll.current = { activity, time: Date.now() };
    },
    noteEdit: () => {
      const time = Date.now();
      if (!compact && time < deadline()) setEdit({ activity, time });
    },
  };
}

export function useInputSubtitle(compact = false) {
  const {
    inputText: inputValue,
    setInputText: handleChange,
    handleKeyPress: handleKey,
    handleCompositionStart,
    handleCompositionEnd,
    handleSend,
  } = useTextInput();

  const turn = useSyncExternalStore(spokenTurn.subscribe, spokenTurn.snapshot);
  const { messages } = useChatHistory();
  const { handleMicToggle, micOn } = useMicToggle();
  const { aiState, setAiState } = useAiState();
  const { interrupt } = useInterrupt();

  let lastReply: (typeof messages)[number] | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'ai' && messages[i].type !== 'tool_call_status') {
      lastReply = messages[i];
      break;
    }
  }

  const historyTime = useMemo(() => {
    if (!lastReply) return 0;
    const stamp = Date.parse(lastReply.timestamp || '');
    return Number.isFinite(stamp) ? stamp : Date.now();
  }, [lastReply]);
  const activity = compact ? turn?.captionAt : turn?.updatedAt;
  const { expired, noteEdit, noteScroll } = useDisplayTimeout(activity ?? historyTime, compact);
  const previousText = useMemo(() => {
    const text = lastReply?.content;
    if (!compact || turn || !text) return text;
    const lines = captionSentences(text);
    return lines[lines.length - 1].text;
  }, [compact, !!turn, lastReply?.content]);

  const handleInterrupt = () => {
    interrupt();
  };

  const handleInputChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    noteEdit();
    handleChange(e);
    if (aiState !== AiStateEnum.THINKING_SPEAKING) setAiState(AiStateEnum.WAITING);
  };

  return {
    inputValue,
    handleInputChange,
    handleKeyPress: handleKey,
    handleCompositionStart,
    handleCompositionEnd,
    handleInterrupt,
    handleMicToggle,
    noteScroll,
    turn: expired ? undefined : turn,
    lastAIMessage: expired ? undefined : turn ? turn.reply : previousText,
    replyId: turn?.id ?? lastReply?.id,
    aiState,
    micOn,
    handleSend,
  };
}
