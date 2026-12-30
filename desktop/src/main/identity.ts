import { allowMemoryWindow, canManageMemory, watchMemoryOwner } from './management';
import { GroupMemory } from '../../../plugin/group-memory.mjs';
import { validEvent } from '../../../plugin/soul.mjs';
import { weatherCity, setWeatherCity } from '../../../plugin/weather.mjs';
import { automatic, setAutomatic } from '../../../plugin/reflection.mjs';
import { openPersona } from './persona-editor';
import { setCompanionLayer } from './window-layer';
import { withPrompt } from './prompt';
import { app, BrowserWindow, dialog, shell, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import {
  changeMemory,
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
#filters{margin-top:4px}#filters input{margin:0;min-width:0}
select{font:inherit;color:inherit;color-scheme:dark;background:#30333f;border:1px solid #ffffff29;border-radius:8px;padding:7px}
#notice{color:#99dfc6;margin:6px 0}article{gap:6px}article button{white-space:nowrap}
button.danger{background:#712f43;color:#ffe7e7}button.danger:hover{background:#97405a}
article{border-bottom:1px solid #ffffff1a;padding:12px 0}article div{flex:1;overflow-wrap:anywhere;white-space:pre-wrap}
article small{display:block;color:#9fcdeb;font-size:12px;margin-bottom:4px}article.muted div{opacity:.62}
article button{padding:4px 10px;font-size:13px}
details{padding:10px;border-radius:8px;background:#0003;white-space:pre-wrap;max-height:210px;overflow:auto}
summary{cursor:pointer;color:#aad8fc}
footer{padding:12px 16px;justify-content:flex-end;background:#0002;border-top:1px solid #ffffff22}
[hidden]{display:none!important}
</style><main><header><i class="dot"></i>DSH Companion　/　分身与记忆<button id="close" aria-label="关闭">×</button></header>
<section><h1></h1><p id="intro"></p><div id="content"></div><p id="status" role="status"></p></section><footer></footer></main></html>`;

type Mode =
  'group' | 'confirm' | 'city' | 'create' | 'manage' | 'export' | 'import' | 'preview' | 'done';
type Filter = {
  query?: string;
  offset?: number;
  category?: string;
  state?: string;
  limit?: number;
};
type Input = Filter & { op: string; password?: string; id?: string; draft?: string };
type Screen = Filter & {
  mode: Mode;
  title: string;
  intro: string;
  error?: string;
  profile?: any;
  action?: string;
  draft?: string;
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
    if (ui.mode === 'group') {
      button('取消', 'close');
      button('确认清理全部共享记录', 'clear').className = 'danger';
      return;
    }
    if (ui.mode === 'confirm') {
      button('返回列表', 'back');
      if (ui.action === '纠正') {
        const input = add(add(content, 'label', '纠正后的事件（最多 150 字）'), 'input');
        input.value = ui.draft || '';
        input.maxLength = 150;
        const submit = button('保存纠正', 'apply', true);
        submit.onclick = (e) => finish(e, { op: 'apply', draft: input.value });
        input.focus();
      } else {
        const submit = button('确认' + ui.action, 'apply', true);
        if (ui.action === '删除') submit.className = 'danger';
      }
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
      search.placeholder = '搜索内容或日期';
      search.value = ui.query || '';
      function select(all: string, options: string[], value?: string) {
        const field = add(filters, 'select');
        field.setAttribute('aria-label', all);
        add(field, 'option', all).value = '';
        for (const label of options) add(field, 'option', label).value = label;
        field.value = value || '';
        return field;
      }
      const category = select(
        '全部类型',
        Array.from(new Set<string>(p.list.map((item) => item.type))),
        ui.category,
      );
      const state = select('全部状态', ['重要', '可见', '已隐藏', '仅限本机'], ui.state);
      const count = add(content, 'small');
      const list = add(content, 'div');
      const more = add(content, 'button', '显示更多');
      let limit = ui.limit || 80;
      const filter = () => ({
        query: search.value,
        category: category.value,
        state: state.value,
        offset: section.scrollTop,
        limit,
      });
      const render = () => {
        list.replaceChildren();
        const query = search.value.trim().toLowerCase();
        const matches = p.list.filter(
          (item) =>
            (!category.value || category.value === item.type) &&
            (!state.value ||
              (state.value === '重要'
                ? item.important
                : state.value === '仅限本机'
                  ? item.localOnly
                  : item.hidden === (state.value === '已隐藏'))) &&
            (item.type + item.date + item.text).toLowerCase().includes(query),
        );
        count.textContent = '匹配 ' + matches.length + ' 条 · 重要标记仅用于筛选';
        for (const item of matches.slice(0, limit)) {
          const row = add(list, 'article'),
            body = add(row, 'div');
          if (item.hidden) row.className = 'muted';
          add(
            body,
            'small',
            [
              item.date,
              item.type,
              item.localOnly ? '仅限本机' : item.source,
              '仅本人',
              item.hidden ? '已隐藏' : p.paused ? '已暂停' : '可见',
            ].join(' · '),
          );
          body.append(document.createTextNode(item.text));
          const action = (op: string, label: string) => {
            const button = add(row, 'button', label);
            button.onclick = (e) => finish(e, { op, id: item.id, ...filter() });
          };
          if (item.important) action('unstar', '★ 重要');
          else action('star', '☆ 标记');
          if (item.editable) action('correct', '纠正');
          if (item.hidden) action('restore', '恢复');
          else action('hide', '隐藏');
          action('delete', '删除');
        }
        more.hidden = limit >= matches.length;
        if (!matches.length) add(list, 'p', '没有匹配的记忆。');
      };
      more.onclick = () => {
        limit += 80;
        render();
      };
      search.oninput =
        category.onchange =
        state.onchange =
          () => {
            limit = 80;
            render();
          };
      render();
      section.scrollTop = ui.offset || 0;
      if (ui.error) {
        $('#status').textContent = '';
        add(footer, 'small', ui.error).id = 'notice';
      }
      if (!p.paused) {
        const review = button('立即回顾', 'review');
        review.onclick = (e) => {
          $('#status').textContent = '正在请当前模型回顾筛选后的片段…';
          finish(e, { op: 'review', ...filter() });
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
  if (!(await canManageMemory())) throw Error('NOT_OWNER');
  if (visible?.items?.some((row) => row.running)) throw Error('BUSY');
}
async function openIdentity(mode: Mode, initialQuery = '') {
  if (mode !== 'city' && !(await allowMemoryWindow())) return;
  if (panel && !panel.isDestroyed()) {
    panel.show();
    panel.focus();
    if (initialQuery) {
      await panel.webContents
        .executeJavaScript(
          `{
        const input = document.querySelector('#filters input');
        if (input) {
          document.querySelectorAll('#filters select').forEach(field => field.value = '');
          input.value = ${JSON.stringify(initialQuery)};
          input.dispatchEvent(new Event('input'));
          input.closest('section').scrollTop = 0;
        }
      }`,
        )
        .catch(() => {});
    }
    return;
  }
  const root = process.env.COMPANION_ROOT!;
  const win = (panel = new BrowserWindow({
    title: 'DSH Companion · 分身与记忆',
    width: mode === 'manage' ? 710 : 510,
    height: mode === 'manage' ? 630 : 448,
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
  if (mode !== 'city') watchMemoryOwner(win);
  app.once('before-quit', close);
  win.on('closed', () => {
    app.off('before-quit', close);
    if (panel === win) panel = undefined;
  });
  const prompt = async (ui: Screen): Promise<Input> => {
    if ((mode !== 'city' && !(await canManageMemory())) || win.isDestroyed())
      return { op: 'close' };
    win.show();
    win.focus();
    const result = await win.webContents.executeJavaScript(
      '(' + step.toString() + ')(' + JSON.stringify(ui) + ')',
    );
    if ((mode !== 'city' && !(await canManageMemory())) || win.isDestroyed())
      return { op: 'close' };
    return result;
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
    if (mode === 'group') {
      const group = new GroupMemory(root, validEvent);
      const target = group.previewClear();
      const { files, shared } = target;
      const date = (file: string) => new Date(Number(file.slice(0, 13))).toLocaleDateString();
      const range = files.length
        ? '（' + date(files[0]) + ' 至 ' + date(files[files.length - 1]) + '）'
        : '';
      const answer = await prompt({
        mode,
        title: '清理群聊记忆',
        intro:
          '本机全部共享摘录共 ' +
          files.length +
          ' 条' +
          range +
          '，包括本人、成员和访客。\n\n共享当前已' +
          (shared ? '开启' : '关闭') +
          '。关闭共享仅停止记录和引用，保留已有摘录。\n\n清理将永久删除这些摘录并停止从旧会话回填，不影响私人记忆和原会话。共享开关不变，开启时仍会记录新的合适内容。',
      });
      if (answer.op === 'clear') {
        const count = group.clear(target);
        await done('已清理群聊记忆', '已核对移除 ' + count + ' 条共享摘录。旧会话不再回填。');
      }
      return;
    }
    let view = describe(root);
    if (!view && initialQuery) {
      await done('没有可管理的分身记忆', '尚未创建或导入分身。原会话保留。');
      return;
    }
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
      const localCount = view.list.filter((item) => item.localOnly && !item.hidden).length;
      if (localCount) {
        await done(
          '有 ' + localCount + ' 条话题仅限本机',
          '这些话题与当前导出格式不兼容。请在「查看和管理记忆」中筛选「仅限本机」，隐藏这些话题后再导出。隐藏不会删除原记录，导出后可恢复。',
        );
        return;
      }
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
      const info = await saveIdentity(root, result.filePath, answer.password, canManageMemory);
      answer.password = '';
      await done(
        '分身已加密保存',
        summary(info) + '\n在另一台 Mac 的「分身与记忆」中选择「导入分身」即可。',
        result.filePath,
      );
      return;
    }
    let filter: Filter = { query: initialQuery };
    const labels = { hide: '隐藏', restore: '恢复', correct: '纠正', delete: '删除' };
    let notice = '';
    while (view && !win.isDestroyed()) {
      const answer = await prompt({
        mode: 'manage',
        title: view.paused ? '分身记忆 · 已暂停' : '分身记忆',
        profile: { ...view, automatic: automatic(root) },
        error: notice,
        ...filter,
        intro:
          summary(view) +
          '\n回顾会将筛选后的本人片段交给所选模型，可能产生费用。仅普通事件支持纠正。',
      });
      notice = '';
      const { query, offset, category, state, limit } = answer;
      if (answer.query !== undefined) filter = { query, offset, category, state, limit };
      if (answer.id) {
        const item = view.list.find((r) => r.id === answer.id);
        if (!item) throw Error('STALE_MEMORY');
        const action = labels[answer.op];
        let draft = item.editable;
        if (action) {
          const effect = {
            hide: '停止引用和导出此条，关联群聊摘录也会隐藏。可随时恢复。',
            restore: '重新允许引用和导出此条，关联群聊摘录也会恢复可见。',
            correct: '只修改本人的事件文本，清除旧回顾。已有群聊摘录不会同步更改。',
            delete: '永久删除本机分身中的此条，仅保留防回填编号。关联群聊摘录会隐藏。无法撤销。',
          }[answer.op];
          const approval = await prompt({
            mode: 'confirm',
            title: action + '私人记忆',
            action,
            draft,
            intro:
              item.date +
              ' · ' +
              item.type +
              ' · ' +
              item.source +
              '\n' +
              item.text +
              '\n\n' +
              effect +
              ' 原对话保留。',
          });
          if (approval.op === 'close') break;
          if (approval.op !== 'apply') continue;
          draft = approval.draft;
        }
        try {
          view = changeMemory(root, item, answer.op, draft);
          notice = action
            ? '已' + action + '并核对'
            : answer.op === 'star'
              ? '已标为重要'
              : '已取消重要';
        } catch (e) {
          if (e.message === 'INVALID_MEMORY') notice = '未保存，请填写安全的事件描述。';
          else if (e.message === 'STALE_MEMORY') {
            notice = '记录已变化，请重新选择。';
            view = describe(root);
          } else throw e;
        }
        continue;
      }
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
      } else if (answer.op === 'pause') toggle(root, 'pause');
      else break;
      view = describe(root);
    }
  } catch (e) {
    if (!win.isDestroyed())
      await done(
        '未完成操作',
        e.message === 'STALE_MEMORY'
          ? '记录已变化，请重新打开并核对清理范围。'
          : e.message === 'BUSY'
            ? '对话正在进行，请在结束后导入。'
            : e.message === 'EXTENSION'
              ? '文件名请使用 .dshsoul 后缀。'
              : '请确认服务已启动、分身数据完好且目录可读写。',
      ).catch(() => {});
  } finally {
    close();
  }
}
export function openMemorySearch(query: string) {
  return openIdentity('manage', query);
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
      { label: '清理群聊记忆…', click: () => void openIdentity('group') },
      { type: 'separator' },
      { label: '导出分身…', click: () => void openIdentity('export') },
      { label: '导入分身…', click: () => void openIdentity('import') },
    ],
  };
}
