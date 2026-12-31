import { ComposerTools, ComposerPanel } from '../ui/composer-panel';
import { canSend, useDraft, imageHandlers } from '@/services/composer';
import { stopReading } from '@/utils/reading';
import { LuVolumeX } from 'react-icons/lu';
import { SpeakerPicker } from '@/components/ui/speaker-picker';
import { ChatModelPicker } from '@/components/ui/chat-model-picker';
/* eslint-disable react/require-default-props */
import { Box, Textarea, IconButton, HStack } from '@chakra-ui/react';
import { BsMicFill, BsMicMuteFill } from 'react-icons/bs';
import { IoHandRightSharp } from 'react-icons/io5';
import { LuArrowUp } from 'react-icons/lu';
import { FiChevronDown } from 'react-icons/fi';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { InputGroup } from '@/components/ui/input-group';
import { footerStyles } from './footer-styles';
import AIStateIndicator from './ai-state-indicator';
import { useFooter } from '@/hooks/footer/use-footer';

// Type definitions
interface FooterProps {
  isCollapsed?: boolean;
  onToggle?: () => void;
}

interface ToggleButtonProps {
  isCollapsed: boolean;
  onToggle?: () => void;
}

interface ActionButtonsProps {
  micOn: boolean;
  busy: boolean;
  canPrompt: boolean;
  onMicToggle: () => void;
  onInterrupt: () => void;
}

interface MessageInputProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onCompositionStart: () => void;
  onCompositionEnd: () => void;
  onSend: () => void;
}

// Reusable components
const ToggleButton = memo(({ isCollapsed, onToggle }: ToggleButtonProps) => (
  <Box
    {...footerStyles.footer.toggleButton}
    onClick={onToggle}
    color="whiteAlpha.500"
    style={{
      transform: isCollapsed ? 'rotate(180deg)' : 'rotate(0deg)',
    }}
  >
    <FiChevronDown />
  </Box>
));

ToggleButton.displayName = 'ToggleButton';

const ActionButtons = memo(({ micOn, onMicToggle, onInterrupt, busy, canPrompt }: ActionButtonsProps) => (
  <HStack gap={2}>
    <IconButton
      bg={micOn ? 'green.500' : 'red.500'}
      {...footerStyles.footer.actionButton}
      onClick={onMicToggle}
    >
      {micOn ? <BsMicFill /> : <BsMicMuteFill />}
    </IconButton>
    <IconButton
      aria-label="停止本轮朗读"
      title="停止本轮朗读，任务继续"
      data-stop-reading=""
      {...footerStyles.footer.actionButton}
      onClick={stopReading}
    >
      <LuVolumeX size="22" />
    </IconButton>
    <IconButton
      aria-label={busy || !canPrompt ? '中断任务' : '提示 AI 发言'}
      title={busy || !canPrompt ? '中断任务' : '提示 AI 发言'}
      disabled={!busy && !canPrompt}
      bg="yellow.500"
      {...footerStyles.footer.actionButton}
      onClick={onInterrupt}
    >
      <IoHandRightSharp size="24" />
    </IconButton>
  </HStack>
));

ActionButtons.displayName = 'ActionButtons';

const MessageInput = memo(
  ({
    value,
    onChange,
    onKeyDown,
    onCompositionStart,
    onCompositionEnd,
    onSend,
  }: MessageInputProps) => {
    const { t } = useTranslation();

    const hasDraft = useDraft(canSend);
    return (
      <InputGroup flex={1} minW={0}>
        <Box data-companion-anchor="" {...imageHandlers} position="relative" width="100%">
          <ComposerPanel windowMode/>
          <Box className="companion-choices" px="1" mb="1">
            <ChatModelPicker />
            <SpeakerPicker />
            <ComposerTools/>
          </Box>
          <Box display="flex" alignItems="center" bg="gray.700" borderRadius="12px" pr="2">
            <Textarea data-chat-input
              value={value}
              onChange={onChange}
              onKeyDown={onKeyDown}
              onCompositionStart={onCompositionStart}
              onCompositionEnd={onCompositionEnd}
              placeholder={t('footer.typeYourMessage')}
              {...footerStyles.footer.input}
            />
            <IconButton
              aria-label="发送消息"
              title="发送消息"
              size="sm"
              color={hasDraft ? 'gray.900' : 'whiteAlpha.600'}
              bg={hasDraft ? '#afdfff' : 'whiteAlpha.100'}
              disabled={!hasDraft}
              onClick={onSend}
            >
              <LuArrowUp size={18} />
            </IconButton>
          </Box>
        </Box>
      </InputGroup>
    );
  },
);

MessageInput.displayName = 'MessageInput';

// Main component
function Footer({ isCollapsed = false, onToggle }: FooterProps): JSX.Element {
  const {
    inputValue,
    handleInputChange,
    handleKeyPress,
    handleCompositionStart,
    handleCompositionEnd,
    handleSend,
    handleInterrupt,
    handleMicToggle,
    micOn,
    busy,
    canPrompt,
  } = useFooter();

  return (
    <Box {...footerStyles.footer.container(isCollapsed)}>
      <ToggleButton isCollapsed={isCollapsed} onToggle={onToggle} />

      <Box pt="0" px="4">
        <HStack width="100%" gap={4}>
          <Box>
            <Box mb="1.5">
              <AIStateIndicator />
            </Box>
            <ActionButtons
              micOn={micOn}
              busy={busy}
              canPrompt={canPrompt}
              onMicToggle={handleMicToggle}
              onInterrupt={handleInterrupt}
            />
          </Box>

          <MessageInput
            value={inputValue}
            onChange={handleInputChange}
            onKeyDown={handleKeyPress}
            onCompositionStart={handleCompositionStart}
            onCompositionEnd={handleCompositionEnd}
            onSend={handleSend}
          />
        </HStack>
      </Box>
    </Box>
  );
}

export default Footer;
