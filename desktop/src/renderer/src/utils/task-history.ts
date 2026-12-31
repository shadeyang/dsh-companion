// Operation details stay in memory. Only the current owner can restore verified summaries.
const activities = new Map([
  ['system', '查询系统状态'],
  ['read', '读取文件'],
  ['write', '更新文件'],
  ['computer', '操作电脑'],
  ['command', '执行命令'],
]);
type Outcome = 'accepted' | 'completed' | 'failed' | 'interrupted' | 'disconnected' | 'unknown' | 'tool-error';
type Frame = {
  stage?: string;
  request_id?: string;
  history_uid?: string;
  count?: number;
  category?: string;
  pending?: number;
  errors?: number;
};
export type Summary = {
  streamId: string;
  requestId: string;
  uid?: string;
  inputId?: string;
  outcome: Outcome;
  started: number;
  ended?: number;
  seen?: boolean;
};

export type Task = {
  requestId?: string;
  uid?: string;
  inputId?: string;
  accepted?: boolean;
  seen?: boolean;
  synced?: boolean;
  id: string;
  started: number;
  last: number;
  ended?: number;
  outcome?: Outcome;
  cancelling: boolean;
  hasOperations: boolean;
  stage: 'model' | 'tool' | 'approval';
  count: number;
  pending: number;
  errors: number;
  operations: string[];
};

const outcomes: Record<Outcome, string> = {
  accepted: '本机已接收',
  completed: '回复已完成',
  'tool-error': '工具报错',
  failed: '任务失败',
  interrupted: '本轮已中断',
  disconnected: '连接断开',
  unknown: '结果未知',
};

export function taskLabel(task: Task) {
  if (task.outcome) return outcomes[task.outcome];
  if (task.cancelling) return '已请求取消';
  if (task.stage === 'approval') return '等待授权';
  if (task.stage === 'tool' && task.pending === 1 && task.count === 1)
    return task.operations[0] ?? '执行中';
  return '执行中';
}

function numberOr(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function needsReview(task: Task) {
  return !!task.outcome && task.outcome !== 'completed';
}

function initial(id: string, started: number): Task {
  return {
    id, started, last: started, stage: 'model', cancelling: false,
    hasOperations: false, count: 0, pending: 0, errors: 0, operations: [],
  };
}

export class TaskHistory {
  private uid?: string;
  private tasks: Task[] = [];
  private listeners = new Set<() => void>();
  snapshot = () => this.tasks;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  active() {
    const latest = this.tasks[0];
    return latest?.outcome ? undefined : latest;
  }

  private publish(tasks: Task[]) {
    this.tasks = tasks;
    this.listeners.forEach((fn) => fn());
  }

  scope(uid?: string) {
    if (!uid || this.uid === uid) return;
    this.uid = uid;
    this.publish([]);
  }

  clear() {
    this.uid = undefined;
    this.publish([]);
  }

  receipt(requestId: string, accepted: boolean, now = Date.now()) {
    if (this.tasks.some((task) => task.requestId === requestId)) return;
    const row: Task = {
      ...initial(requestId, now), requestId, accepted, ended: now,
      outcome: accepted ? 'accepted' : 'unknown',
    };
    const tasks = this.tasks.slice();
    tasks.splice(this.active() ? 1 : 0, 0, row);
    this.publish(tasks.slice(0, 8));
  }

  restore(rows: Summary[], unconfirmed: Task[] = []) {
    const active = this.active();
    const merged: Task[] = [];
    for (const row of rows.slice(0, 8)) {
      if (!Object.prototype.hasOwnProperty.call(outcomes, row.outcome) || !row.requestId || !row.streamId) continue;
      if (row.streamId === active?.id) continue;
      const prior = this.tasks.find((task) =>
        task.id === row.streamId && task.requestId === row.requestId);
      if (prior?.ended && row.outcome === 'accepted') continue;
      merged.push({
        ...(prior ?? initial(row.streamId, row.started)),
        requestId: row.requestId, started: row.started, uid: row.uid, inputId: row.inputId,
        ended: row.ended, outcome: row.outcome, accepted: true, synced: true,
        seen: row.seen || (prior?.seen && prior.outcome === row.outcome),
      });
    }
    for (const task of [...this.tasks, ...unconfirmed]) {
      if (task === active || task.synced || merged.some((r) =>
        r.id === task.id || (task.id === task.requestId && r.requestId === task.requestId))) continue;
      merged.push(task);
    }
    merged.sort((a, b) => b.started - a.started);
    if (active) merged.unshift(active);
    this.publish(merged.slice(0, 8));
  }

  reviewed() {
    const reviewed = this.tasks.filter((task) => needsReview(task) && !task.seen);
    if (reviewed.length) this.publish(this.tasks.map((task) =>
      reviewed.includes(task) ? { ...task, seen: true } : task));
    return reviewed.map(({ id, outcome }) => ({ streamId: id, outcome }));
  }

  progress(id: string, frame: Frame, now = Date.now()) {
    const { stage } = frame;
    if (stage === 'start') {
      this.scope(frame.history_uid);
      const existing = this.tasks.find((task) => task.id === id);
      if (existing && existing.outcome !== 'accepted') return;
      this.finish(this.active()?.id, 'unknown', now);
      this.publish([
        { ...initial(id, now), requestId: frame.request_id, accepted: !!frame.request_id },
        ...this.tasks.filter((t) => t.id !== id && t.id !== frame.request_id).slice(0, 7),
      ]);
      return;
    }

    const task = this.active();
    if (!task || task.id !== id) return;
    if (stage === 'done') {
      const result =
        task.pending || task.stage === 'approval'
          ? 'unknown'
          : task.errors
            ? 'tool-error'
            : 'completed';
      this.finish(id, result, now);
      return;
    }
    if (stage !== 'model' && stage !== 'tool' && stage !== 'approval') return;
    const count = numberOr(frame.count, task.count);
    const pending = numberOr(frame.pending, task.pending);
    const errors = numberOr(frame.errors, task.errors);
    if (count < task.count || errors < task.errors) return;
    if (
      count === task.count &&
      pending === task.pending &&
      errors === task.errors &&
      stage === task.stage
    )
      return;
    const operations =
      count > task.count
        ? [...task.operations.slice(-11), activities.get(frame.category ?? '') ?? '调用工具']
        : task.operations;
    // Every chat starts in the model stage. Remember tool and approval activity
    // even when the final model step has no pending calls.
    const hasOperations =
      task.hasOperations || stage !== 'model' || count > 0 || pending > 0 || errors > 0;
    this.publish([
      { ...task, last: now, stage, count, pending, errors, operations, hasOperations },
      ...this.tasks.slice(1),
    ]);
  }

  requestCancel(id?: string) {
    const task = this.active();
    if (task && task.id === id && !task.cancelling)
      this.publish([{ ...task, cancelling: true }, ...this.tasks.slice(1)]);
  }

  finish(id: string | undefined, outcome: Outcome, now = Date.now()) {
    const task = this.active();
    if (!task || task.id !== id) return;
    this.publish([{ ...task, outcome, ended: now }, ...this.tasks.slice(1)]);
  }

  reset(id?: string, reason?: string) {
    if (!reason) return; // A speech retry also resets the stream, without ending the turn.
    this.finish(
      id,
      reason === 'failed' || reason === 'interrupted' || reason === 'disconnected'
        ? reason
        : 'unknown',
    );
  }
}

export const taskHistory = new TaskHistory();
