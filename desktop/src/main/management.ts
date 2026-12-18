import { app, BrowserWindow, shell, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';

import { readToolMode, saveToolMode } from '../../../plugin/approval-mode.mjs';
import { showPrompt } from './prompt';
import { micStatus, requestMic } from './permissions';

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
) {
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
  private busy = false;
  private timer?: NodeJS.Timeout;

  constructor(private changed: () => void) {}
  start() {
    void this.refresh();
    this.timer = setInterval(() => {
      if (!this.busy) void this.refresh();
    }, 6000);
  }
  dispose() {
    clearInterval(this.timer);
  }
  private async refresh() {
    let label = '服务已停止';
    let up = false;
    try {
      const response = await fetch('http://127.0.0.1:12493/health', {
        signal: AbortSignal.timeout(2200),
        headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
      });
      if (response.ok) {
        const data = (await response.json()) as { desktop: string; clients: number };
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
    if (this.status !== label || this.running !== up) {
      this.status = label;
      this.running = up;
      this.changed();
    }
  }

  private async perform(operation: 'server' | 'stop-server' | 'restart-server', quit = false) {
    if (this.busy) return;
    this.busy = true;
    this.changed();
    try {
      await command(this.root, operation);
      if (quit) {
        app.quit();
        return;
      }
      if (operation !== 'stop-server') {
        BrowserWindow.getAllWindows()
          .filter((win) =>
            win.webContents.getURL().split(/[?#]/)[0].endsWith('/renderer/index.html'),
          )
          .forEach((win) => win.reload());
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

  private switchingApproval = false;

  private async setApproval(mode: 'ask' | 'auto', group: 'tool' | 'computer' = 'tool') {
    if (this.switchingApproval || readToolMode(this.root, group) === mode) return;
    this.switchingApproval = true;
    this.changed();
    try {
      saveToolMode(this.root, mode, group);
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
    const auto = readToolMode(this.root) === 'auto';
    const silent = readToolMode(this.root, 'computer') === 'auto';
    return {
      id: 'companion-tool-approval',
      label:
        '工具授权 · ' + (auto && silent ? '自动批准' : !auto && !silent ? '按需确认' : '自定义'),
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
        { label: '应用访问与系统键鼠 · 仅桌宠发起', enabled: false },
        { type: 'separator' },
        { label: '仅限 Companion · 重启后保留', enabled: false },
      ],
    };
  }

  items(): MenuItemConstructorOptions[] {
    return [
      { label: this.busy ? '正在管理服务…' : this.status, enabled: false },
      { label: '工作区 · DSH Companion', enabled: false },
      this.approvalItem(),
      ...(resources
        ? [
            ...resourceMenu(),
            { label: '检查语音资源更新', click: () => resources() },
            {
              label: '打开桌宠数据目录',
              click: () => {
                void shell.openPath(this.root);
              },
            },
          ]
        : []),
      {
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
      },
      {
        label: '打开 DeepSeek Harness',
        click: () => {
          void shell.openPath(harness);
        },
      },
      {
        label: '管理对话服务',
        submenu: [
          {
            label: '启动服务',
            enabled: !this.running && !this.busy,
            click: () => {
              void this.perform('server');
            },
          },
          {
            label: '重启服务',
            enabled: this.running && !this.busy,
            click: () => {
              void this.perform('restart-server');
            },
          },
          {
            label: '停止服务',
            enabled: this.running && !this.busy,
            click: () => {
              void this.perform('stop-server');
            },
          },
          { type: 'separator' },
          {
            label: '查看服务日志',
            click: () => shell.showItemInFolder(join(this.root, 'run', 'server.log')),
          },
        ],
      },
      { type: 'separator' },
    ];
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
