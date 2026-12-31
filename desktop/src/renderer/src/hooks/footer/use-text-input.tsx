import { captureModel } from '@/components/ui/chat-model-picker';
import { useDraft, content, canSend, clearDraft } from '@/services/composer';
import { usePlans, loadPlans } from '@/services/plans';
import { typedSpeaker } from '@/components/ui/speaker-picker';
import { showBubbleToast } from '@/components/ui/bubble-toast';
import { useState } from 'react';
import { wsService } from '@/services/websocket-service';
import { useChatHistory } from '@/context/chat-history-context';
import { useVAD } from '@/context/vad-context';

const failures = {
  changed: '未发送，请重新核对内容、会话和身份',
  invalid: '未发送，请输入 1 至 4096 个字符',
  offline: '未发送，请在本机服务连接恢复后重新发送',
  unavailable: '未发送，请选择可用的 DSH 模型后重试',
  'model-busy': '未发送，模型切换完成后请重试',
  'model-changed': '未发送，请确认当前模型后重试',
  unknown: '未收到确认，任务可能已执行。请先核对会话，系统不会自动重发',
};

export function useTextInput() {
  const inputText = useDraft(d => d.question);
  const [isComposing, setIsComposing] = useState(false);

  const { appendHumanMessage } = useChatHistory();
  const { stopMic } = useVAD();

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    useDraft.setState({ question: e.target.value });
  };

  const handleSend = async () => {
    const draft = useDraft.getState();
    if (isComposing || !canSend(draft)) return;
    const text = content(draft);
    const person = typedSpeaker();
    const valid = () => draft === useDraft.getState() && person === typedSpeaker() &&
      (!draft.reply || draft.reply.uid === usePlans.getState().owner);
    const result = await wsService.textSubmission.submit(text, person, valid, draft.reply, captureModel());
    if (result === 'pending') return;
    if (result !== 'accepted') {
      if (result === 'unknown') showBubbleToast(failures.unknown, 'warning', 8000);
      else showBubbleToast(failures[result], 'error', 3500);
      return;
    }

    if (person === typedSpeaker()) appendHumanMessage(text.trim());
    if (valid()) clearDraft();
    if (draft.reply) loadPlans();
    stopMic();
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposing || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) void handleSend();
    }
  };

  const handleCompositionStart = () => setIsComposing(true);
  const handleCompositionEnd = () => setIsComposing(false);

  return {
    inputText,
    setInputText: handleInputChange,
    handleSend,
    handleKeyPress,
    handleCompositionStart,
    handleCompositionEnd,
  };
}
