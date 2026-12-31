import { useLayoutEffect, useRef, useState } from 'react';
import { LuTimer } from 'react-icons/lu';
import {
  dismiss,
  focusAction,
  loadPlans,
  openPreview,
  usePlans,
  type Plan,
} from '@/services/plans';
import { BubbleToast } from './bubble-toast';
import './plan-feedback.css';

const breakText = '专注时间到了，起来休息一下吧。';

export function FollowupActions({ item, due }: { item: Plan; due: boolean }) {
  const saving = usePlans((s) => s.saving);
  const reschedule = () => {
    const { owner, rows } = usePlans.getState();
    if (owner && rows.includes(item))
      openPreview({ ...item, kind: 'followup', history_uid: owner });
  };
  return (
    <>
      {due && (
        <button disabled={saving} onClick={() => dismiss(item, true)}>
          回复
        </button>
      )}
      <button disabled={saving} onClick={reschedule}>
        {due ? '改天' : '改期'}
      </button>
      <button disabled={saving} onClick={() => loadPlans({ op: 'remove', id: item.id })}>
        {due ? '结束' : '取消约定'}
      </button>
      {due && (
        <button disabled={saving} onClick={() => dismiss(item)}>
          忽略
        </button>
      )}
    </>
  );
}

function BreakActions({ duration }: { duration: number }) {
  return (
    <>
      <button onClick={() => focusAction('start', duration)}>继续专注</button>
      <button onClick={() => focusAction('end')}>结束</button>
    </>
  );
}

export function FocusBreak({ duration }: { duration: number }) {
  return (
    <>
      <strong>{breakText}</strong>
      <div>
        <BreakActions duration={duration} />
      </div>
    </>
  );
}

// Keep private questions out of the transient toast history and its exit animation.
export function PlanBubble() {
  const { owner, visible, due, focus, preview } = usePlans();
  if (!owner || !visible) return null;
  return (
    <>
      {focus && !focus.until && !focus.remaining && (
        <BubbleToast visible item={{ id: -2, type: 'info', duration: 0, title: breakText }}>
          <div className="plan-actions" data-plan-bubble="focus">
            <BreakActions duration={focus.duration} />
          </div>
        </BubbleToast>
      )}
      {due && preview?.id !== due.id && (
        <BubbleToast visible item={{ id: -3, type: 'info', duration: 0, title: due.text }}>
          <div className="plan-actions" data-plan-bubble="followup">
            <FollowupActions item={due} due />
          </div>
        </BubbleToast>
      )}
    </>
  );
}

const hover = (active: boolean) => window.api?.updateComponentHover?.('focus-dialog', active);
function DurationForm() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [minutes, setMinutes] = useState('25');
  const valid = /^\d+$/.test(minutes) && +minutes >= 1 && +minutes <= 180;
  const cancel = () => usePlans.setState({ custom: false });
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector('input')?.select();
    return () => {
      element.close();
      hover(false);
    };
  }, []);
  return (
    <dialog ref={dialog} className="focus-dialog" aria-labelledby="focus-title" onCancel={cancel}>
      <form
        className="pet-dialog"
        onMouseEnter={() => hover(true)}
        onMouseLeave={() => hover(false)}
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) focusAction('start', +minutes);
        }}
      >
        <header>
          <LuTimer size={17} />
          <strong id="focus-title">自定义专注时长</strong>
          <button type="button" aria-label="关闭" onClick={cancel}>
            ×
          </button>
        </header>
        <label>
          <input
            aria-label="专注时长"
            type="number"
            min="1"
            max="180"
            required
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
          分钟
        </label>
        <footer>
          <span>请输入 1–180 的整数</span>
          <button type="button" onClick={cancel}>
            取消
          </button>
          <button type="submit" disabled={!valid}>
            开始专注
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function FocusDialog() {
  const open = usePlans((s) => s.owner && s.visible && s.custom);
  return open ? <DurationForm /> : null;
}
