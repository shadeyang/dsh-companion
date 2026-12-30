import { presence } from '@/utils/live2d-presence';
import { spokenTurn } from '@/utils/spoken-turn';
import { taskHistory } from '@/utils/task-history';
import { useAiState } from '@/context/ai-state-context';
import { useWebSocket } from '@/context/websocket-context';
import { useChatHistory } from '@/context/chat-history-context';
import { audioTaskQueue } from '@/utils/task-queue';
import { useSubtitle } from '@/context/subtitle-context';
import { useAudioTask } from './use-audio-task';

export const useInterrupt = () => {
  const { aiState, setAiState } = useAiState();
  const { sendMessage } = useWebSocket();
  const { clearResponse } = useChatHistory();
  // const { currentModel } = useLive2DModel();
  const { subtitleText, setSubtitleText } = useSubtitle();
  const { stopCurrentAudioAndLipSync } = useAudioTask();

  const interrupt = (sendSignal = true, confirmedVoice = false) => {
    if (!confirmedVoice && aiState !== 'thinking-speaking') return;
    console.log('Interrupting conversation chain');

    presence.cancel();
    spokenTurn.interrupt();
    if (sendSignal) taskHistory.requestCancel(spokenTurn.snapshot()?.id);
    stopCurrentAudioAndLipSync();

    audioTaskQueue.clearQueue();

    setAiState('interrupted');

    if (sendSignal) {
      sendMessage({
        type: 'interrupt-signal',
        stream_id: spokenTurn.snapshot()?.id,
      });
    }

    clearResponse();

    if (subtitleText === 'Thinking...') {
      setSubtitleText('');
    }
    console.log('Interrupted!');
  };

  return { interrupt };
};
