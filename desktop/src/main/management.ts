import { writeFile } from 'node:fs/promises';
import { Diagnostics } from '../../../portable/diagnostics.mjs';
import { app, BrowserWindow, dialog, shell, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';

import { readToolMode, saveToolMode } from '../../../plugin/approval-mode.mjs';
import { choose, preferences } from '../../../plugin/access.mjs';
import { desktop } from '../../../plugin/desktop-client.mjs';
import { revokeSessionGrants, sessionGrantCount } from './tool-approval';
import { showPrompt } from './prompt';
import { micStatus, requestMic } from './permissions';

export async function canManageMemory(): Promise<boolean> {
  try {
    const response = await fetch('http://127.0.0.1:12493/memory-owner', {
      headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
      signal: AbortSignal.timeout(2000),
    });
    return response.ok && ((await response.json()) as { owner?: boolean }).owner === true;
  } catch {
    return false;
  }
}

export async function allowMemoryWindow() {
  if (await canManageMemory()) return true;
  await showPrompt({
    message: '仅本人会话可以管理分身与记忆',
    detail: '请确认服务已连接，并切换到本人会话。',
    buttons: ['好'],
  });
  return false;
}

export function watchMemoryOwner(win: BrowserWindow) {
  const timer = setInterval(async () => {
    if (!(await canManageMemory()) && !win.isDestroyed()) win.destroy();
  }, 1000);
  win.once('closed', () => clearInterval(timer));
}

const modes: Record<string, string> = {
  'read-only': 'Read Only',
  'workspace-write': 'Workspace Write',
  'danger-full-access': 'Full Access',
};
const roles: Record<string, string> = { owner: '本人', member: '已登记成员', visitor: '访客' };
type Greetings = {
  status: string;
  count: number;
  limit: number;
  calls?: number;
  budget?: number;
  pause?: string;
  retry?: string;
  focus?: boolean;
  brief?: boolean;
  log: string[];
};
type Access = {
  id?: string;
  role: string;
  current?: string;
  last?: string;
  available: string[];
  busy?: boolean;
};

let alive = () => false;
let manage: (op: string) => Promise<unknown>;
let resources: () => void;
let extras: () => MenuItemConstructorOptions[] = () => [];
export function resourceMenu() {
  return extras();
}
let harness = '/Applications/DeepSeek Harness.app';
export function setManager(
  perform: typeof manage,
  check: typeof resources,
  path: string,
  items: typeof extras,
  isAlive: () => boolean,
) {
  alive = isAlive;
  manage = perform;
  resources = check;
  harness = path;
  extras = items;
}

async function command(root: string, operation: string) {
  if (manage) return manage(operation);
  throw Error('请启动已打包的 DSH Companion');
}

export class Management {
  private root = process.env.COMPANION_ROOT!;
  private status = '正在连接服务…';
  private running = false;
  private access?: Access;
  private greetings?: Greetings;
  private grants = 0;
  private connected = false;
  private revision = 0;
  private busy = false;
  private timer?: NodeJS.Timeout;
  private monitoring = false;
  private stableChecks = 0;

  constructor(private changed: () => void) {}
  start() {
    this.monitoring = true;
    void this.refresh();
  }
  dispose() {
    this.monitoring = false;
    clearTimeout(this.timer);
  }
  private diagnostics = new Diagnostics();

  private recover() {
    BrowserWindow.getAllWindows()
      .filter((win) => win.webContents.getURL().split(/[?#]/)[0].endsWith('/renderer/index.html'))
      .forEach((win) => win.webContents.send('companion-recover'));
  }

  async check() {
    this.recover();
    await this.refresh();
  }

  private async refresh() {
    clearTimeout(this.timer);
    const revision = ++this.revision;
    let access: Access | undefined;
    let greetings: Greetings | undefined;
    let connected = false;
    let label = alive() ? '服务未响应' : '服务已停止';
    let health;
    let up = false;
    try {
      const response = await fetch('http://127.0.0.1:12493/health', {
        signal: AbortSignal.timeout(2200),
        redirect: 'error',
        headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
      });
      if (response.ok) {
        const data = (await response.json()) as {
          name: string;
          desktop: string;
          clients: number;
          busy?: boolean;
          access?: Access;
          greetings?: Greetings;
        };
        if (data.name !== 'dsh-companion') throw Error('Unexpected service');
        health = data;
        access = data.access;
        greetings = data.greetings;
        connected = data.desktop === 'connected';
        up = true;
        label = !data.clients
          ? '桌宠正在连接'
          : data.desktop === 'connected'
            ? '已连接 DSH 桌面端'
            : data.desktop === 'offline'
              ? '桌面端未运行 · 独立服务'
              : '请检查 DSH 桌面插件';
      }
    } catch {}
    if (this.revision !== revision) return;
    this.connected = connected;
    if (up && !this.running && !health?.clients) this.recover();
    const changed =
      this.diagnostics.record(health, alive()) ||
      this.grants !== sessionGrantCount() ||
      this.status !== label ||
      JSON.stringify(greetings) !== JSON.stringify(this.greetings) ||
      this.running !== up ||
      JSON.stringify(access) !== JSON.stringify(this.access);
    if (changed) {
      this.grants = sessionGrantCount();
      this.access = access;
      this.greetings = greetings;
      this.status = label;
      this.running = up;
      this.changed();
    }
    // While managing the service, perform() and restartWorker() refresh on completion.
    this.stableChecks = !changed && connected && health?.clients && !health.busy
      ? Math.min(3, this.stableChecks + 1) : 0;
    if (this.monitoring && !this.busy) {
      this.timer = setTimeout(() => {
        if (!this.busy) void this.refresh();
      }, this.stableChecks === 3 ? 12000 : 3000);
    }
  }

  private async perform(operation: 'server' | 'stop-server' | 'restart-server', quit = false) {
    if (this.busy) return;
    this.busy = true;
    this.changed();
    try {
      revokeSessionGrants();
      await command(this.root, operation);
      if (quit) {
        app.quit();
        return;
      }
      if (operation !== 'stop-server') {
        this.recover();
      }
    } catch {
      await showPrompt({
        type: 'warning',
        message: '服务操作失败',
        detail: '请从状态栏的「管理对话服务」中查看服务日志。',
        buttons: ['好'],
      });
    } finally {
      this.busy = false;
      await this.refresh();
      this.changed();
    }
  }

  private changingAccess = false;

  private async changeAccess(role: string, preset: string) {
    const active = this.access;
    if (this.changingAccess || !active?.available?.includes(preset)) return;
    this.changingAccess = true;
    try {
      if (
        role !== 'owner' &&
        preset === 'danger-full-access' &&
        preferences(this.root)[role] !== preset
      ) {
        const { response } = await showPrompt({
          message: '为' + roles[role] + '开启 Full Access？',
          detail:
            '此身份发起的命令、文件修改和电脑操作将自动批准。声纹可能误认，结果可能发给当前模型。',
          buttons: ['取消', '切换权限'],
          cancelId: 0,
        });
        if (response !== 1) return;
      }
      choose(this.root, role, preset);
      revokeSessionGrants();
      // Change an idle live session immediately. Never mutate an in-flight turn.
      if (active.id && active.role === role && active.current && !active.busy && this.connected) {
        const result = await desktop(join(this.root, 'run'), { op: 'apply-access', id: active.id });
        if (result?.current !== preset || result.role !== role) throw Error('ACCESS_UNAVAILABLE');
      }
    } catch {
      await showPrompt({
        message: '未能确认本轮 DSH 权限',
        detail: '请刷新权限并核对默认项。进行中的任务保留原权限，下次发送时会重新核验。',
        buttons: ['好'],
      });
    } finally {
      this.changingAccess = false;
      await this.refresh();
      this.changed();
    }
  }

  private accessItem(): MenuItemConstructorOptions {
    const state = this.access;
    const settings = preferences(this.root);
    const role = state?.role ?? 'owner';
    const options = state?.available ?? [];
    const label = state?.current
      ? '当前 · ' + (modes[state.current] ?? state.current)
      : state?.last
        ? '上次 · ' + (modes[state.last] ?? state.last)
        : options.length
          ? '下轮 · ' + modes[settings[role]]
          : '等待 DSH';
    return {
      id: 'companion-dsh-access',
      label: 'DSH 权限 · ' + roles[role] + ' · ' + label,
      submenu: [
        {
          label: state?.busy ? '当前任务执行中，更改从下一轮生效' : '每轮按说话人应用默认权限',
          enabled: false,
        },
        ...Object.entries(roles).map(([key, title]) => ({
          label: title + ' · ' + modes[settings[key]],
          enabled: !!options.length && !this.changingAccess,
          submenu: options.map((value) => ({
            type: 'radio' as const,
            label: modes[value] + (state?.role === key && state.current === value ? ' · 当前' : ''),
            checked: settings[key] === value,
            click: () => void this.changeAccess(key, value),
          })),
        })),
        { type: 'separator' },
        { label: '刷新 DSH 权限', click: () => void this.refresh() },
        { label: 'Full Access · 所有身份自动批准', enabled: false },
      ],
    };
  }

  private groupItem(): MenuItemConstructorOptions {
    return {
      id: 'companion-group-memory',
      label: '群聊记忆 · 包括访客',
      type: 'checkbox',
      checked: preferences(this.root).shared,
      enabled: this.access?.role === 'owner',
      click: async (item) => {
        try {
          if (!(await allowMemoryWindow())) {
            this.changed();
            return;
          }
          choose(this.root, 'shared', item.checked);
        } catch {
          void showPrompt({ message: '无法保存群聊设置', buttons: ['好'] });
        }
        this.changed();
      },
    };
  }

  private switchingApproval = false;

  private async setApproval(mode: 'ask' | 'auto', group: 'tool' | 'computer' = 'tool') {
    if (this.switchingApproval || readToolMode(this.root, group) === mode) return;
    this.switchingApproval = true;
    this.changed();
    try {
      saveToolMode(this.root, mode, group);
      revokeSessionGrants();
    } catch {
      await showPrompt({
        message: '工具授权设置未能保存',
        detail: '请检查桌宠数据目录是否可写。',
        buttons: ['好'],
      });
    } finally {
      this.switchingApproval = false;
      this.changed();
    }
  }

  approvalItem(): MenuItemConstructorOptions {
    const current = this.access?.current;
    const role = this.access?.role || 'owner';
    const selected = preferences(this.root)[role];
    const full = selected === 'danger-full-access' && (!current || current === selected);
    const grants = sessionGrantCount();
    const auto = readToolMode(this.root) === 'auto';
    const silent = readToolMode(this.root, 'computer') === 'auto';
    return {
      id: 'companion-tool-approval',
      label:
        '工具授权 · ' +
        (full
          ? 'Full Access 自动批准'
          : grants
            ? '本会话已允许 ' + grants + ' 项'
            : role !== 'owner'
              ? '逐次确认'
              : auto && silent
                ? '自动批准'
                : !auto && !silent
                  ? '按需确认'
                  : '自定义'),
      enabled: !this.switchingApproval,
      submenu: [
        {
          label: '命令与文件自动批准',
          type: 'radio',
          checked: auto,
          click: () => {
            void this.setApproval('auto');
          },
        },
        {
          label: '命令与文件逐次确认',
          type: 'radio',
          checked: !auto,
          click: () => {
            void this.setApproval('ask');
          },
        },
        { type: 'separator' },
        {
          label: '电脑操作静默授权',
          type: 'checkbox',
          checked: silent,
          click: () => {
            void this.setApproval(silent ? 'ask' : 'auto', 'computer');
          },
        },
        { label: '以上开关仅适用于本人非 Full Access 时', enabled: false },
        { type: 'separator' },
        {
          label: '撤销当前会话授权',
          enabled: grants > 0,
          click: () => {
            revokeSessionGrants();
            this.grants = 0;
            this.changed();
          },
        },
        { label: '会话授权仅本次有效，其他设置重启后保留', enabled: false },
      ],
    };
  }

  items(): MenuItemConstructorOptions[] {
    return [this.accessItem(), this.approvalItem(), this.groupItem()];
  }

  greetingItem(): MenuItemConstructorOptions {
    const state = this.greetings;
    if (!state) return { label: '问候记录 · 等待服务', enabled: false };
    return {
      label: `问候记录 · 今日 ${state.count}/${state.limit}`,
      submenu: [
        { label: state.status, enabled: false },
        ...[
          state.budget &&
            `今日模型调用 ${state.calls}/${state.budget} · 已送达 ${state.count}/${state.limit}`,
          state.pause && `暂停至 ${state.pause} · 可说“恢复问候”`,
          state.retry && `最早于 ${state.retry} 再判断`,
          state.focus && '工作时少打扰已开启',
          state.brief && '暂时缩短问候',
        ].flatMap((label) => (label ? [{ label, enabled: false }] : [])),
        { type: 'separator' },
        ...(state.log.length ? state.log : ['暂无记录']).map((label) => ({
          label,
          enabled: false,
        })),
      ],
    };
  }

  statusItem(): MenuItemConstructorOptions {
    return { label: this.busy ? '正在管理服务…' : this.status, enabled: false };
  }

  microphoneItem(): MenuItemConstructorOptions {
    return {
      label: '系统设置 · 麦克风…',
      click: () => {
        if (micStatus() === 'not-determined') void requestMic();
        else
          void shell
            .openExternal(
              'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
            )
            .catch(() => shell.openPath('/System/Applications/System Settings.app'));
      },
    };
  }

  resourceItem(items: MenuItemConstructorOptions[]): MenuItemConstructorOptions {
    return {
      label: '资源与更新',
      submenu: [
        ...items,
        { label: '检查语音资源更新', enabled: !!resources, click: () => resources?.() },
        { type: 'separator' },
        { label: '打开桌宠数据目录', click: () => void shell.openPath(this.root) },
      ],
    };
  }

  private async restartWorker(kind: 'tts' | 'asr') {
    if (this.busy) return;
    this.busy = true;
    this.changed();
    try {
      const response = await fetch('http://127.0.0.1:12493/restart-' + kind, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
        headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
      });
      if (!response.ok) throw Error(String(response.status));
    } catch (error) {
      await showPrompt({
        type: 'warning',
        message: error instanceof Error && error.message === '409'
          ? '语音正在使用，请稍后重试' : '服务未响应，请先运行自检',
        buttons: ['好'],
      });
    } finally {
      this.busy = false;
      await this.refresh();
      this.changed();
    }
  }

  private async exportDiagnostics() {
    try {
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: '导出脱敏诊断日志',
        defaultPath: 'DSH-Companion-diagnostics.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (canceled || !filePath) return;
      await this.refresh();
      await writeFile(filePath, this.diagnostics.export(app.getVersion()), { mode: 0o600 });
    } catch {
      await showPrompt({ type: 'warning', message: '诊断日志保存失败', buttons: ['好'] });
    }
  }

  serviceItem(): MenuItemConstructorOptions {
    const state = this.diagnostics.current;
    const speech = state?.lastSpeech;
    const ms = (value?: number | null) => value == null ? '暂无' : value + ' ms';
    const labels: Record<string, string> = {
      busy: '使用中', ready: '已就绪', idle: '闲置已释放', standby: '按需加载',
      failed: '异常', serena: '自然语音已就绪', loading: '正在加载',
      preparing: '准备中', fallback: '已回退至轻量语音',
    };
    const tts = state?.voiceEngine === 'melo' ? state.tts : state?.voiceEngine;
    const canRestart = this.running && !this.busy && !state?.busy;
    return {
      label: '管理对话服务',
      submenu: [
        { label: '立即自检并恢复连接', enabled: !this.busy, click: () => void this.check() },
        { label: this.status, enabled: false },
        { label: '语音合成 · ' + (labels[tts] ?? '未知'), enabled: false },
        { label: '语音识别 · ' + (labels[state?.asrWorker] ?? '未知'), enabled: false },
        { label: '最近语音生成 · ' + ms(speech?.generationMs), enabled: false },
        { label: '首句起播 · ' + ms(speech?.firstPlayMs), enabled: false },
        { label: '导出脱敏诊断日志…', click: () => void this.exportDiagnostics() },
        { type: 'separator' },
        { label: '工作区 · DSH Companion', enabled: false },
        { label: '打开 DeepSeek Harness', click: () => void shell.openPath(harness) },
        { type: 'separator' },
        {
          label: '启动服务',
          enabled: !this.running && !alive() && !this.busy,
          click: () => void this.perform('server'),
        },
        {
          label: '重启服务',
          enabled: (this.running || alive()) && !this.busy,
          click: () => void this.perform('restart-server'),
        },
        {
          label: '停止服务',
          enabled: (this.running || alive()) && !this.busy,
          click: () => void this.perform('stop-server'),
        },
        { type: 'separator' },
        {
          label: '重启语音合成',
          enabled: canRestart && state?.tts !== 'busy',
          click: () => void this.restartWorker('tts'),
        },
        {
          label: '重启语音识别',
          enabled: canRestart && state?.asrWorker !== 'busy',
          click: () => void this.restartWorker('asr'),
        },
        {
          label: '查看服务日志',
          click: () => shell.showItemInFolder(join(this.root, 'run', 'server.log')),
        },
      ],
    };
  }
  exitItem(): MenuItemConstructorOptions {
    return {
      label: '退出桌宠并停止服务',
      enabled: !this.busy,
      click: () => {
        void this.perform('stop-server', true);
      },
    };
  }
}
