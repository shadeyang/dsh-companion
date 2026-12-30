import { allowMemoryWindow, canManageMemory, watchMemoryOwner } from './management';
import { app, BrowserWindow } from 'electron';
import { readPersona, savePersona } from '../../../portable/persona.mjs';
import { showPrompt } from './prompt';
import { setCompanionLayer } from './window-layer';

const personaPage = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}html,body{height:100%;margin:0;color:#f8f9ff;font:14px/1.55 -apple-system,system-ui,sans-serif;overflow:hidden;color-scheme:dark}
main{height:100%;display:flex;flex-direction:column;background:rgba(24,26,33,.98);border:1px solid #ffffff26;border-radius:16px;overflow:hidden}
header,footer,nav,aside{display:flex;align-items:center;gap:10px}
header{padding:14px 20px 8px;color:#c8cdd9;font-size:12px;-webkit-app-region:drag}
header i{border-radius:50%;width:8px;height:8px;background:#95d8ff}
button,select{border:0;border-radius:8px;background:#ffffff12;padding:7px 13px;cursor:pointer;font:inherit;color:#f0f1f5;flex-shrink:0;-webkit-app-region:no-drag}
button:hover,select:hover{background:#ffffff25}button:focus-visible,select:focus-visible{outline:2px solid #94d5ff}
button.primary{color:#092135;background:#9fd9ff;font-weight:600}button.primary:hover{background:#bce5ff}
button:disabled{opacity:.5;cursor:default}#close{margin-left:auto;padding:1px 9px;font-size:17px}
nav{padding:0 20px}h1{font-size:21px;margin:0;font-weight:600;flex:1}select{font-size:13px;max-width:255px}
p{margin:7px 20px 12px;color:#c5c9d4;font-size:13px}
textarea{width:calc(100% - 40px);margin:0 20px;flex:1;min-height:0;resize:none;border:1px solid #ffffff20;border-radius:11px;background:#0002;padding:14px 16px;outline:none;font:15px/1.85 -apple-system,system-ui,sans-serif;color:inherit;overflow-wrap:anywhere}
textarea:not(:read-only){border-color:#96d7ff99;background:#0003}textarea::selection{background:#335f88}
aside{margin:10px 20px 14px;color:#bdc5d3;font-size:12px}#count{margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums}
footer{padding:13px 20px;justify-content:flex-end;background:#0002;border-top:1px solid #ffffff1a}
#status{flex:1;color:#a6defc;font-size:13px}#status.warn,#discard{color:#ffca9c}
[hidden]{display:none!important}
</style><main>
<header><i></i>DSH Companion　/　分身与记忆<button id="close" aria-label="关闭">×</button></header>
<nav><h1></h1><select id="versions" aria-label="查看历史版本"></select></nav>
<p id="info"></p>
<textarea id="text" aria-label="人格文本" readonly spellcheck="false" autocorrect="off" autocapitalize="off"></textarea>
<aside><span id="note"></span><span id="count"></span></aside>
<footer><span id="status" role="status"></span><button id="discard">放弃修改</button>
<button id="back"></button><button id="action" class="primary"></button></footer>
</main></html>`;

type PersonaScreen = ReturnType<typeof readPersona> & {
  draft?: string;
  status?: string;
  warn?: boolean;
};
type PersonaAction = { op: 'close' | 'refresh' | 'save'; draft?: string };

// Runs in the isolated data page. No document data is put in HTML or URLs.
function personaStep(ui: PersonaScreen): Promise<PersonaAction> {
  return new Promise((resolve) => {
    const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
    const label = (id: string) => document.getElementById(id)!;
    const title = document.querySelector('h1')!;
    const input = document.querySelector('textarea')!;
    const versions = document.querySelector('select')!;
    const action = button('action'),
      back = button('back'),
      discard = button('discard');
    const status = (message: string, warn = false) => {
      label('status').textContent = message;
      label('status').className = warn ? 'warn' : '';
    };
    let editing = false,
      quitting = false;
    const invalid = () => {
      if (!input.value.trim()) return '人格正文不能为空';
      if (input.value.length > ui.limit!) return '正文过长，请删减后再保存';
      if (
        /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]|\{\{|\}\}/.test(input.value)
      )
        return '请去掉制表符、控制字符或双花括号';
      return '';
    };
    const dirty = () => editing && input.value !== ui.body;
    const update = () => {
      const error = editing ? invalid() : '';
      label('count').textContent = input.value.length + (editing ? ' / ' + ui.limit : ' 字符');
      action.disabled = editing && (!dirty() || !!error);
      status(error || (dirty() ? '有未保存的修改' : ''), !!error);
    };
    const render = (draft?: string) => {
      editing = draft !== undefined;
      const past = !editing && versions.selectedIndex > 0;
      const history = past ? ui.history![versions.selectedIndex - 1] : undefined;
      versions.hidden = editing || !ui.history?.length;
      title.textContent = editing ? '编辑人格正文' : past ? '历史人格正文' : '当前人格';
      label('info').textContent = editing
        ? '只修改基础人格。已学习的偏好、记忆规则和角色表情由系统另行添加。'
        : past
          ? '这是保存前的正文。点击「恢复到草稿」可先核对内容，保存后才会生效。'
          : ui.body
            ? '这是当前角色使用的人格全文，包含生效偏好、记忆规则和表情说明。'
            : ui.paused
              ? '分身已暂停。可在「查看和管理记忆」中恢复使用。'
              : '尚未导入分身，当前使用默认人格。';
      input.readOnly = !editing;
      input.value = draft ?? history?.text ?? ui.full;
      input.scrollTop = 0;
      label('note').textContent = editing
        ? '人格会随对话发给所选模型，请勿填写密码等敏感信息。'
        : past
          ? '恢复只影响人格正文，聊天和记忆保持不变。'
          : '不含聊天记录或按问题检索的记忆。';
      action.hidden = !ui.body;
      action.textContent = editing ? '保存修改　⌘S' : past ? '恢复到草稿' : '编辑正文';
      back.textContent = editing ? '取消' : past ? '返回当前' : '刷新';
      discard.hidden = true;
      update();
      if (editing) input.focus();
    };
    versions.replaceChildren(new Option('当前版本', ''));
    for (const { time } of ui.history || []) {
      const d = new Date(time);
      versions.add(new Option('保存前 · ' + d.toLocaleString('zh-CN', { hour12: false })));
    }
    if (ui.history?.length)
      versions.options[0].textContent = '历史版本（' + ui.history.length + '）';
    versions.selectedIndex = 0;
    render(ui.draft);
    if (ui.status) status(ui.status, ui.warn);
    const finish = (op: PersonaAction['op']) => {
      document.onkeydown = null;
      action.disabled = true;
      resolve({ op, draft: op === 'save' ? input.value : undefined });
    };
    const cancel = (exit: boolean) => {
      if (dirty()) {
        quitting = exit;
        discard.hidden = false;
        back.textContent = '继续编辑';
        status('尚未保存，确定放弃修改吗？', true);
      } else if (exit) finish('close');
      else {
        versions.selectedIndex = 0;
        render();
      }
    };
    const primary = () => {
      if (action.disabled || action.hidden) return;
      if (editing) {
        if (dirty() && !invalid()) finish('save');
      } else render(versions.selectedIndex ? input.value : ui.body);
    };
    versions.onchange = (e) => {
      if (e.isTrusted) render();
    };
    input.oninput = () => {
      if (editing) {
        discard.hidden = true;
        back.textContent = '取消';
        update();
      }
    };
    action.onclick = (e) => {
      if (e.isTrusted) primary();
    };
    back.onclick = (e) => {
      if (!e.isTrusted) return;
      if (!discard.hidden) {
        discard.hidden = true;
        back.textContent = '取消';
        update();
        input.focus();
      } else if (editing || versions.selectedIndex) cancel(false);
      else finish('refresh');
    };
    discard.onclick = (e) => {
      if (!e.isTrusted || discard.hidden) return;
      if (quitting) finish('close');
      else {
        versions.selectedIndex = 0;
        render();
      }
    };
    button('close').onclick = (e) => {
      if (e.isTrusted) cancel(true);
    };
    (window as any).requestPersonaClose = () => cancel(true);
    document.onkeydown = (event) => {
      if (!event.isTrusted || event.isComposing) return;
      if (event.key === 'Escape') cancel(!editing);
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (editing) primary();
      }
      if (event.key.toLowerCase() === 'w') {
        event.preventDefault();
        cancel(true);
      }
    };
  });
}

let personaWindow: BrowserWindow | undefined;
export async function openPersona() {
  if (!(await allowMemoryWindow())) return;
  if (personaWindow && !personaWindow.isDestroyed()) {
    personaWindow.show();
    personaWindow.focus();
    return;
  }
  const root = process.env.COMPANION_ROOT!;
  const win = (personaWindow = new BrowserWindow({
    title: 'DSH Companion · 当前人格',
    width: 700,
    height: 590,
    minWidth: 540,
    minHeight: 420,
    frame: false,
    transparent: true,
    show: false,
    skipTaskbar: true,
    fullscreenable: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      partition: 'companion-persona',
    },
  }));
  const close = () => {
    if (!win.isDestroyed()) win.destroy();
  };
  watchMemoryOwner(win);
  app.once('before-quit', close);
  win.on('closed', () => {
    app.off('before-quit', close);
    if (personaWindow === win) personaWindow = undefined;
  });
  win.on('close', (e) => {
    e.preventDefault();
    void win.webContents.executeJavaScript('window.requestPersonaClose?.()').catch(() => {});
  });
  setCompanionLayer(win, 'panel');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('before-input-event', (e, key) => {
    if (key.type !== 'keyDown' || !key.meta || key.isComposing) return;
    const actions = {
      a: 'selectAll',
      c: 'copy',
      x: 'cut',
      v: 'paste',
      z: key.shift ? 'redo' : 'undo',
    } as const;
    const method = actions[key.key.toLowerCase() as keyof typeof actions];
    if (method && typeof method === 'string') {
      e.preventDefault();
      win.webContents[method]();
    }
  });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(personaPage));
    if (!(await canManageMemory()) || win.isDestroyed()) return;
    let ui: PersonaScreen = readPersona(root);
    win.show();
    win.focus();
    while (!win.isDestroyed()) {
      const answer: PersonaAction = await win.webContents.executeJavaScript(
        '(' + personaStep.toString() + ')(' + JSON.stringify(ui) + ')',
      );
      if (answer.op === 'close' || !(await canManageMemory()) || win.isDestroyed()) break;
      if (answer.op === 'refresh') {
        ui = readPersona(root);
        continue;
      }
      if (answer.op !== 'save' || !ui.revision) break;
      try {
        savePersona(root, ui.revision, answer.draft);
      } catch (e) {
        const message =
          e.message === 'CONFLICT'
            ? '分身已变更，未覆盖。请复制草稿，取消编辑后刷新。'
            : e.message === 'INVALID_TEXT'
              ? '请检查正文长度和特殊字符。'
              : '未保存，请检查本机数据目录的读写权限。';
        ui = { ...ui, draft: answer.draft, warn: true, status: message };
        continue;
      }
      ui = { ...readPersona(root), status: '已保存，下次生成回复时加载。' };
    }
  } catch {
    if (!win.isDestroyed()) {
      close();
      await showPrompt({
        message: '暂时无法读取当前人格',
        detail: '请检查本机分身数据是否完整。',
        buttons: ['知道了'],
      });
    }
  } finally {
    close();
  }
}
