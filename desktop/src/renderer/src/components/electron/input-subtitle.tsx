import { ComposerTools, ComposerPanel } from '../ui/composer-panel';
import { canSend, useDraft, imageHandlers } from '@/services/composer';
import { PetTaskBar, useShowTasks } from '../ui/task-panel';
import { stopReading } from '@/utils/reading';
import { SpeakerPicker } from '@/components/ui/speaker-picker';
import { useVAD } from '@/context/vad-context';
import { ChatModelPicker } from '@/components/ui/chat-model-picker';
import {
  LuCaptions,
  LuEye,
  LuEyeOff,
  LuArrowUp,
  LuMic,
  LuMicOff,
  LuSquare,
  LuX,
  LuUserRound,
  LuPawPrint,
} from 'react-icons/lu';
import { Box, Text } from '@chakra-ui/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useEffect, useCallback, useRef, useLayoutEffect } from 'react';
import { useInputSubtitle } from '@/hooks/electron/use-input-subtitle';
import { useDraggable } from '@/hooks/electron/use-draggable';
import './input-subtitle.css';
import { useLocalStorage } from '@/hooks/utils/use-local-storage';
import { CaptionLine } from './caption-line';
import { useMode } from '@/context/mode-context';

// Markdown component styles for pet mode message display
const messageMarkdownStyles = {
  p: {
    margin: 0,
  },
  a: {
    color: 'blue.300',
    textDecoration: 'underline',
    _hover: {
      color: 'blue.200',
    },
  },
  code: {
    bg: 'whiteAlpha.200',
    px: 1,
    borderRadius: 'sm',
    fontFamily: 'mono',
    fontSize: '0.85em',
  },
  pre: {
    bg: 'whiteAlpha.200',
    p: 2,
    borderRadius: 'md',
    overflow: 'auto',
    maxW: '100%',
  },
  ul: {
    margin: '0.25em 0',
    pl: 3,
  },
  ol: {
    margin: '0.25em 0',
    pl: 3,
  },
  li: {
    margin: '0.15em 0',
  },
  strong: {
    fontWeight: 'bold',
  },
  em: {
    fontStyle: 'italic',
  },
};

