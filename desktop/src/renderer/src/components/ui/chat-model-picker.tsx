import { useEffect, useState } from "react";
import { LuBox, LuChevronDown } from "react-icons/lu";
import "./chat-pickers.css";
import type { ModelRoute, ModelState } from "../../../../preload/chat-models";

const key = ({ provider, model }: ModelRoute) => JSON.stringify([provider, model]);

let displayed: ModelState | undefined;
export function captureModel() {
  const before = displayed;
  return (route: ModelRoute) => [before, displayed].every(state =>
    !state || (!state.busy && !state.error && !!state.selected && key(state.selected) === key(route)));
}

export function useChatModels() {
  const [state, setState] = useState<ModelState>({
    models: [],
    selected: null,
  });
  useEffect(() => {
    const api = window.api;
    if (!api?.chatModels) return;
    let live = true;
    const unsubscribe = api.onChatModels((next) => {
      live = false;
      setState(next);
    });
    void api.chatModels().then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);
  return state;
}

export function ChatModelPicker() {
  const state = useChatModels();
  useEffect(() => {
    displayed = state;
    return () => { if (displayed === state) displayed = undefined; };
  }, [state]);
  const { selected, models, source, busy, error } = state;
  const current = selected && models.find((m) => key(m) === key(selected));
  const title = busy
    ? "切换中…"
    : error
      ? "连接失败 · 重试"
      : current?.name ||
        (!source ? "读取模型…" : models.length ? "请选择模型" : "暂无可用模型");
  const detail = current
    ? current.providerName +
      " · " +
      current.name +
      (current.name === current.model ? "" : " (" + current.model + ")") +
      "，切换后从下一条消息生效"
    : "选择 DSH 对话模型";
  return (
    <label
      title={detail}
      onMouseDown={(event) => event.stopPropagation()}
      className="companion-picker"
      data-model-picker=""
      data-unavailable={!!error || (!!source && !current) || undefined}
    >
      <LuBox size={14} aria-hidden />
      <span>{title}</span>
      <LuChevronDown size={13} aria-hidden />
      <ModelSelect state={state} title={title} />
    </label>
  );
}

export function ModelSelect({
  state,
  title,
  alert,
}: {
  state: ModelState;
  title: string;
  alert?: boolean;
}) {
  const { selected, models, busy } = state;
  const current = selected && models.find((m) => key(m) === key(selected));
  return (
    <select
      aria-label="DSH 对话模型"
      data-chat-model=""
      data-model-reselect={alert || undefined}
      disabled={busy}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        opacity: 0,
        cursor: busy ? "wait" : "pointer",
      }}
      value={current ? key(current) : ""}
      onFocus={(event) => {
        event.currentTarget.parentElement!.style.outline = "1px solid #9cbfff";
      }}
      onBlur={(event) => {
        event.currentTarget.parentElement!.style.outline = "";
      }}
      onChange={(event) => {
        const id = event.target.value;
        event.target.value = current ? key(current) : "";
        const model = models.find((m) => key(m) === id);
        if (id === "refresh") void window.api.chatModels("refresh");
        if (model)
          void window.api.chatModels({
            provider: model.provider,
            model: model.model,
          });
      }}
    >
      {!current && (
        <option disabled value="">
          {title}
        </option>
      )}
      {Array.from(new Set(models.map((m) => m.provider))).map((provider) => {
        const group = models.filter((m) => m.provider === provider);
        return (
          <optgroup label={group[0].providerName} key={provider}>
            {group.map((m) => (
              <option value={key(m)} key={key(m)}>
                {m.name}
              </option>
            ))}
          </optgroup>
        );
      })}
      {state.partial && <option disabled>部分服务商未能加载</option>}
      <option value="refresh">刷新模型列表</option>
    </select>
  );
}
