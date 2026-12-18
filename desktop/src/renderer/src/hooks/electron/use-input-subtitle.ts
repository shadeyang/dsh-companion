import { spokenTurn } from '@/utils/spoken-turn';
import { ChangeEvent, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from 'react';
import { useChatHistory } from '@/context/chat-history-context';
import { useMicToggle } from '@/hooks/utils/use-mic-toggle';
import { useTextInput } from '@/hooks/footer/use-text-input';
import { useAiState, AiStateEnum } from '@/context/ai-state-context';
import { useInterrupt } from '@/hooks/utils/use-interrupt';

const idleMs = 5 * 60 * 1000;

// Only hide the presentation. A late reply can resume after a long tool call,
// and neither a timeout nor reopening the dialog should change DSH history.
function useDisplayTimeout(activity: number) {
  const [edit, setEdit] = useState({ activity: 0, time: 0 });
  const [, refresh] = useReducer((n) => n + 1, 0);
  const deadline = (edit.activity === activity ? Math.max(activity, edit.time) : activity) + idleMs;
  const expired = Date.now() >= deadline;
  useEffect(() => {
    if (expired) return;
    let timer: number;
    const check = () => {
      window.clearTimeout(timer);
      const remaining = deadline - Date.now();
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
    noteEdit: () => {
      const time = Date.now();
      if (time < deadline) setEdit({ activity, time });
    },
  };
}

export function useInputSubtitle() {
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
  const { expired, noteEdit } = useDisplayTimeout(turn?.updatedAt ?? historyTime);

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
    turn: expired ? undefined : turn,
    lastAIMessage: expired ? undefined : turn ? turn.reply : lastReply?.content,
    replyId: turn?.id ?? lastReply?.id,
    aiState,
    micOn,
    handleSend,
  };
}
