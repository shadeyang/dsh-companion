import type { Input, GlobalShortcut } from 'electron';

const bindings = {
  chat: ['快速聊天', 'I'],
  toggle: ['显示或隐藏桌宠', 'P'],
  stop: ['停止本轮朗读', 'S'],
} as const;

export type Action = keyof typeof bindings;
const actions = Object.keys(bindings) as Action[];

const mac = process.platform === 'darwin';
const defaultKey = (action: Action) => 'CommandOrControl+Alt+' + bindings[action][1];
const symbols: Record<string, string> = { Control: '⌃', CommandOrControl: '⌘', Alt: '⌥', Shift: '⇧' };

export function keyLabel(keys: string) {
  if (!mac) return keys.replace('CommandOrControl', 'Ctrl');
  const parts = keys.split('+');
  const key = parts.pop();
  return ['Control', 'Alt', 'Shift', 'CommandOrControl']
    .filter(part => parts.includes(part)).map(part => symbols[part]).join('') + key;
}

export function shortcutKey(input: Input) {
  const key = /^(?:Key([A-Z])|Digit([0-9])|(F(?:[1-9]|1[0-9]|2[0-4])|Space))$/.exec(input.code);
  if (!key || (!input.control && !input.alt && !(mac && input.meta))) return;
  return [
    mac && input.control && 'Control',
    (mac ? input.meta : input.control) && 'CommandOrControl',
    input.alt && 'Alt',
    input.shift && 'Shift',
    key[1] || key[2] || key[3],
  ].filter(Boolean).join('+');
}

function validKey(value: unknown): value is string {
  return typeof value === 'string' && (mac || !value.startsWith('Control+')) &&
    /^(?=Control\+|CommandOrControl\+|Alt\+)(Control\+)?(CommandOrControl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space)$/.test(value);
}

export class DesktopShortcuts {
  private keys = { chat: defaultKey('chat'), toggle: defaultKey('toggle'), stop: defaultKey('stop') };
  private enabled = new Set<Action>();
  private registered = new Set<Action>();

  constructor(
    private shortcuts: Pick<GlobalShortcut, 'register' | 'unregister'>,
    private run: (action: Action) => void,
    private changed: () => void,
  ) {}

  restore(saved: unknown, keys?: unknown) {
    if (keys && typeof keys === 'object') {
      const restored = { ...this.keys };
      for (const action of actions) {
        const value = keys[action];
        if (validKey(value)) restored[action] = value;
      }
      if (new Set(Object.values(restored)).size === actions.length) this.keys = restored;
    }
    if (!Array.isArray(saved)) return;
    for (const action of actions) {
      if (saved.includes(action)) this.enabled.add(action);
    }
    this.register();
  }

  settings() {
    return [...this.enabled];
  }

  keySettings() {
    return { ...this.keys };
  }

  private bind(action: Action, key: string) {
    try {
      return this.shortcuts.register(key, () => this.run(action));
    } catch {
      return false;
    }
  }

  private register() {
    for (const action of this.enabled) {
      if (!this.registered.has(action) && this.bind(action, this.keys[action]))
        this.registered.add(action);
    }
  }

  replace(action: Action, key: string) {
    if (!validKey(key)) return '请使用有效的组合键';
    const duplicate = actions.find(other => other !== action && this.keys[other] === key);
    if (duplicate) return '已分配给「' + bindings[duplicate][0] + '」，请换一组';
    const previous = this.keys[action];
    if (this.enabled.has(action) && (previous !== key || !this.registered.has(action))) {
      // Claim the new key first so an OS conflict cannot break a working shortcut.
      if (!this.bind(action, key)) return '快捷键被占用或不可用，原设置已保留';
      if (this.registered.has(action)) this.shortcuts.unregister(previous);
      this.registered.add(action);
    }
    this.keys[action] = key;
    this.changed();
    return '';
  }

  rows() {
    return actions.map(action => ({
      action, label: bindings[action][0], key: keyLabel(this.keys[action]),
      enabled: this.enabled.has(action),
      failed: this.enabled.has(action) && !this.registered.has(action),
    }));
  }

  reset(action: Action) {
    return this.replace(action, defaultKey(action));
  }

  toggle(action: Action) {
    if (this.enabled.delete(action)) {
      if (this.registered.delete(action)) this.shortcuts.unregister(this.keys[action]);
    } else {
      this.enabled.add(action);
      this.register();
    }
    this.changed();
  }

  retry() {
    // Some system shortcuts can intercept a key even after registration succeeds.
    if (this.enabled.size === this.registered.size) {
      for (const action of this.registered) this.shortcuts.unregister(this.keys[action]);
      this.registered.clear();
    }
    this.register();
    this.changed();
  }

}

export function fitWindow(bounds: Electron.Rectangle, work: Electron.Rectangle) {
  const width = Math.min(bounds.width, work.width);
  const height = Math.min(bounds.height, work.height);
  return {
    x: Math.max(work.x, Math.min(bounds.x, work.x + work.width - width)),
    y: Math.max(work.y, Math.min(bounds.y, work.y + work.height - height)),
    width, height,
  };
}
