'use client';
import { taskHistory, taskLabel, type Task } from '@/utils/task-history';

import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Box, Flex, Text, Spinner } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { ModelSelect, useChatModels } from './chat-model-picker';
import type { ModelState } from '../../../../preload/chat-models';

export type BubbleToastType = 'info' | 'success' | 'warning' | 'error' | 'loading';

const typeConfig: Record<BubbleToastType, { color: string; bg: string; icon?: string }> = {
  info: { color: 'blue.500', bg: 'blue.50', icon: 'ℹ️' },
  success: { color: 'green.500', bg: 'green.50', icon: '✓' },
  warning: { color: 'orange.500', bg: 'orange.50', icon: '⚠️' },
  error: { color: 'red.500', bg: 'red.50', icon: '✕' },
  loading: { color: 'blue.500', bg: 'blue.50', icon: undefined },
};

// 冒泡动画效果 - 从右下角弹出向左上方扩展
const bounceIn = keyframes`
  0% {
    transform: scale(0);
    opacity: 0;
  }
  50% {
    transform: scale(1.1);
    opacity: 1;
  }
  70% {
    transform: scale(0.95);
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
`;

const popOut = keyframes`
  0% {
    transform: scale(1);
    opacity: 1;
  }
  100% {
    transform: scale(0);
    opacity: 0;
  }
`;

type Notice = {
  id: number;
  type: BubbleToastType;
  title: string;
  duration: number;
  catalog?: ModelState;
};

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publish() {
  listeners.forEach((listener) => listener());
}

let sequence = 0;
let notice: Notice | null = null;
let disconnected: Notice | null = null;

// 原提示优先。提示显示期间仍接收任务进度，恢复时只显示尚未结束的最新状态。
const current = () => notice ?? disconnected;

export function showBubbleToast(
  title: string,
  type: BubbleToastType = 'info',
  duration = 3000,
): void {
  const text = title?.replace(/\s+/g, ' ').trim();
  if (!text) return;
  notice = { id: ++sequence, type, title: text, duration };
  publish();
}

export function showConnectionToast(title: string, state: 'connected' | 'retrying' | 'failed'): void {
  // Connection events can race with a failed or unconfirmed send.
  const connected = state === 'connected';
  disconnected = connected ? null : {
    id: ++sequence, type: state === 'failed' ? 'error' : 'warning', title, duration: 0,
  };
  if (notice && notice.duration > 0 && (notice.type === 'warning' || notice.type === 'error')) {
    publish();
    return;
  }
  if (connected) showBubbleToast(title, 'success', 2000);
  else {
    notice = null;
    publish();
  }
}

let lastVoiceHint = -Infinity;
export function voiceHint(text: string) {
  const now = performance.now();
  if (now - lastVoiceHint < 3000) return;
  lastVoiceHint = now;
  showBubbleToast(text, 'info', 2200);
}

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function ProgressText({ item }: { item: Task }) {
  const [time, tick] = useState(Date.now);
  const [compact, setCompact] = useState(() => window.innerWidth < 480);
  useEffect(() => {
    const resize = () => setCompact(window.innerWidth < 480);
    const timer = setInterval(() => tick(Date.now()), 1000);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      clearInterval(timer);
    };
  }, []);
  const elapsed = Math.max(0, Math.floor(((item.ended ?? time) - item.started) / 1000));
  const wait = Math.floor((time - item.last) / 1000);
  const phase = taskLabel(item);
  const parallel = !item.outcome && item.pending > 1;
  const status = parallel ? `同时进行 ${item.pending} 项` : `已调用 ${item.count} 次`;
  const duration =
    elapsed < 60 ? `${elapsed} 秒` : `${Math.floor(elapsed / 60)} 分 ${elapsed % 60} 秒`;
  const parts = [phase];
  if (parallel || item.count > 0) {
    const brief = parallel ? `${item.pending}项并行` : `${item.count}次`;
    parts.push(compact ? brief : status);
  }
  parts.push(compact ? clock(elapsed) : duration);
  if (!item.outcome && wait >= 15) parts.push(compact ? `等待 ${clock(wait)}` : `距上次进展 ${wait} 秒`);
  return <>{parts.join(' · ')}</>;
}

