import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { LuChevronDown, LuHistory, LuListChecks } from 'react-icons/lu';
import { useInterrupt } from '@/hooks/utils/use-interrupt';
import { taskHistory, taskLabel, type Task } from '@/utils/task-history';
import './task-panel.css';

const hover = (active: boolean) => window.api?.updateComponentHover?.('task-panel', active);
const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
};

function hint(task: Task, now: number) {
  switch (task.outcome) {
    case 'interrupted':
      return '已执行的操作不会撤销，请核对实际结果。';
    case 'disconnected':
      return '结果未知，请核对对话历史和实际操作，避免重复执行。';
    case 'unknown':
      return '请先核对对话历史和实际操作，避免重复执行。';
    case 'tool-error':
      return '已收到回复，部分操作报错，请核对结果。';
    case 'failed':
      return '请先核对已执行的操作。';
    case 'completed':
      return '';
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
        <time>{new Date(task.started).toLocaleTimeString('zh-CN', { hour12: false })} 开始</time>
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

export function PetTaskBar() {
  const { tasks, now } = useTasks();
  const [expanded, setExpanded] = useState(false);
  const latest = tasks[0];
  return (
    <div className="pet-tasks">
      <div className="pet-task-bar">
        <button
          type="button"
          aria-expanded={!!latest && expanded}
          disabled={!latest}
          title={latest && (hint(latest, now) || '查看当前对话的最近任务')}
          onClick={() => setExpanded((value) => !value)}
        >
          <LuListChecks />
          {latest ? (
            <>
              <strong data-outcome={latest.outcome ?? 'running'}>{taskLabel(latest)}</strong>
              <span>
                {latest.count > 0 && '工具 ' + latest.count + ' 次'}
                {latest.errors > 0 && ' · 报错 ' + latest.errors + ' 次'}
              </span>
              <time>{clock((latest.ended ?? now) - latest.started)}</time>
              <LuChevronDown />
            </>
          ) : (
            '当前对话暂无任务'
          )}
        </button>
        <button type="button" title="核对对话历史" aria-label="核对对话历史" onClick={openHistory}>
          <LuHistory />
        </button>
      </div>
      {latest && expanded && <TaskList tasks={tasks} now={now} />}
    </div>
  );
}

function OpenPanel({ close }: { close: () => void }) {
  const { tasks, active, now } = useTasks();
  const { interrupt } = useInterrupt();
  useEffect(() => () => hover(false), []);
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
        <span>当前对话 · 最近 {tasks.length} 条</span>
        <button type="button" aria-label="关闭任务面板" onClick={close}>
          ×
        </button>
      </header>
      {tasks.length ? (
        <TaskList tasks={tasks} now={now} />
      ) : (
        <p className="task-empty">当前对话暂无任务</p>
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
