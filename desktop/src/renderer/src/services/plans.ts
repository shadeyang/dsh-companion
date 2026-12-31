import { create } from 'zustand';
import { typedSpeaker, onSpeakerChange } from '@/components/ui/speaker-picker';
import { showBubbleToast } from '@/components/ui/bubble-toast';
import { useDraft, clearDraft } from './composer';

export type Plan = { id: string; at: number; text: string; source: string };
export type Preview = {
  kind: 'followup' | 'reminder';
  id?: string;
  at: number | null;
  text: string;
};
type Focus = { duration: number; until: number; remaining: number };
type State = {
  owner?: string;
  visible: boolean;
  rows: Plan[];
  due?: Plan;
  preview?: Preview;
  reminder?: {
    status: string;
    grant?: number;
    lists?: { account: string; name: string; local: boolean }[];
    receipt?: string;
  };
  list?: boolean;
  focus?: Focus;
  custom?: boolean;
  saving?: boolean;
};
export const usePlans = create<State>(() => ({ visible: false, rows: [] }));
const state = usePlans.getState;
const update = usePlans.setState;
type Connection = Pick<WebSocket, 'readyState' | 'send'>;
let socket: Connection | undefined;
let query = 0;
let dueTimer: ReturnType<typeof setTimeout>;
let receiptTimer: ReturnType<typeof setTimeout>;
let focusTimer: ReturnType<typeof setTimeout>;
let pendingPreview: (Preview & { history_uid: string }) | undefined;
const dismissed = new Set<string>();
const reveal = () => {
  if (state().visible) window.dispatchEvent(new Event('show-companion-plans'));
};

export function scopePlans(uid?: string, connection?: Connection) {
  if (!uid) pendingPreview = undefined;
  if (uid === state().owner && socket === connection) return;
  clearTimeout(dueTimer);
  clearTimeout(receiptTimer);
  query++;
  socket = connection;
  if (useDraft.getState().reply) clearDraft();
  update({
    owner: uid,
    rows: [],
    due: undefined,
    preview: undefined,
    reminder: undefined,
    custom: false,
    saving: false,
    list: false,
  });
  if (uid) {
    loadPlans();
    const plan = pendingPreview;
    pendingPreview = undefined;
    if (plan?.history_uid === uid) openPreview(plan);
  }
}
onSpeakerChange((next, previous) => {
  if (
    next.choice !== previous.choice ||
    (next.choice === 'auto' && next.lastVoice !== previous.lastVoice)
  ) {
    scopePlans();
    focusAction('end');
  }
});

export function loadPlans(action?: object) {
  const { owner, saving } = state();
  if (saving || !owner || socket?.readyState !== WebSocket.OPEN) return;
  if (action) update({ saving: true });
  socket.send(
    JSON.stringify({
      type: 'followups',
      query: ++query,
      person: typedSpeaker(),
      history_uid: owner,
      action,
    }),
  );
  clearTimeout(receiptTimer);
  receiptTimer = setTimeout(() => {
    query++;
    update({ saving: false, rows: [], due: undefined });
    if (action) showBubbleToast('保存结果未知，请重新打开约定列表核对', 'warning');
  }, 5000);
}

export function receivePlans(message: { query: number; history_uid: string; rows?: Plan[] }) {
  const { owner, visible, saving } = state();
  if (!owner || owner !== message.history_uid || query !== message.query) return;
  clearTimeout(receiptTimer);
  clearTimeout(dueTimer);
  const rows = message.rows || [];
  const reply = useDraft.getState().reply;
  if (reply && !rows.some((r) => r.id === reply.id && r.text === reply.text && r.at === reply.at))
    clearDraft();
  if (!message.rows) showBubbleToast('无法核对约定，请检查身份、来源和时间', 'warning');
  const now = Date.now();
  const next = visible ? rows.find((p) => p.at <= now && !dismissed.has(p.id + p.at)) : undefined;
  const future = rows.find((p) => p.at > now);
  update({
    rows,
    due: next,
    saving: false,
    ...(saving && message.rows ? { preview: undefined } : {}),
  });
  if (future && visible)
    dueTimer = setTimeout(() => loadPlans(), Math.min(future.at - now, 2147483647));
}

export function openPreview(plan: Preview & { history_uid: string }) {
  if (!state().owner) {
    pendingPreview = plan;
    return;
  }
  if (plan.history_uid !== state().owner) return;
  if (
    state().saving ||
    (state().preview && ['busy', 'unknown', 'saved'].includes(state().reminder?.status || ''))
  ) {
    showBubbleToast('请先核对当前操作的结果', 'warning');
    return;
  }
  update({ preview: plan, reminder: undefined, list: false });
  reveal();
}
export function dismiss(plan: Plan, reply = false) {
  if (!state().owner || state().saving || !state().rows.includes(plan)) return;
  if (reply) {
    const d = useDraft.getState();
    if (d.question || d.reply || d.image) {
      showBubbleToast('请先处理当前草稿', 'warning');
      return;
    }
    const { at, id, text } = plan;
    useDraft.setState({
      reply: { at, id, text, uid: state().owner! },
    });
    window.dispatchEvent(new Event('reply-to-plan'));
  }
  dismissed.add(plan.id + plan.at);
  update({ due: undefined, list: false });
  loadPlans();
}

export function focusAction(action: string, minutes = 25) {
  const { focus, owner } = state();
  const now = Date.now();
  let next: Focus | undefined;
  if (action === 'start' && owner && Number.isInteger(minutes) && minutes >= 1 && minutes <= 180) {
    if (focus && (focus.until || focus.remaining)) return;
    next = { until: now + minutes * 60000, duration: minutes, remaining: 0 };
    update({ custom: false });
  } else if (action === 'pause' && focus?.until) {
    next = { ...focus, remaining: Math.max(0, focus.until - now), until: 0 };
  } else if (action === 'resume' && owner && focus?.remaining) {
    next = { ...focus, remaining: 0, until: now + focus.remaining };
  } else if (action === 'custom' && owner && !focus && state().visible) {
    update({ custom: true });
    return;
  } else if (action !== 'end' || !focus) return;
  clearTimeout(focusTimer);
  update({ focus: next });
  window.electron?.ipcRenderer.send('focus-state', next);
  if (next?.until) {
    const until = next.until;
    const tick = () => {
      const left = until - Date.now();
      if (left > 0) focusTimer = setTimeout(tick, left);
      else focusAction('pause');
    };
    tick();
  }
}

export function installPlans() {
  const listener = (_: unknown, action: string, minutes: number) => focusAction(action, minutes);
  window.electron?.ipcRenderer.on('companion-focus', listener);
  const unlock = window.api?.onCompanionLocked?.((locked) => {
    if (locked) focusAction('pause');
  });
  const visibility = window.api?.onRenderVisibility?.((visible) => {
    update({ visible, due: undefined, custom: visible && state().custom });
    if (visible) loadPlans();
    else clearTimeout(dueTimer);
  });
  return () => {
    unlock?.();
    visibility?.();
    window.electron?.ipcRenderer.removeListener('companion-focus', listener);
  };
}