export function InputSubtitle() {
  const [compact, setCompact] = useLocalStorage('companion.caption-line', false);
  const {
    inputValue,
    handleInputChange,
    handleKeyPress,
    handleCompositionStart,
    handleCompositionEnd,
    handleInterrupt,
    handleMicToggle,
    handleSend,
    noteScroll,
    turn,
    lastAIMessage,
    replyId,
    aiState,
    micOn,
  } = useInputSubtitle(compact);

  const { mode } = useMode();
  const { micOn: listening } = useVAD();
  const [showCaptions, setShowCaptions] = useLocalStorage('companion.caption-visible', true);
  const isPet = mode === 'pet';

  const {
    elementRef,
    isVisible,
    setIsVisible,
    positionRef,
    isDragging,
    handleMouseDown,
    handleMouseEnter,
    handleMouseLeave,
  } = useDraggable({
    componentId: 'input-subtitle',
  });

  const messageContainerRef = useRef<HTMLDivElement>(null);
  const followEnd = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = aiState === 'thinking-speaking';
  const status = busy
    ? micOn
      ? listening
        ? '正在回复，可以插话'
        : '回复后继续聆听'
      : '正在回复…'
    : listening
      ? '正在聆听…'
      : aiState === 'loading'
        ? '加载中…'
        : aiState === 'interrupted' && turn?.interrupted
          ? '已打断'
          : '';
  const hasDraft = useDraft(canSend);
  const stopOnly = busy && !inputValue && !hasDraft;
  const action = stopOnly ? '中断任务' : busy ? '打断并发送' : '发送消息';
  const progressLabel = turn?.interrupted
    ? '已打断'
    : turn?.missed
      ? turn.played
        ? '部分无声'
        : '仅字幕'
      : '已播';
  const canStopFromMeter = busy && !turn?.reading;
  const progressTitle =
    turn &&
    progressLabel +
      ' ' +
      turn.played +
      '/' +
      turn.total +
      ' 字' +
      (canStopFromMeter ? '，点击停止本轮朗读，任务继续' : '');
  const origin = turn?.kind === 'voice' ? '语音输入' : '文字输入';

  // Reserve the reply row as soon as input arrives. Both rows share one
  // visibility decision, including while waiting for a tool or the first audio.
  const captionsVisible = showCaptions && !!(turn?.input || turn?.subtitle || lastAIMessage);
  const showMessages = !compact || captionsVisible;
  const captionControl = showCaptions ? '隐藏提问和回复' : '显示提问和回复';

  // Follow streamed text until the user scrolls up to read it.
  useLayoutEffect(() => {
    followEnd.current = true;
  }, [replyId, isVisible, compact]);
  useLayoutEffect(() => {
    const el = messageContainerRef.current;
    if (el && followEnd.current) el.scrollTop = el.scrollHeight;
  }, [lastAIMessage, replyId, isVisible, compact]);

  const handleClose = useCallback(() => {
    if (isPet) {
      (window.api as any)?.updateComponentHover('input-subtitle', false);
    }
    setIsVisible(false);
  }, [isPet, setIsVisible]);

  const handleOpen = useCallback(() => {
    setIsVisible(true);
  }, [setIsVisible]);

  useEffect(() => {
    if (isPet) {
      const cleanup = (window.api as any)?.onToggleInputSubtitle(() => {
        if (isVisible) {
          handleClose();
        } else {
          handleOpen();
        }
      });
      return () => cleanup?.();
    }
    return () => {};
  }, [handleClose, handleOpen, isPet, isVisible]);

  useEffect(() => {
    (window as any).inputSubtitle = {
      open: handleOpen,
      close: handleClose,
    };

    return () => {
      delete (window as any).inputSubtitle;
    };
  }, [isPet, handleClose, handleOpen]);

  useShowTasks(handleOpen);
  if (!isVisible) return null;

  return (
    <div
      data-dialog-layer=""
      ref={elementRef as React.RefObject<HTMLDivElement>}
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        width: 'min(440px, calc(100vw - 24px))',
        position: 'absolute',
        bottom: '7vh',
        left: 'max(min(232px, 50vw), calc(100vw - 34vh - 240px))',
        transform: `translateX(-50%) translate(${positionRef.current.x}px, ${positionRef.current.y}px)`,
        zIndex: 1000,
        userSelect: 'auto',
        willChange: 'transform',
        padding: 0,
        pointerEvents: 'auto',
        // Critical: This must be inline to override parent's drag region
        // @ts-ignore - WebkitAppRegion is a valid CSS property in Electron
        WebkitAppRegion: 'no-drag',
        cursor: isDragging ? 'grabbing' : 'grab',
      }}
      onMouseDown={handleMouseDown}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div data-companion-anchor="" {...imageHandlers} className="pet-dialog">
        {/* The turn expires with the reply. The caption toggle only controls the transcript. */}
        {turn && <PetTaskBar key={turn.id} turnId={turn.id} />}
        {showMessages && (
          <div className="pet-transcript" data-caption-group={compact ? '' : undefined}>
            {turn?.input && (
              <div className="pet-line pet-question">
                <span className="pet-avatar" role="img" aria-label={origin} title={origin}>
                  {turn.kind === 'voice' ? <LuMic /> : <LuUserRound />}
                </span>
                <div className="pet-copy" data-companion-prompt="" key={turn.id}>
                  {turn.input}
                </div>
              </div>
            )}
            {(compact || lastAIMessage) && (
              <div className="pet-line pet-answer">
                <span className="pet-avatar" role="img" aria-label="桌宠回复" title="桌宠回复">
                  <LuPawPrint />
                </span>
                <div
                  className="pet-copy"
                  data-companion-reply=""
                  data-reading-id={turn?.id}
                  ref={messageContainerRef}
                  onScroll={({ currentTarget: el }) => {
                    followEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < 8;
                  }}
                >
                  {compact ? (
                    <CaptionLine
                      key={[replyId, turn?.subtitle?.part, turn?.subtitle?.start].join(':')}
                      text={
                        turn?.subtitle?.text ||
                        lastAIMessage ||
                        (turn?.interrupted ? '已打断' : '…')
                      }
                      sentence={turn?.subtitle}
                      onScroll={noteScroll}
                    />
                  ) : (
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        p: ({ children }) => <Text {...messageMarkdownStyles.p}>{children}</Text>,
                        a: ({ href, children }) => (
                          <a
                            href={href}
                            style={{
                              color: '#90cdf4',
                              textDecoration: 'underline',
                            }}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {children}
                          </a>
                        ),
                        code: ({ className, children }) => {
                          const isInline = !className;
                          return isInline ? (
                            <Text as="code" {...messageMarkdownStyles.code}>
                              {children}
                            </Text>
                          ) : (
                            <Box as="pre" {...messageMarkdownStyles.pre}>
                              <code>{children}</code>
                            </Box>
                          );
                        },
                        pre: ({ children }) => (
                          <Box as="pre" {...messageMarkdownStyles.pre}>
                            {children}
                          </Box>
                        ),
                        ul: ({ children }) => (
                          <Box as="ul" {...messageMarkdownStyles.ul}>
                            {children}
                          </Box>
                        ),
                        ol: ({ children }) => (
                          <Box as="ol" {...messageMarkdownStyles.ol}>
                            {children}
                          </Box>
                        ),
                        li: ({ children }) => (
                          <Box as="li" {...messageMarkdownStyles.li}>
                            {children}
                          </Box>
                        ),
                        strong: ({ children }) => (
                          <Text as="strong" {...messageMarkdownStyles.strong}>
                            {children}
                          </Text>
                        ),
                        em: ({ children }) => (
                          <Text as="em" {...messageMarkdownStyles.em}>
                            {children}
                          </Text>
                        ),
                      }}
                    >
                      {lastAIMessage}
                    </ReactMarkdown>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        <div className="pet-controls">
          <div className="pet-toolbar">
            <div className="companion-choices">
              <ChatModelPicker />
              <SpeakerPicker />
            </div>
            {turn?.reading && (
              <button className="pet-meter" disabled type="button">
                {turn.reading === 'text' ? '仅文字' : '已停读'}
              </button>
            )}
            {turn && !turn.reading && turn.total > 0 && (
              <button
                type="button"
                className="pet-meter"
                data-companion-progress=""
                data-muted={turn.missed || turn.interrupted || undefined}
                aria-label={progressTitle}
                title={progressTitle}
                disabled={!canStopFromMeter}
                data-stop-reading=""
                onClick={stopReading}
              >
                <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
                  <g fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="10" cy="10" r="8" opacity=".22" />
                    <circle
                      cx="10"
                      cy="10"
                      r="8"
                      pathLength="1"
                      strokeDasharray="1"
                      strokeDashoffset={1 - turn.played / turn.total}
                      transform="rotate(-90 10 10)"
                    />
                  </g>
                  {canStopFromMeter || turn.interrupted ? (
                    <rect x="7" y="7" width="6" height="6" rx="1" fill="currentColor" />
                  ) : turn.missed ? (
                    <path d="M10 6v5m0 1v2" stroke="currentColor" strokeWidth="2" />
                  ) : turn.played === turn.total ? (
                    <path d="m6 10 3 3 5-6" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  ) : (
                    <path d="M8 6.5v7l5.5-3.5Z" fill="currentColor" />
                  )}
                </svg>
                <span className="pet-sr-only">{progressLabel} </span>
                {turn.played}/{turn.total}
              </button>
            )}
            {compact && (
              <button
                type="button"
                className="pet-caption-visibility"
                aria-label={captionControl}
                title={captionControl}
                aria-expanded={!!captionsVisible}
                onClick={() => setShowCaptions(!showCaptions)}
              >
                {showCaptions ? <LuEye size={16} /> : <LuEyeOff size={16} />}
              </button>
            )}
            <button
              type="button"
              aria-label="字幕模式"
              className="pet-caption-toggle"
              title={compact ? '切换为完整回复' : '字幕模式 · 跟随语音显示一行'}
              aria-pressed={compact}
              onClick={() => setCompact(!compact)}
            >
              <LuCaptions size={17} />
            </button>
            <button type="button" aria-label="隐藏对话框" title="隐藏对话框" onClick={handleClose}>
              <LuX size={16} />
            </button>
          </div>
          <ComposerPanel/>
          <div className="pet-composer">
            <ComposerTools/>
            <div className="pet-draft">
              <textarea data-chat-input
                ref={inputRef}
                rows={1}
                aria-label="给暖暖发消息"
                aria-keyshortcuts="Enter Shift+Enter"
                title="Enter 发送，Shift + Enter 换行"
                value={inputValue}
                onChange={handleInputChange}
                onKeyDown={(event) => {
                  if (
                    busy &&
                    event.key === 'Escape' &&
                    !event.nativeEvent.isComposing &&
                    event.nativeEvent.keyCode !== 229
                  ) {
                    event.preventDefault();
                    if (!event.repeat) handleInterrupt();
                    return;
                  }
                  handleKeyPress(event);
                }}
                onCompositionStart={handleCompositionStart}
                onCompositionEnd={handleCompositionEnd}
                data-companion-input=""
                placeholder={status ? '' : '和暖暖聊聊…'}
              />
              <p
                role="status"
                data-companion-status=""
                className={inputValue || !status ? 'pet-sr-only' : ''}
              >
                {status || (inputValue ? '输入中' : '就绪')}
              </p>
            </div>
            <button
              type="button"
              aria-label={micOn ? '结束语音对话' : '开启语音对话'}
              aria-pressed={micOn}
              title={micOn ? '结束语音对话' : '开启语音对话'}
              data-voice-state={listening ? 'listening' : micOn ? 'paused' : 'off'}
              onClick={handleMicToggle}
            >
              {micOn ? <LuMic size={18} /> : <LuMicOff size={18} />}
            </button>
            <button
              type="button"
              className="pet-action"
              data-companion-interrupt={stopOnly ? '' : undefined}
              data-companion-send={stopOnly ? undefined : ''}
              aria-label={action}
              title={action}
              disabled={!stopOnly && !hasDraft}
              onClick={(event) => {
                if (event.detail > 1) return;
                if (stopOnly) return handleInterrupt();
                inputRef.current?.focus();
                void handleSend();
              }}
            >
              {stopOnly ? (
                <LuSquare size={13} fill="currentColor" />
              ) : (
                <LuArrowUp size={18} strokeWidth={2.4} />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
