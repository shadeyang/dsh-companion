import { weatherCity, setWeatherCity } from '../../../plugin/weather.mjs';
import { automatic, setAutomatic } from '../../../plugin/reflection.mjs';
import { openPersona } from './persona-editor';
import { setCompanionLayer } from './window-layer';
import { withPrompt } from './prompt';
import { app, BrowserWindow, dialog, shell, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import {
  describe,
  toggle,
  saveIdentity,
  readIdentity,
  manifest,
  replaceIdentity,
} from '../../../portable/identity.mjs';
import { desktop } from '../../../plugin/desktop-client.mjs';

const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}html,body{height:100%;margin:0;color:#fff;font:14px/1.55 -apple-system,system-ui,sans-serif;overflow:hidden}
main{height:100%;display:flex;flex-direction:column;background:rgba(24,26,33,.97);border:1px solid #ffffff26;border-radius:16px;overflow:hidden}
header,footer,article,#filters{display:flex;align-items:center;gap:10px}
header{padding:15px 19px 8px;color:#d2d6e1;font-size:12px;-webkit-app-region:drag}
header .dot{border-radius:50%;width:8px;height:8px;background:#95d8ff}
button{border:0;border-radius:8px;background:#ffffff12;padding:7px 13px;cursor:pointer;font:inherit;color:#f0f1f5;flex-shrink:0;-webkit-app-region:no-drag}
button:hover{background:#ffffff25}button:focus-visible,input:focus-visible{outline:2px solid #94d5ff}
button.primary{color:#092135;background:#9fd9ff;font-weight:550}button.primary:hover{background:#bce5ff}
button:disabled{opacity:.6;cursor:default}#close{margin-left:auto;padding:1px 9px;font-size:17px}
section{flex:1;min-height:0;overflow:auto;padding:5px 20px 12px}
h1{font-size:20px;margin:0 0 5px;font-weight:600}
p{margin:0 0 12px;color:#c5c9d4;overflow-wrap:anywhere;white-space:pre-wrap}
#status{color:#ffcca4;margin-top:8px}
label{display:block;margin-top:12px}
input{font:inherit;color:white;border:1px solid #ffffff29;background:#0003;display:block;width:100%;padding:8px 10px;border-radius:8px;margin-top:5px}
#filters{margin-top:4px}#filters input{margin:0}
article{border-bottom:1px solid #ffffff1a;padding:12px 0}article div{flex:1;overflow-wrap:anywhere;white-space:pre-wrap}
article small{display:block;color:#9fcdeb;font-size:12px;margin-bottom:4px}article.muted div{opacity:.62}
article button{padding:4px 10px;font-size:13px}
details{padding:10px;border-radius:8px;background:#0003;white-space:pre-wrap;max-height:210px;overflow:auto}
summary{cursor:pointer;color:#aad8fc}
footer{padding:12px 16px;justify-content:flex-end;background:#0002;border-top:1px solid #ffffff22}
[hidden]{display:none!important}
</style><main><header><i class="dot"></i>DSH Companion　/　分身与记忆<button id="close" aria-label="关闭">×</button></header>
<section><h1></h1><p id="intro"></p><div id="content"></div><p id="status" role="status"></p></section><footer></footer></main></html>`;

type Mode = 'city' | 'create' | 'manage' | 'export' | 'import' | 'preview' | 'done';
type Input = { op: string; password?: string; id?: string; query?: string; offset?: number };
type Screen = {
  mode: Mode;
  title: string;
  intro: string;
  error?: string;
  profile?: any;
  query?: string;
  offset?: number;
  folder?: boolean;
};

// Runs in a separate, network-disabled, sandboxed document. Only trusted button
// actions can finish a step. Secrets stay out of the URL, logs and pet renderer.
function step(ui: Screen) {
  const $ = (selector: string) => document.querySelector(selector) as HTMLElement;
  const content = $('#content'),
    footer = $('footer'),
    section = $('section');
  $('h1').textContent = ui.title;
  $('#intro').textContent = ui.intro;
  $('#status').textContent = ui.error || '';
  content.replaceChildren();
  footer.replaceChildren();
  section.scrollTop = 0;
  return new Promise<Input>((resolve) => {
    const finish = (event: Event, answer: Input) => {
      if (!event.isTrusted) return;
      document.onkeydown = null;
      document.querySelectorAll('input').forEach((input) => (input.value = ''));
      document.querySelectorAll('button').forEach((button) => (button.disabled = true));
      resolve(answer);
    };
    const close = $('#close') as HTMLButtonElement;
    close.disabled = false;
    close.onclick = (e) => finish(e, { op: 'close' });
    document.onkeydown = (e) => {
      if (e.key === 'Escape') finish(e, { op: 'close' });
    };
    function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = '') {
      const el = document.createElement(tag);
      el.textContent = text;
      parent.append(el);
      return el;
    }
    function button(text: string, op: string, primary = false) {
      const b = add(footer, 'button', text);
      if (primary) b.className = 'primary';
      b.onclick = (e) => finish(e, { op });
      return b;
    }
    if (ui.mode === 'city') {
      const input = add(add(content, 'label', '城市名称'), 'input');
      input.maxLength = 40;
      input.placeholder = '例如 杭州 或 London';
      input.value = ui.query || '';
      add(content, 'p', '天气数据由 Open-Meteo 提供。留空或选择关闭后不再查询。');
      button('取消', 'close');
      button('关闭天气', 'clear');
      const save = button('保存', 'city', true);
      save.onclick = (e) => finish(e, { op: 'city', query: input.value });
      input.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) finish(e, { op: 'city', query: input.value });
      };
      input.focus();
      return;
    }
    if (ui.mode === 'create') {
      button('取消', 'close');
      button('创建本地分身', 'create', true);
      return;
    }
    if (ui.mode === 'export' || ui.mode === 'import') {
      const saving = ui.mode === 'export';
      function field(label: string) {
        const i = add(add(content, 'label', label), 'input');
        i.type = 'password';
        i.autocomplete = 'off';
        i.maxLength = 256;
        return i;
      }
      const pass = field(saving ? '设置分身密码（至少 8 个字符）' : '输入导出时设置的密码');
      const again = saving ? field('再次输入密码') : null;
      const submit = (e: Event) => {
        if (pass.value.trim().length < 8) {
          $('#status').textContent = '密码至少需要 8 个字符。';
          return;
        }
        if (again && pass.value !== again.value) {
          $('#status').textContent = '两次密码不一致，请重新输入。';
          return;
        }
        finish(e, { op: ui.mode, password: pass.value });
      };
      button('取消', 'close');
      button(saving ? '选择保存位置…' : '解密并预览', ui.mode, true).onclick = submit;
      (again || pass).onkeydown = (e) => {
        if (e.key === 'Enter') submit(e);
      };
      pass.focus();
      return;
    }
    if (ui.mode === 'preview') {
      const box = add(content, 'details');
      add(box, 'summary', '查看待导入的人格描述');
      box.append(document.createTextNode(ui.profile.persona));
      button('取消', 'close');
      button('确认导入', 'replace', true);
      return;
    }
    if (ui.mode === 'manage' && ui.profile) {
      const p = ui.profile;
      if (p.growth) {
        const details = add(content, 'details');
        add(
          details,
          'summary',
          '成长记录 · 已养成 ' +
            p.growth.active.length +
            ' 项，观察中 ' +
            p.growth.pending.length +
            ' 项',
        );
        for (const [name, items] of [
          ['已养成', p.growth.active],
          ['观察中', p.growth.pending],
          ['常聊话题', p.growth.familiar],
          ['聊过的喜好', p.growth.interests],
          ['当时的心情', p.growth.feelings],
          ['回顾进度', [p.growth.reviewed + ' 条已回顾，' + p.growth.knowledge + ' 条共同学习']],
        ]) {
          add(details, 'p', name + '　' + (items.join('、') || '暂无'));
        }
      }
      const filters = add(content, 'div');
      filters.id = 'filters';
      const search = add(filters, 'input');
      search.type = 'search';
      search.placeholder = '搜索话题、事件或偏好';
      search.value = ui.query || '';
      const list = add(content, 'div');
      const render = () => {
        list.replaceChildren();
        const matches = p.list.filter((item) =>
          (item.type + item.date + item.text)
            .toLowerCase()
            .includes(search.value.trim().toLowerCase()),
        );
        const more = add(content, 'button', '显示更多');
        content.querySelectorAll('button.more').forEach((b) => b.remove());
        more.className = 'more';
        let n = 0;
        const append = () => {
          const end = Math.min(n + 80, matches.length);
          for (; n < end; n++) {
            const item = matches[n],
              row = add(list, 'article'),
              body = add(row, 'div');
            if (item.hidden) row.className = 'muted';
            add(body, 'small', item.date + '　' + item.type + (item.hidden ? ' · 已隐藏' : ''));
            body.append(document.createTextNode(item.text));
            const b = add(row, 'button', item.hidden ? '恢复' : '隐藏');
            b.onclick = (e) =>
              finish(e, {
                op: 'toggle',
                id: item.id,
                query: search.value,
                offset: section.scrollTop,
              });
          }
          more.hidden = n === matches.length;
        };
        more.onclick = append;
        append();
        if (!matches.length) add(list, 'p', '没有匹配的记忆。');
      };
      search.oninput = render;
      render();
      section.scrollTop = ui.offset || 0;
      if (!p.paused) {
        const review = button('立即回顾', 'review');
        review.onclick = (e) => {
          $('#status').textContent = '正在请当前模型回顾筛选后的片段…';
          finish(e, { op: 'review', query: search.value });
        };
        button(p.automatic ? '关闭自动回顾' : '开启自动回顾', 'auto');
      }
      button(p.paused ? '恢复分身' : '暂停分身', 'pause');
      button('关闭', 'close', true);
      return;
    }
    if (ui.folder) button('在访达中查看', 'reveal');
    button('完成', 'close', true);
  });
}

const summary = (p) =>
  [
    p.cards + ' 条导入记忆',
    p.topics + ' 条话题',
    p.events + ' 条事件',
    p.preferences + ' 项生效偏好',
  ].join(' · ');
const filters = [{ name: 'DSH Companion 加密分身', extensions: ['dshsoul'] }];
let panel: BrowserWindow | undefined;
async function idle(root: string) {
  const response = await fetch('http://127.0.0.1:12493/health', {
    headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok || ((await response.json()) as any).busy) throw Error('BUSY');
  const visible = await desktop(join(root, 'run'), { op: 'visible' });
  if (visible?.items?.some((row) => row.running)) throw Error('BUSY');
}
async function openIdentity(mode: Mode) {
  if (panel && !panel.isDestroyed()) {
    panel.show();
    panel.focus();
    return;
  }
  const root = process.env.COMPANION_ROOT!;
  const win = (panel = new BrowserWindow({
    title: 'DSH Companion · 分身与记忆',
    width: 510,
    height: mode === 'manage' ? 570 : 448,
    show: false,
    resizable: false,
    fullscreenable: false,
    transparent: true,
    frame: false,
    skipTaskbar: true,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      devTools: false,
      partition: 'companion-identity',
    },
  }));
  setCompanionLayer(win, 'panel');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  const close = () => {
    if (!win.isDestroyed()) win.destroy();
  };
  app.once('before-quit', close);
  win.on('closed', () => {
    app.off('before-quit', close);
    if (panel === win) panel = undefined;
  });
  const prompt = async (ui: Screen): Promise<Input> => {
    if (win.isDestroyed()) return { op: 'close' };
    win.show();
    win.focus();
    return win.webContents.executeJavaScript(
      '(' + step.toString() + ')(' + JSON.stringify(ui) + ')',
    );
  };
  const done = async (title: string, intro: string, path?: string) => {
    const result = await prompt({ mode: 'done', title, intro, folder: !!path });
    if (result.op === 'reveal' && path) shell.showItemInFolder(path);
  };
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));
    if (mode === 'city') {
      let value = weatherCity(root),
        error = '';
      for (;;) {
        const action = await prompt({
          mode,
          title: '主动问候 · 当地天气',
          intro:
            '启用后，问候前会将城市名和城市中心坐标用于天气查询。只把天气概况和气温提供给所选模型。不会读取设备定位。',
          query: value,
          error,
        });
        if (action.op !== 'city' && action.op !== 'clear') return;
        value = action.query || '';
        try {
          setWeatherCity(root, value);
          return;
        } catch {
          error = '请填写城市名，不要填写街道、门牌或坐标。';
        }
      }
    }
    if (mode === 'import') {
      const picked = await withPrompt(() =>
        dialog.showOpenDialog({
          title: '选择加密分身',
          filters,
          properties: ['openFile'],
        }),
      );
      if (picked.canceled || !picked.filePaths.length) return;
      let error = '';
      for (;;) {
        const a = await prompt({
          mode,
          title: '导入分身',
          intro: '先在本机解密并查看分身内容，确认前不会更改当前分身。',
          error,
        });
        if (a.op !== 'import') return;
        let data;
        try {
          data = await readIdentity(picked.filePaths[0], a.password);
        } catch {
          error = '无法解密。请核对密码、文件来源和格式。';
          continue;
        } finally {
          a.password = '';
        }
        const info = manifest(data);
        const approve = await prompt({
          mode: 'preview',
          title: '确认导入分身',
          profile: info,
          intro:
            summary(info) +
            (info.paused ? '（暂停中）' : '') +
            '\n仅导入自己信任的文件。人格与相关记忆可能发给所选公网模型。导入会备份并替换本机分身，保留原有聊天、模型和权限设置。若当前已开启自动授权，导入后仍然有效。',
        });
        if (approve.op !== 'replace') return;
        await idle(root);
        if (win.isDestroyed()) return;
        const backup = replaceIdentity(root, data);
        await done(
          '分身已导入',
          summary(info) +
            '\n' +
            (info.paused
              ? '已保留暂停状态，请在分身记忆中恢复。'
              : '请新建对话，避免沿用旧会话中的信息。') +
            (backup ? '\n原分身已在本机备份。' : ''),
          backup,
        );
        return;
      }
    }
    let view = describe(root);
    if (!view && mode === 'manage') {
      const result = await prompt({
        mode: 'create',
        title: '创建本地分身',
        intro:
          '从空白记忆开始，在本机记录经过筛选的共同经历、交流偏好和学习内容。也可以从菜单导入已有分身。',
      });
      if (result.op !== 'create') return;
      await idle(root);
      if (describe(root)) return;
      replaceIdentity(root, {
        version: 1,
        paused: false,
        seed: {
          version: 1,
          persona: '你是 DSH Companion，像朋友一样自然交流。',
          asOf: new Date().toISOString().slice(0, 10),
          cards: [],
        },
        updates: [],
      });
      view = describe(root);
    }
    if (!view) {
      await done(
        '尚未导入分身',
        '请在「分身与记忆」中选择「导入分身」，打开从原电脑导出的 .dshsoul 文件。',
      );
      return;
    }
    if (mode === 'export') {
      const answer = await prompt({
        mode,
        title: '导出分身',
        intro:
          summary(view) +
          '\n包含人格、未隐藏的记忆和偏好。可能包含筛选后的发言和学习摘录，不含完整聊天历史、登录凭据或授权。请保管好密码，遗忘后无法恢复。',
      });
      if (answer.op !== 'export') return;
      const result = await dialog.showSaveDialog(win, {
        title: '导出分身',
        filters,
        defaultPath: 'DSH-Companion-' + new Date().toISOString().slice(0, 10) + '.dshsoul',
      });
      if (result.canceled || !result.filePath) return;
      const info = await saveIdentity(root, result.filePath, answer.password);
      answer.password = '';
      await done(
        '分身已加密保存',
        summary(info) + '\n在另一台 Mac 的「分身与记忆」中选择「导入分身」即可。',
        result.filePath,
      );
      return;
    }
    let query = '',
      offset = 0;
    let notice = '';
    while (view && !win.isDestroyed()) {
      const answer = await prompt({
        mode: 'manage',
        title: view.paused ? '分身记忆 · 已暂停' : '分身记忆',
        profile: { ...view, automatic: automatic(root) },
        error: notice,
        query,
        offset,
        intro:
          summary(view) +
          '\n回顾会将筛选后的本人片段交给所选模型，可能产生费用。隐藏后停止引用该条，原对话保留。',
      });
      notice = '';
      if (answer.op === 'review') {
        try {
          const res = await fetch('http://127.0.0.1:12493/reflect', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
            signal: AbortSignal.timeout(61000),
          });
          if (res.status === 409) notice = '请在本人会话空闲时再试。';
          else if (!res.ok) throw Error('FAILED');
          else {
            const { count } = (await res.json()) as { count: number };
            notice = count ? '本次已回顾 ' + count + ' 条。' : '暂无需要回顾的新记录。';
          }
        } catch {
          notice = '回顾未完成，请检查当前模型是否可用后重试。';
        }
      } else if (answer.op === 'auto') {
        setAutomatic(root, !automatic(root));
        notice = automatic(root) ? '自动回顾已开启，空闲时每两小时最多一次。' : '自动回顾已关闭。';
      } else if (answer.op === 'pause' || answer.op === 'toggle')
        toggle(root, answer.op === 'pause' ? 'pause' : answer.id);
      else break;
      query = answer.query || '';
      offset = answer.offset || 0;
      view = describe(root);
    }
  } catch (e) {
    if (!win.isDestroyed())
      await done(
        '未完成操作',
        e.message === 'BUSY'
          ? '对话正在进行，请在结束后导入。'
          : e.message === 'EXTENSION'
            ? '文件名请使用 .dshsoul 后缀。'
            : '请确认服务已启动、分身数据完好且目录可读写。',
      ).catch(() => {});
  } finally {
    close();
  }
}
export function editCity() {
  return openIdentity('city');
}

export function identityMenu(): MenuItemConstructorOptions {
  return {
    label: '分身与记忆',
    submenu: [
      { label: '查看与编辑人格…', click: () => void openPersona() },
      { label: '查看和管理记忆…', click: () => void openIdentity('manage') },
      { type: 'separator' },
      { label: '导出分身…', click: () => void openIdentity('export') },
      { label: '导入分身…', click: () => void openIdentity('import') },
    ],
  };
}
