import { app, BrowserWindow, screen, type MessageBoxOptions } from "electron";
import { setCompanionLayer } from "./window-layer";

let suspend: () => () => void = () => () => {};
let pet: BrowserWindow | undefined;
export function installPromptGuard(guard: typeof suspend, win: BrowserWindow) {
  suspend = guard;
  pet = win;
}

// Yield while a native system dialog needs the pointer and keyboard.
export async function withPrompt<T>(task: () => Promise<T>): Promise<T> {
  const restore = suspend();
  try {
    return await task();
  } finally {
    restore();
  }
}

const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}
html,body{margin:0;overflow:hidden;background:transparent;color:white;font-family:Inter,-apple-system,"system-ui","Segoe UI",Helvetica,Arial,sans-serif,"Apple Color Emoji","Segoe UI Emoji","Segoe UI Symbol";font-size:14px;line-height:1.5;font-weight:400}
main{display:flex;flex-direction:column;border-radius:12px;background:rgba(0,0,0,.64);backdrop-filter:blur(8px);overflow:hidden;box-shadow:0 8px 16px #18181b1a,0 0 1px #18181b4d}
header,footer{flex:none;display:flex;align-items:center;gap:8px}
header{font-size:12px;line-height:18px;color:rgba(255,255,255,.8);padding:7px 8px 0 12px}
svg{width:15px;height:15px}#time{margin-left:auto;font-variant-numeric:tabular-nums;color:rgba(255,255,255,.64)}
h1{font:inherit;font-weight:500;margin:6px 12px 4px;overflow-wrap:anywhere;max-height:105px;overflow:auto}
#detail{white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;max-height:42vh;user-select:text;line-height:1.5;padding:0 12px 12px}
#detail.summary{flex:none;max-height:min(190px,var(--summary-limit));padding-bottom:0;color:rgba(255,255,255,.88)}
#toggle{flex:none;align-self:flex-start;padding:6px 12px;margin:2px 0 4px;display:flex;align-items:center;gap:7px}
#toggle[hidden]{display:none}
#toggle::before{content:'';width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
#toggle[aria-expanded=true]::before{transform:rotate(45deg) translateY(-2px)}
#payload{min-height:0;overflow:auto;user-select:text;overflow-wrap:anywhere;padding:0 12px 10px}
#note{color:rgba(255,255,255,.78)}
#args{white-space:pre-wrap;overflow-wrap:anywhere;padding:8px;background:rgba(0,0,0,.36);border-radius:8px;font:inherit;margin:0 0 8px}
footer{justify-content:flex-end;flex-wrap:wrap;padding:8px;border-top:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.48)}
button{color:rgba(255,255,255,.8);background:transparent;border:0;border-radius:8px;font:inherit;font-size:14px;line-height:20px;font-weight:500;padding:6px 12px;cursor:pointer}
button:hover{background:rgba(255,255,255,.16)}button:focus-visible{outline:1px solid white;outline-offset:2px}
button[data-allow]{background:rgba(0,0,0,.36)}button[data-allow]:hover{background:rgba(0,0,0,.48);color:white}
#close{background:none;border:none;color:rgba(255,255,255,.48);font-size:16px;line-height:1;width:24px;height:24px;padding:0}#close:hover{background:rgba(0,0,0,.24);color:white}
</style><main>
<header><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2 3 6v6q0 6 9 10 9-4 9-10V6Z"/><path d="m8 12 3 3 5-6"/></svg>
<span id="title"></span><span id="time"></span><button id="close" aria-label="关闭">×</button></header>
<h1></h1><div id="detail"></div>
<button id="toggle" type="button" aria-expanded="false" aria-controls="payload" hidden>查看授权详情</button>
<div id="payload" hidden><pre id="args"></pre><div id="note"></div></div>
<footer></footer></main></html>`;

const anchor = `(()=>{const el=document.querySelector('[data-companion-anchor]');if(!el)return null;
const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height}})()`;

// The chat WebContents only provides geometry. It never receives approval data or a reply channel.
async function position(
  owner: BrowserWindow,
  parent: BrowserWindow,
  maxHeight: number,
) {
  const [box, measured] = await Promise.all([
    parent.webContents.executeJavaScript(anchor).catch(() => null),
    owner.webContents.executeJavaScript(
      "Math.ceil(document.querySelector('main').getBoundingClientRect().height)",
    ),
  ]);
  const height = Math.min(maxHeight, measured);
  if (owner.isDestroyed() || parent.isDestroyed()) return;
  const bounds = parent.getContentBounds();
  const z = parent.webContents.getZoomFactor();
  const valid =
    box &&
    [box.x, box.y, box.width, box.height].every(Number.isFinite) &&
    box.width > 0 &&
    box.height > 0;
  const center = valid
    ? bounds.x + (box.x + box.width / 2) * z
    : bounds.x + bounds.width - 254;
  const top = valid ? bounds.y + box.y * z : bounds.y + bounds.height - 24;
  const work = screen.getDisplayNearestPoint({
    x: Math.round(center),
    y: Math.round(top),
  }).workArea;
  const width = Math.min(
    valid ? Math.round(box.width * z) : 440,
    440,
    work.width - 24,
  );
  const yAbove = top - height - 9;
  const yBelow = valid ? top + box.height * z + 9 : yAbove;
  const y =
    yAbove >= work.y + 10 || yBelow + height > work.y + work.height - 10
      ? yAbove
      : yBelow;
  const xPos = Math.round(
    Math.max(
      work.x + 10,
      Math.min(center - width / 2, work.x + work.width - width - 10),
    ),
  );
  const yPos = Math.round(
    Math.max(work.y + 10, Math.min(y, work.y + work.height - height - 10)),
  );
  const old = owner.getBounds();
  if (
    old.x !== xPos ||
    old.y !== yPos ||
    old.height !== height ||
    old.width !== width
  )
    owner.setBounds({ x: xPos, y: yPos, width, height });
}

type Reply = { response: number; checkboxChecked: boolean };
let queue: Promise<void> = Promise.resolve();

export function showPrompt(
  options: MessageBoxOptions & { disclosure?: { code: string; note: string } },
  lifetime = 60000,
): Promise<Reply> {
  const deadline = Date.now() + lifetime;
  const cancelled = { response: options.cancelId ?? 0, checkboxChecked: false };
  const ctl = new AbortController();
  const cancel = () => ctl.abort();
  const timer = setTimeout(cancel, lifetime);
  const signal = options.signal;
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  app.once("before-quit", cancel);
  const abort = new Promise<Reply>((resolve) => {
    if (ctl.signal.aborted) resolve(cancelled);
    else
      ctl.signal.addEventListener("abort", () => resolve(cancelled), {
        once: true,
      });
  });
  const step = queue
    .then(async () => {
      const parent = pet;
      if (!parent || parent.isDestroyed() || ctl.signal.aborted)
        return cancelled;
      let owner: BrowserWindow | undefined;
      let follow: ReturnType<typeof setInterval> | undefined;
      const open = async () => {
        const maxHeight = Math.min(
          490,
          screen.getDisplayMatching(parent.getBounds()).workArea.height - 24,
        );
        owner = new BrowserWindow({
          title: "DSH Companion · 确认",
          width: 440,
          height: maxHeight,
          show: false,
          frame: false,
          transparent: true,
          backgroundColor: "#00000000",
          resizable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          hasShadow: true,
          acceptFirstMouse: true,
          type: process.platform === "darwin" ? "panel" : undefined,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            partition: "companion-approval",
            backgroundThrottling: false,
            devTools: false,
          },
        });
        const card = owner;
        card.once("closed", cancel);
        parent.once("closed", cancel);
        parent.webContents.once("did-start-navigation", cancel);
        card.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        card.webContents.on("will-navigate", (e) => e.preventDefault());
        card.webContents.on("render-process-gone", cancel);
        setCompanionLayer(card, "panel");
        card.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        await card.loadURL(
          "data:text/html;charset=utf-8," + encodeURIComponent(page),
        );
        if (ctl.signal.aborted) return cancelled;
        // Content goes into text nodes only, never into markup or the URL.
        const data = {
          title: options.title || "DSH Companion",
          message: options.message,
          detail: options.detail || "",
          disclosure: options.disclosure,
          buttons: options.buttons || ["好"],
          cancel: cancelled.response,
          deadline,
          maxHeight,
        };
        await card.webContents.executeJavaScript(`(()=>{
        const d=${JSON.stringify(data)}, $=s=>document.querySelector(s)
        $('#title').textContent=d.title.replace(/^DSH Companion · /,'')
        $('h1').textContent=d.message
        const detail=$('#detail')
        detail.textContent=d.detail
        $('main').style.maxHeight=d.maxHeight+'px'
        if(d.disclosure){
          detail.style.setProperty('--summary-limit',Math.max(54,d.maxHeight-220)+'px')
          detail.classList.add('summary')
          const toggle=$('#toggle'), payload=$('#payload')
          $('#args').textContent=d.disclosure.code
          $('#args').hidden=!d.disclosure.code
          $('#note').textContent=d.disclosure.note
          toggle.hidden=false
          toggle.onclick=()=>{
            payload.hidden=!payload.hidden
            toggle.setAttribute('aria-expanded',String(!payload.hidden))
            toggle.textContent=payload.hidden?'查看授权详情':'收起授权详情'
          }
        }
        const tick=()=>$('#time').textContent=Math.max(0,Math.ceil((d.deadline-Date.now())/1000))+' 秒'
        tick();setInterval(tick,500)
        window.result=new Promise(resolve=>{
          const finish=(event,i)=>{if(event.isTrusted)resolve(i)}
          $('#close').onclick=e=>finish(e,d.cancel)
          window.addEventListener('keydown',e=>{if(e.key==='Escape')finish(e,d.cancel)})
          d.buttons.forEach((label,i)=>{
            const button=document.createElement('button')
            button.textContent=label
            if(i!==d.cancel && label!=='拒绝')button.dataset.allow='true'
            button.onclick=e=>finish(e,i)
            $('footer').append(button)
          })
        })
        if(!d.disclosure)detail.style.maxHeight=Math.max(44,d.maxHeight-($('main').offsetHeight-detail.offsetHeight)-3)+'px'
      })()`);
        await position(card, parent, maxHeight);
        if (ctl.signal.aborted || card.isDestroyed()) return cancelled;
        card.showInactive();
        let moving = false;
        follow = setInterval(
          async () => {
            if (moving || ctl.signal.aborted || parent.isDestroyed()) return;
            moving = true;
            try {
              await position(card, parent, maxHeight);
            } catch {
              cancel();
            } finally {
              moving = false;
            }
          },
          data.disclosure ? 100 : 240,
        );
        const result =
          await card.webContents.executeJavaScript("window.result");
        if (
          ctl.signal.aborted ||
          Date.now() >= deadline ||
          !Number.isInteger(result) ||
          !data.buttons[result]
        )
          return cancelled;
        return { response: result, checkboxChecked: false };
      };
      try {
        return await Promise.race([open(), abort]);
      } finally {
        clearInterval(follow);
        parent.removeListener("closed", cancel);
        if (!parent.isDestroyed())
          parent.webContents.removeListener("did-start-navigation", cancel);
        if (owner && !owner.isDestroyed()) {
          owner.removeListener("closed", cancel);
          owner.destroy();
        }
      }
    })
    .catch(() => cancelled);
  queue = step.then(() => {});
  return Promise.race([step, abort]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    app.removeListener("before-quit", cancel);
  });
}
