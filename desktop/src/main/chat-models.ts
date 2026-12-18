import {
  BrowserWindow,
  ipcMain,
  type MenuItemConstructorOptions,
} from "electron";
import { watchFile, unwatchFile } from "node:fs";
import { join } from "node:path";
import { showPrompt } from "./prompt";
import type { ModelState, ModelRoute, ChatModel } from "../preload/chat-models";

function matches(model: ChatModel, route?: ModelRoute | null) {
  return route?.provider === model.provider && route.model === model.model;
}

// All three entry points use the same confirmed server state. Never change DSH's user default.
export class ChatModels {
  private state: ModelState = { models: [], selected: null };
  private timer?: NodeJS.Timeout;
  private host?: string;
  private refreshPending = false;
  private onHostChanged = () => {
    if (this.loading || this.state.busy) this.refreshPending = true;
    else void this.refresh();
  };
  private revision = 0;
  private loading = false;
  constructor(private changed: () => void) {
    ipcMain.handle(
      "chat-models",
      async (_event, action?: ModelRoute | "refresh") => {
        if (action === "refresh") await this.refresh();
        else if (action) await this.choose(action);
        return this.state;
      },
    );
  }

  start() {
    void this.refresh();
    if (process.env.COMPANION_ROOT) {
      this.host = join(process.env.COMPANION_ROOT, "run", "desktop-host.json");
      watchFile(
        this.host,
        { persistent: false, interval: 1200 },
        this.onHostChanged,
      );
    }
    this.timer = setInterval(() => void this.refresh(), 30000);
  }

  dispose() {
    clearInterval(this.timer);
    this.refreshPending = false;
    if (this.host) unwatchFile(this.host, this.onHostChanged);
    ipcMain.removeHandler("chat-models");
    this.revision++;
  }

  private publish(state: ModelState) {
    if (JSON.stringify(state) === JSON.stringify(this.state)) return;
    this.state = state;
    this.changed();
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed())
        win.webContents.send("chat-models-changed", state);
    }
  }

  private async request(selection?: ModelRoute): Promise<ModelState> {
    const response = await fetch("http://127.0.0.1:12493/models", {
      headers: {
        authorization: "Bearer " + process.env.COMPANION_KEY,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(11500),
      ...(selection && {
        method: "POST",
        body: JSON.stringify({
          provider: selection.provider,
          model: selection.model,
        }),
      }),
    });
    if (!response.ok) throw Error("Model catalog unavailable");
    return (await response.json()) as ModelState;
  }

  async refresh() {
    if (this.state.busy || this.loading) return;
    const revision = ++this.revision;
    this.refreshPending = false;
    this.loading = true;
    try {
      const state = await this.request();
      if (this.revision === revision) this.publish(state);
    } catch {
      if (this.revision === revision)
        this.publish({
          models: [],
          selected: this.state.selected,
          error: true,
        });
    } finally {
      if (this.revision === revision) {
        this.loading = false;
        if (this.refreshPending) void this.refresh();
      }
    }
  }

  private async choose(route: ModelRoute) {
    const model = this.state.models.find((item) => matches(item, route));
    if (!model || this.state.busy || matches(model, this.state.selected))
      return;
    const old = this.state;
    const revision = ++this.revision;
    this.loading = false;
    this.publish({ ...old, busy: true });
    try {
      // The picker already expresses the user's selection. The server still
      // verifies the route against DSH's live list before committing it.
      const confirmed = await this.request(model);
      if (revision === this.revision) this.publish(confirmed);
    } catch {
      if (revision !== this.revision) return;
      this.publish(old);
      await this.refresh();
      await showPrompt({
        type: "warning",
        message: "无法确认模型切换",
        detail: "请检查 DSH 连接和账号可用模型，并以菜单中的勾选项为准。",
        buttons: ["好"],
      });
    } finally {
      if (this.revision === revision && this.state.busy) this.publish(old);
      if (this.refreshPending) void this.refresh();
    }
  }

  menu(): MenuItemConstructorOptions {
    const { models, selected, busy, source, partial, error } = this.state;
    const current = models.find((item) => matches(item, selected));
    const label = busy
      ? "切换中…"
      : error
        ? "连接失败"
        : (current?.name ??
          (!source ? "读取中…" : models.length ? "请选择" : "暂无可用模型"));
    const submenu: MenuItemConstructorOptions[] = [];
    const providers = new Set(models.map((m) => m.provider));
    for (const provider of providers) {
      const items = models.filter((m) => m.provider === provider);
      if (submenu.length) submenu.push({ type: "separator" });
      submenu.push({ label: items[0].providerName, enabled: false });
      for (const model of items) {
        submenu.push({
          label: model.name,
          type: "checkbox",
          checked: matches(model, selected),
          click: (item) => {
            item.checked = matches(model, this.state.selected);
            void this.choose(model);
          },
        });
      }
    }
    if (submenu.length) submenu.push({ type: "separator" });
    if (partial) submenu.push({ label: "部分服务商未能加载", enabled: false });
    if (source && !models.length)
      submenu.push({ label: "请在 DSH 中登录或配置模型", enabled: false });
    submenu.push({
      label:
        source === "standalone" ? "独立服务 · 下条消息生效" : "下条消息生效",
      enabled: false,
    });
    submenu.push({
      label: "刷新模型列表",
      click: () => {
        void this.refresh();
      },
    });
    return {
      id: "chat-models",
      label: "对话模型 · " + label,
      enabled: !busy,
      submenu,
    };
  }
}