export function BubbleToast({ item, visible, children }: {
  item: Task | Notice;
  visible: boolean;
  children?: React.ReactNode;
}) {
  const progress = 'stage' in item;
  const type = progress ? 'info' : item.type;
  const config = typeConfig[type];
  const catalog = !progress ? item.catalog : undefined;
  const interactive = (progress || !!catalog || !!children) && visible;
  const hoverId = children ? 'plan-alert-' + item.id : 'model-alert';
  useEffect(() => {
    if (interactive) return () => window.api?.updateComponentHover?.(hoverId, false);
  }, [interactive, hoverId]);
  const action = catalog?.busy ? '切换中…' : catalog?.models.length ? '重新选择' : '刷新列表';
  return (
    <Box
      data-bubble-toast={progress ? 'progress' : type}
      position="relative"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      transformOrigin="right bottom"
      w="max-content"
      maxW={children ? "min(340px, calc(100vw - 24px))" : "calc(100vw - 24px)"}
      opacity={!visible ? 0 : 1}
      animation={
        !visible ? `${popOut} 0.3s ease-out forwards` : `${bounceIn} 0.5s ease-out forwards`
      }
      zIndex={children ? 1050 : 500}
      pointerEvents={interactive ? 'auto' : 'none'}
      onMouseEnter={
        interactive ? () => window.api?.updateComponentHover?.(hoverId, true) : undefined
      }
      onMouseLeave={
        interactive ? () => window.api?.updateComponentHover?.(hoverId, false) : undefined
      }
      title={!progress && catalog ? item.title : undefined}
      role={catalog || children ? 'status' : undefined}
    >
      {/* 气泡尖角 - 使用伪元素 */}
      <Box
        position="relative"
        _before={{
          content: '""',
          position: 'absolute',
          top: '-8px',
          right: '12px',
          width: 0,
          height: 0,
          borderLeft: '6px solid transparent',
          borderRight: '6px solid transparent',
          borderBottom: '8px solid',
          borderBottomColor: config.color,
        }}
        _after={{
          content: '""',
          position: 'absolute',
          top: '-6px',
          right: '14px',
          width: 0,
          height: 0,
          borderLeft: '4px solid transparent',
          borderRight: '4px solid transparent',
          borderBottom: '6px solid',
          borderBottomColor: config.bg,
        }}
      >
        {/* 气泡主体 */}
        <Box
          bg={config.bg}
          borderRadius="10px"
          px={3}
          py={2}
          boxShadow="0 2px 10px rgba(0, 0, 0, 0.12)"
          border="1px solid"
          borderColor={config.color}
          minW="80px"
          textAlign="center"
        >
          <Flex align="center" justify="center" gap={1}>
            {type === 'loading' ? (
              <Spinner flexShrink={0} size="xs" color={config.color} />
            ) : (
              <Text
                data-bubble-icon=""
                flexShrink={0}
                fontSize="xs"
                color={config.color}
                fontWeight="bold"
              >
                {config.icon}
              </Text>
            )}
            <Text
              fontSize="xs"
              fontWeight="500"
              data-bubble-title=""
              maxH={children ? '32vh' : undefined}
              overflowY={children ? 'auto' : undefined}
              minW={0}
              whiteSpace={progress || catalog ? 'nowrap' : 'normal'}
              overflowWrap="anywhere"
              overflow={progress || catalog ? 'hidden' : undefined}
              textOverflow={progress || catalog ? 'ellipsis' : undefined}
              fontVariantNumeric="tabular-nums"
              color="gray.700"
            >
              {progress ? <ProgressText item={item} /> : item.title}
            </Text>
            {catalog && (
              <Text
                flexShrink={0}
                fontWeight="600"
                color="orange.700"
                fontSize="xs"
                whiteSpace="nowrap"
              >
                {action} ▾
              </Text>
            )}
            {progress && (
              <button type="button" style={{ flexShrink: 0, fontSize: 12, color: '#16675f', cursor: 'pointer' }}
                onClick={() => window.dispatchEvent(new Event('show-task-panel'))}>查看任务</button>
            )}
            {catalog && interactive && <ModelSelect alert state={catalog} title={action} />}
          </Flex>
          {children}
        </Box>
      </Box>
    </Box>
  );
}

export function BubbleToastContainer({ children }: { children?: React.ReactNode }) {
  const transient = useSyncExternalStore(subscribe, current);
  const catalog = useChatModels();
  const alert = useMemo<Notice | null>(() => {
    const { source, selected, models, error, partial } = catalog;
    if (!source && !error) return null;
    if (models.some((m) => m.provider === selected?.provider && m.model === selected.model))
      return null;
    const title = error
      ? '模型列表连接失败'
      : partial
        ? '部分模型暂未加载'
        : !models.length
          ? '请在 DSH 中登录或配置模型'
          : selected
            ? selected.model + ' 不可用'
            : '请选择对话模型';
    return { id: -1, title, duration: 0, type: 'warning', catalog };
  }, [catalog]);
  // Reappear after transient connection and task notices. Only a confirmed
  // available selection clears the warning. The menu remains usable as well.
  const [task] = useSyncExternalStore(taskHistory.subscribe, taskHistory.snapshot);
  const [visibleId, setVisibleId] = useState<string>();
  useEffect(() => {
    if (!task) return;
    if (task.ended !== undefined) {
      if (!task.count || task.outcome === 'interrupted') return;
      setVisibleId(task.id);
      const timer = setTimeout(() => setVisibleId(undefined), 3000);
      return () => clearTimeout(timer);
    }
    if (task.count || task.stage !== 'model' || task.cancelling) {
      setVisibleId(task.id);
      return;
    }
    // Short ordinary replies need no extra notification.
    const timer = setTimeout(() => setVisibleId(task.id), Math.max(0, task.started + 3000 - Date.now()));
    return () => clearTimeout(timer);
  }, [task]);
  const progress = task && task.id === visibleId
    && (!task.outcome || (task.count > 0 && task.outcome !== 'interrupted')) ? task : null;
  const active = transient ?? progress ?? alert;
  const [last, setLast] = useState(active);

  // 让最后一条消息走完收起动画。任务计时和状态更新不重新触发弹出动画。
  useLayoutEffect(() => {
    if (active) {
      setLast(active);
      return;
    }
    const timer = setTimeout(() => setLast(null), 300);
    return () => clearTimeout(timer);
  }, [active]);

  useEffect(() => {
    if (!active || !('title' in active) || active.type === 'loading' || active.duration <= 0)
      return;
    const timer = setTimeout(() => {
      if (notice !== active) return;
      notice = null;
      publish();
    }, active.duration);
    return () => clearTimeout(timer);
  }, [active]);

  const item = active ?? last;
  return (
    <Flex position="absolute" right="12px" bottom="12px" direction="column" align="end"
      gap="14px" pointerEvents="none">
      {children}
      {item && (
        <BubbleToast
          key={'stage' in item ? 'task-' + item.id : 'notice-' + item.id}
          item={item}
          visible={!!active}
        />
      )}
    </Flex>
  );
}
