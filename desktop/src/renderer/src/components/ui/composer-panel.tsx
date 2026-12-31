import { useState } from 'react';
import { LuScanText, LuCalendarClock } from 'react-icons/lu';
import { prepareImage, removeImage, useDraft, content, clearDraft } from '@/services/composer';
import { usePlans, loadPlans, focusAction, type Preview } from '@/services/plans';
import { FollowupActions, FocusBreak } from './plan-feedback';
import { localTime, PlanTime, timeParts } from './plan-time';
import './composer-panel.css';

const update = usePlans.setState;
export function ComposerTools() {
  const owner = usePlans((s) => s.owner);
  const listOpen = usePlans((s) => !!s.list);
  const image = useDraft((d) => !!d.image);
  return (
    <span className="composer-tools" onMouseDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        title="框选截图识字 · 也可粘贴或拖入图片"
        aria-label="框选截图识字"
        disabled={image}
        onClick={() => void prepareImage()}
      >
        <LuScanText size={17} />
      </button>
      {owner && (
        <button
          type="button"
          title="我的约定与专注"
          aria-label="我的约定与专注"
          aria-expanded={listOpen}
          onClick={() => {
            const list = !usePlans.getState().list;
            update({ list });
            if (list) loadPlans();
          }}
        >
          <LuCalendarClock size={16} />
        </button>
      )}
    </span>
  );
}
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function Editor({ plan }: { plan: Preview }) {
  const [text, setText] = useState(plan.text);
  const [time, setTime] = useState(() => timeParts(plan.at));
  const { day, hour, minute } = time;
  const date = day && hour && minute
    ? day + 'T' + hour.padStart(2, '0') + ':' + minute.padStart(2, '0')
    : '';
  const [tz] = useState(zone);
  const [id] = useState(() => plan.id || crypto.randomUUID());
  const [error, setError] = useState('');
  const saving = usePlans((s) => s.saving);
  const reminder = plan.kind === 'reminder';
  const owner = usePlans((s) => s.owner);
  const result = usePlans((s) => s.reminder);
  const status = result?.status;
  const [index, choose] = useState(-1);
  const [privateList, verify] = useState(false);
  const target = result?.lists?.[index];
  const pending = status === 'busy';
  const locked = pending || status === 'unknown' || status === 'saved';
  const close = () => update({ preview: undefined, reminder: undefined });
  const openReminders = () => {
    window.electron.ipcRenderer
      .invoke('local-reminder', { op: 'open', uid: owner })
      .then((message) => {
        if (message) setError('请手动打开「提醒事项」');
      })
      .catch(() => setError('请手动打开「提醒事项」'));
  };
  const request = async (op: 'authorize' | 'save', at?: number) => {
    const current = usePlans.getState();
    if (locked || current.preview !== plan || current.reminder?.status === 'busy') return;
    const receipt =
      op === 'save' && target
        ? text.trim() +
          ' · ' +
          date.replace('T', ' ') +
          ' · ' +
          target.account +
          ' / ' +
          target.name
        : undefined;
    setError('');
    update({ reminder: { status: 'busy', receipt } });
    try {
      const response = await window.electron.ipcRenderer.invoke('local-reminder', {
        op,
        uid: owner,
        ...(op === 'save'
          ? { at, text: text.trim(), zone: tz, grant: result?.grant, index, privateList }
          : {}),
      });
      if (usePlans.getState().preview !== plan) return;
      if (op === 'authorize') {
        choose(response.lists?.length === 1 ? 0 : -1);
        verify(false);
      }
      update({ reminder: { ...response, receipt } });
    } catch {
      if (usePlans.getState().preview === plan)
        update({ reminder: { status: op === 'save' ? 'unknown' : 'unavailable', receipt } });
    }
  };
  const confirm = () => {
    setError('');
    const at = new Date(date).getTime();
    if (
      !date ||
      !(at > Date.now()) ||
      localTime(at) !== date ||
      localTime(at + 3600000) === date ||
      tz !== zone()
    ) {
      setError('请按当前时区重新选择未来时间');
      return;
    }
    if (reminder) return void request('save', at);
    loadPlans({ op: plan.id ? 'edit' : 'create', id, at, text });
  };
  if (status === 'saved' || status === 'unknown')
    return (
      <>
        <strong>
          {status === 'saved' ? '已添加到提醒事项' : '写入结果未知，请先核对，勿重复添加'}
        </strong>
        <p>{result.receipt}</p>
        <p>请在「提醒事项」中核对、改期或取消。到期通知由系统发送，请允许「提醒事项」通知。</p>
        {error && <p role="alert">{error}</p>}
        <button onClick={openReminders}>打开提醒事项</button>
        <button onClick={close}>关闭</button>
      </>
    );
  return (
    <>
      <strong>
        {reminder
          ? pending
            ? result.receipt
              ? '正在写入并核对…'
              : '正在检查可写列表…'
            : '系统提醒 · 待确认'
          : '约好接着聊'}
      </strong>
      <input
        aria-label={reminder ? '提醒内容' : '约定问句'}
        disabled={locked}
        maxLength={256}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <span>{tz} · {date ? '请核对时间' : '请明确未来时间'}</span>
      <PlanTime value={time} onChange={setTime} disabled={locked} />
      {reminder ? (
        status === 'ready' ? (
          <>
            <select
              aria-label="提醒事项列表"
              value={index}
              onChange={(event) => {
                choose(Number(event.target.value));
                verify(false);
              }}
            >
              <option value={-1} disabled>
                选择个人提醒列表
              </option>
              {result.lists.map((list, i) => (
                <option key={i} value={i}>
                  {list.account} / {list.name}
                  {list.local ? '（本机）' : '（可同步）'}
                </option>
              ))}
            </select>
            {target && !target.local && (
              <label className="private-list">
                <input
                  type="checkbox"
                  checked={privateList}
                  onChange={(e) => verify(e.target.checked)}
                />
                此账户可能同步到云端，我确认所选列表未共享
              </label>
            )}
          </>
        ) : (
          !pending && (
            <>
              <p>
                macOS 需要完整访问权限。仅查看可写列表，写入并核对本条提醒，不向模型发送列表或提醒。
              </p>
              {status && (
                <p role="alert">
                  未创建提醒。
                  {
                    {
                      denied: '请在系统设置 → 隐私与安全性 → 提醒事项中允许访问，再重试。',
                      missing: '列表不可用或已更改。请在「提醒事项」中建立个人列表后重新检查。',
                      invalid: '请重新核对内容、未来时间和列表。',
                      failed: '系统保存失败，请检查账户与列表的写入权限。',
                      owner: '请使用本人身份并确认本地服务已连接。',
                      unavailable: '暂时无法连接提醒事项，请重试。',
                    }[status]
                  }
                </p>
              )}
            </>
          )
        )
      ) : (
        <p>仅在应用运行且本人可见时显示，不同步到系统提醒事项。</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div>
        {reminder && !locked && status !== 'ready' && (
          <button onClick={() => void request('authorize')}>授权并检查列表</button>
        )}
        {status === 'missing' && <button onClick={openReminders}>打开提醒事项</button>}
        {(!reminder || status === 'ready') && (
          <button
            disabled={
              !text.trim() ||
              text.length > 256 ||
              saving ||
              (reminder && (!target || (!target.local && !privateList)))
            }
            onClick={confirm}
          >
            {reminder ? '确认写入一次' : '确认保存'}
          </button>
        )}
        <button disabled={saving || pending} onClick={close}>
          {reminder ? '关闭' : '取消'}
        </button>
      </div>
    </>
  );
}

function Plans() {
  const { owner, visible, rows, preview, list, focus } = usePlans();
  if (!owner) return null;
  if (preview)
    return (
      <div hidden={!visible}>
        <Editor key={preview.id || JSON.stringify(preview)} plan={preview} />
      </div>
    );
  if (!visible) return null;
  if (list)
    return (
      <>
        <strong>我的约定</strong>
        {focus && !!(focus.until || focus.remaining) && (
          <div>
            <span>
              {focus.until
                ? '专注至 ' + new Date(focus.until).toLocaleTimeString()
                : '已暂停 · 剩余 ' + Math.ceil(focus.remaining / 60000) + ' 分钟'}
            </span>
            <button onClick={() => focusAction(focus.until ? 'pause' : 'resume')}>
              {focus.until ? '暂停' : '继续'}
            </button>
            <button onClick={() => focusAction('end')}>结束</button>
          </div>
        )}
        {rows.length ? (
          rows.map((item) => (
            <section key={item.id}>
              <p>
                {new Date(item.at).toLocaleString()} · {item.text}
              </p>
              <div>
                <FollowupActions item={item} due={false} />
              </div>
            </section>
          ))
        ) : (
          <p>暂无约定。可以对我说“明天下午三点再问我练琴怎么样”。</p>
        )}
      </>
    );
  if (focus && !focus.until && !focus.remaining) return <FocusBreak duration={focus.duration} />;
  return null;
}

export function ComposerPanel({ windowMode = false }: { windowMode?: boolean }) {
  const draft = useDraft();
  const { image, reply } = draft;
  return (
    <div
      className={windowMode ? 'composer-panel window-panel' : 'composer-panel'}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Plans />
      {reply && (
        <section aria-label="正在回复约定">
          <div>
            <strong>正在回复约定</strong>
            <button onClick={clearDraft}>取消回复</button>
          </div>
          <p>{reply.text}</p>
        </section>
      )}
      {image && (
        <>
          <div>
            {image.url && <img src={image.url} alt="本机图片预览" />}
            <span>
              {image.busy
                ? '正在本机识字…'
                : '只发下方文字和问题 · ' + content(draft).length + '/4096'}
            </span>
            <button onClick={removeImage}>移除</button>
          </div>
          {image.error && <p>{image.error}</p>}
          {!image.busy && (
            <textarea
              rows={3}
              aria-label="将发送的识别文字"
              value={image.text}
              onChange={(e) => useDraft.setState({ image: { ...image, text: e.target.value } })}
            />
          )}
        </>
      )}
    </div>
  );
}
