import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { LuChevronDown, LuHistory, LuListChecks } from 'react-icons/lu';
import { useInterrupt } from '@/hooks/utils/use-interrupt';
import { taskReview } from '@/services/task-review';
import { needsReview, taskHistory, taskLabel, type Task } from '@/utils/task-history';
import './task-panel.css';

const hover = (active: boolean) => window.api?.updateComponentHover?.('task-panel', active);
const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
};

function hint(task: Task, now: number) {
  switch (task.outcome) {
    case 'accepted':
      return '结果未知，尚未核实对应轮次和回复，请先查看对话历史。';
    case 'interrupted':
      return '已执行的操作不会撤销，请核对实际结果。';
    case 'disconnected':
      return '结果未知，请核对对话历史和实际操作，避免重复执行。';
    case 'unknown':
      return task.accepted
        ? '缺少完整的执行结果，请先核对历史和实际操作。'
        : '缺少接收回执或轮次关联，请手动核对历史，避免重复执行。';
    case 'tool-error':
      return '已收到回复，部分操作报错，请核对结果。';
    case 'failed':
      return '请先核对已执行的操作。';
    case 'completed':
      return '收到回复不代表文件操作成功。';
    default:
      if (now - task.last >= 30000)
        return '已有 ' + clock(now - task.last) + ' 没有新进展，可核对对话历史。';
      return task.cancelling ? '正在等待中断确认，已执行的操作不会撤销。' : '';
  }
}

function TaskRow({ task, now }: { task: Task; now: number }) {
  const message = hint(task, now);
  return (
    <li data-outcome={task.outcome ?? 'running'}>
      <div className="task-summary">
        <strong>{taskLabel(task)}</strong>
        <time>{new Date(task.started).toLocaleString('zh-CN', {
          month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
        })}</time>
        <span>{clock((task.ended ?? now) - task.started)}</span>
      </div>
      {(task.count > 0 || task.errors > 0) && (
        <p>
          工具调用 {task.count} 次
          {!task.outcome && task.pending > 0 && ' · 进行中 ' + task.pending + ' 项'}
          {task.errors > 0 && ' · 报错 ' + task.errors + ' 次'}
        </p>
      )}
      {!!task.operations.length && (
        <p>
          {task.count > task.operations.length && '… → '}
          {task.operations.join(' → ')}
        </p>
      )}
      {message && <p className="task-hint">{message}</p>}
      {task.inputId && task.uid && (
        <button type="button" onClick={() => window.electron.ipcRenderer.send(
          'task-history-open', { uid: task.uid, inputId: task.inputId },
        )}>定位到本轮</button>
      )}
    </li>
  );
}

function useTasks() {
  const tasks = useSyncExternalStore(taskHistory.subscribe, taskHistory.snapshot);
  const active = taskHistory.active();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active?.id]);
  return { tasks, active, now };
}

function TaskList({ tasks, now }: { tasks: readonly Task[]; now: number }) {
  return (
    <ol onMouseDown={(event) => event.stopPropagation()}>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} now={now} />
      ))}
    </ol>
  );
}

const openHistory = () => window.electron.ipcRenderer.send('task-history-open');

export function PetTaskBar({ turnId }: { turnId: string }) {
  const { tasks, now } = useTasks();
  const [expanded, setExpanded] = useState(false);
  const task = tasks[0];
  if (task?.id !== turnId || !task.hasOperations) return null;
  return (
    <div className="pet-tasks">
      <div className="pet-task-bar">
        <button
          type="button"
          aria-expanded={expanded}
          title={hint(task, now) || '查看当前对话的最近任务'}
          onClick={() => setExpanded((value) => !value)}
        >
          <LuListChecks />
          <strong data-outcome={task.outcome ?? 'running'}>{taskLabel(task)}</strong>
          <span>
            {task.count > 0 && '工具 ' + task.count + ' 次'}
            {task.errors > 0 && ' · 报错 ' + task.errors + ' 次'}
          </span>
          <time>{clock((task.ended ?? now) - task.started)}</time>
          <LuChevronDown />
        </button>
        <button type="button" title="核对对话历史" aria-label="核对对话历史" onClick={openHistory}>
          <LuHistory />
        </button>
      </div>
      {expanded && <TaskList tasks={tasks.filter((item) => item.hasOperations)} now={now} />}
    </div>
  );
}

function OpenPanel({ close }: { close: () => void }) {
  const { tasks, active, now } = useTasks();
  const { interrupt } = useInterrupt();
  const [pendingOnly, setPendingOnly] = useState(false);
  const pending = tasks.filter(needsReview);
  useEffect(() => {
    taskReview.refresh();
    return () => hover(false);
  }, []);
  useEffect(() => {
    if (!pendingOnly || !tasks.some((task) => needsReview(task) && !task.seen)) return;
    const markVisible = () => {
      if (document.visibilityState === 'visible') taskReview.refresh(true);
    };
    markVisible();
    document.addEventListener('visibilitychange', markVisible);
    return () => document.removeEventListener('visibilitychange', markVisible);
  }, [pendingOnly, tasks]);
  return (
    <section
      className="task-panel"
      role="dialog"
      aria-label="任务面板"
      onMouseEnter={() => hover(true)}
      onMouseLeave={() => hover(false)}
    >
      <header>
        <h2>任务面板</h2>
        <span>最近 {tasks.length} 条</span>
        <button type="button" aria-pressed={pendingOnly}
          onClick={() => setPendingOnly(!pendingOnly)}>
          {pendingOnly ? '查看全部' : '待核对 ' + pending.length}
        </button>
        <button type="button" aria-label="关闭任务面板" onClick={close}>
          ×
        </button>
      </header>
      {(pendingOnly ? pending : tasks).length ? (
        <TaskList tasks={pendingOnly ? pending : tasks} now={now} />
      ) : (
        <p className="task-empty">{pendingOnly ? '暂无待核对任务' : '当前对话暂无任务'}</p>
      )}
      <footer>
        <button type="button" onClick={openHistory}>
          核对对话历史
        </button>
        {active && (
          <button
            type="button"
            className="task-cancel"
            disabled={active.cancelling}
            onClick={() => {
              if (taskHistory.active()?.id === active.id) interrupt();
            }}
          >
            {active.cancelling ? '已请求取消' : '中断任务'}
          </button>
        )}
      </footer>
    </section>
  );
}

export function useShowTasks(show: () => void) {
  useEffect(() => {
    window.electron?.ipcRenderer.on('show-task-panel', show);
    window.addEventListener('show-task-panel', show);
    return () => {
      window.electron?.ipcRenderer.removeAllListeners('show-task-panel');
      window.removeEventListener('show-task-panel', show);
    };
  }, [show]);
}

export function TaskPanel() {
  const [open, setOpen] = useState(false);
  useShowTasks(useCallback(() => setOpen(true), []));
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  return open ? <OpenPanel close={() => setOpen(false)} /> : null;
}
