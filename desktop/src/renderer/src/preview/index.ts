import { PriorityForce, updateModelConfig } from '@cubismsdksamples/lappdefine';
import { LAppDelegate } from '@cubismsdksamples/lappdelegate';
import { LAppGlManager, canvas } from '@cubismsdksamples/lappglmanager';
import { LAppLive2DManager } from '@cubismsdksamples/lapplive2dmanager';
import { parseModelUrl } from '@/utils/model-url';

import { labels, type Info } from '@/utils/live2d-interaction';

let info: Info | undefined;
let marking = '';
let clickTimer: ReturnType<typeof setTimeout> | undefined;
let pointer: MouseEvent | null = null;
let selection: { x: number; y: number; w: number; h: number } | null = null;
let lastDraw = 0;

function note(detail: string) {
  window.dispatchEvent(new CustomEvent('preview-feedback', { detail }));
}

export function markPart(part = '') {
  clearTimeout(clickTimer);
  marking = part;
  selection = null;
  if (canvas) canvas.style.cursor = part ? 'crosshair' : '';
}

export function configure(next?: Info) {
  info = next;
  markPart();
  document.getElementById('areas')?.replaceChildren();
}

export function tryEntry(group: string, index: number) {
  const live = started && LAppLive2DManager.getInstance().getModel(0);
  if (!live || !live.isComplete() || !live._motions.getValue(group + '_' + index)) return false;
  live.startMotion(group, index, PriorityForce);
  currentMotion = group;
  return true;
}

function drawAreas() {
  const now = performance.now();
  if (now - lastDraw < (selection ? 16 : 80)) return;
  lastDraw = now;
  const overlay = document.getElementById('areas');
  if (!overlay || !canvas || !info) return;
  const live = LAppLive2DManager.getInstance().getModel(0);
  if (!live?.isComplete() || !(document.getElementById('show-areas') as HTMLInputElement)?.checked) {
    if (overlay.childElementCount) overlay.replaceChildren();
    return;
  }
  const view = live.interactionView;
  const m = view.matrix;
  const areas = view.areas(live, info.interaction);
  const active = pointer && view.hit(live, areas, view.point(canvas, pointer.clientX, pointer.clientY));
  const r = canvas.getBoundingClientRect(), parent = overlay.getBoundingClientRect();
  const boxes = areas.map(a => ({
    x: r.left + (1 + a.x * m[0] + m[12]) * r.width / 2,
    y: r.top + (1 - (a.y + a.h) * m[5] - m[13]) * r.height / 2,
    w: a.w * m[0] * r.width / 2, h: a.h * m[5] * r.height / 2,
    title: labels[a.part] + ' · ' + a.source, active: a === active,
  }));
  if (selection) boxes.push({ ...selection, title: labels[marking], active: true });
  overlay.replaceChildren(...boxes.map(b => {
    const box = document.createElement('div');
    box.classList.toggle('active', b.active);
    box.style.cssText = 'left:' + (b.x-parent.left) + 'px;top:' + (b.y-parent.top) +
      'px;width:' + b.w + 'px;height:' + b.h + 'px';
    const title = document.createElement('span');
    title.textContent = b.title;
    box.append(title);
    return box;
  }));
}

const MAX_ZOOM = 6;
type MatrixBase = { aspect: number; tx: number; ty: number };

let started = false;
let current = '';
let currentExpression = '';
let currentMotion = '';
let transform = { zoom: 1, panX: 0, panY: 0 };
let base: MatrixBase | null = null;
let baseModel: unknown = null;

// The character window renders one model at a time. It never opens the plugin
// connection, so the preview cannot take over the running conversation.
function start() {
  LAppGlManager.getInstance();
  const delegate = LAppDelegate.getInstance();
  delegate.initialize();
  delegate.run();
  window.addEventListener('resize', () => delegate.onResize());
  attachViewControls();
  started = true;
  requestAnimationFrame(fit);
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(1, value));
}

export function zoomBy(factor: number): void {
  zoomAt(factor);
}

export function zoomAt(factor: number, clientX?: number, clientY?: number): void {
  if (!canvas) return;
  const next = clampZoom(transform.zoom * factor);
  if (next === transform.zoom) return;
  const k = next / transform.zoom;
  if (clientX !== undefined && clientY !== undefined) {
    const rect = canvas.getBoundingClientRect();
    const vx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const vy = 1 - ((clientY - rect.top) / rect.height) * 2;
    transform.panX = transform.panX * k + vx * (1 - k);
    transform.panY = transform.panY * k + vy * (1 - k);
  } else {
    transform.panX *= k;
    transform.panY *= k;
  }
  if (next <= 1) transform.panX = transform.panY = 0;
  transform.zoom = next;
}

export function panBy(dx: number, dy: number): void {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const limit = 1 + transform.zoom;
  transform.panX = Math.max(
    -limit,
    Math.min(limit, transform.panX + (dx * 2) / rect.width),
  );
  transform.panY = Math.max(
    -limit,
    Math.min(limit, transform.panY - (dy * 2) / rect.height),
  );
}

export function resetView(): void {
  transform = { zoom: 1, panX: 0, panY: 0 };
}

export function view() {
  return { zoom: transform.zoom, panX: transform.panX, panY: transform.panY };
}

// Drag pans the zoomed model and the wheel zooms around the cursor, so a
// single expression or motion can be inspected up close.
function attachViewControls() {
  if (!canvas) return;
  let drag: { x: number; y: number; time: number; moved: boolean } | null = null;
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
      zoomAt(factor, event.clientX, event.clientY);
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', (event) => {
    event.preventDefault();
    clearTimeout(clickTimer);
    if (!marking) resetView();
  });
  window.addEventListener(
    'mousedown',
    (event) => {
      if (event.button !== 0 || event.target !== canvas) return;
      clearTimeout(clickTimer);
      drag = { x: event.clientX, y: event.clientY, time: performance.now(), moved: false };
    },
    true,
  );
  window.addEventListener(
    'mousemove',
    (event) => {
      pointer = event.target === canvas ? event : null;
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        LAppLive2DManager.getInstance().onDrag(0, 0);
      }
      if (marking) {
        selection = { x: Math.min(drag.x, event.clientX), y: Math.min(drag.y, event.clientY),
          w: Math.abs(dx), h: Math.abs(dy) };
      } else {
        drag.x = event.clientX;
        drag.y = event.clientY;
        panBy(dx, dy);
      }
      event.stopPropagation();
      event.preventDefault();
    },
    true,
  );
  window.addEventListener(
    'mouseup',
    (event) => {
      if (!drag) return;
      const down = drag;
      drag = null;
      const live = LAppLive2DManager.getInstance().getModel(0);
      const { clientX: x, clientY: y } = event;
      if (marking && info?.interaction && live?.isComplete()) {
        selection = null;
        if (Math.min(Math.abs(down.x-x), Math.abs(down.y-y)) < 4 || event.target !== canvas) {
          note('请在画布内拖出一个矩形');
        } else {
          const a = live.interactionView.point(canvas, down.x, down.y);
          const b = live.interactionView.point(canvas, x, y);
          const data = info.interaction;
          data.zones = data.zones.filter(z => z.part !== marking);
          data.zones.push({ part: marking, x: Math.min(a.x,b.x), y: Math.min(a.y,b.y),
            w: Math.abs(a.x-b.x), h: Math.abs(a.y-b.y) });
          note('已标注' + labels[marking] + '，单击区域可试用，保存后生效');
          markPart();
        }
      } else if (!down.moved && performance.now() - down.time < 200 && event.button === 0 && event.target === canvas && info && live?.isComplete()) {
        const config = info;
        clickTimer = setTimeout(() => {
          live.interactionView.tap(live, canvas, x, y, config, message => {
            if (config === info) note(message || '未命中角色区域');
          });
        }, 260);
      }
      if (!down.moved) return;
      event.stopPropagation();
      event.preventDefault();
      // The SDK's own mouseup never saw this release; clear its capture flag.
      (LAppDelegate.getInstance() as unknown as { _captured: boolean })._captured = false;
    },
    true,
  );
}

// Models differ in aspect ratio and in how much of the texture they fill, so
// the stage scales each one to fit the canvas instead of using one size.
function fit() {
  drawAreas();
  const model = started ? LAppLive2DManager.getInstance().getModel(0) : null;
  const cubism = model?.getModel();
  if (model && cubism && canvas) {
    if (baseModel !== model) {
      baseModel = model;
      base = null;
      resetView();
    }
    const modelWidth = cubism.getCanvasWidth();
    const modelHeight = cubism.getCanvasHeight();
    if (modelWidth > 0 && modelHeight > 0) {
      const ratio = canvas.width / canvas.height;
      const fitScale = Math.min(1, ratio / (modelWidth / modelHeight));
      const desired = (2 * fitScale) / modelHeight;
      const matrix = model.getModelMatrix();
      const applied = matrix.getScaleY();
      if (!base && model.isComplete() && applied > 0) {
        const array = matrix.getArray();
        base = {
          aspect: matrix.getScaleX() / applied,
          tx: array[12],
          ty: array[13],
        };
      }
      if (base) {
        const zoom = transform.zoom;
        matrix.scale(desired * zoom * base.aspect, desired * zoom);
        matrix.translate(base.tx * zoom + transform.panX, base.ty * zoom + transform.panY);
      } else if (applied > 0 && desired > 0) {
        const factor = desired / applied;
        if (Math.abs(factor - 1) > 0.001) matrix.scale(matrix.getScaleX() * factor, applied * factor);
      }
    }
  }
  requestAnimationFrame(fit);
}

export function show(url: string): void {
  try {
    // The list refreshes on its own; the stage keeps the character it shows.
    if (url === current) return;
    const location = parseModelUrl(url);
    if (!location) return;
    current = url;
    currentExpression = '';
    currentMotion = '';
    base = null;
    baseModel = null;
    resetView();
    updateModelConfig(location.baseUrl, location.modelDir, location.modelFileName, 1);
    if (!started) {
      start();
      return;
    }
    // Switching scenes releases the model that is still loading, which the
    // SDK cannot do. A fresh manager leaves the old one alone.
    LAppLive2DManager.releaseInstance();
    LAppLive2DManager.getInstance();
  } catch (error) {
    console.error('preview show failed', error);
  }
}

// Plays one expression of the model on stage so the character window can show
// what each expression of the selected character looks like.
export function expression(value: number | string): boolean {
  try {
    const live = started ? LAppLive2DManager.getInstance().getModel(0) : null;
    if (!live?.getModel()) return false;
    let name = '';
    if (typeof value === 'number') {
      const count = live._modelSetting?.getExpressionCount?.() || 0;
      if (value >= 0 && value < count) name = live._modelSetting.getExpressionName(value) || '';
    } else {
      name = value;
    }
    if (!name || !live._expressions?.getValue(name)) return false;
    live.setExpression(name);
    currentExpression = name;
    return true;
  } catch (error) {
    console.error('preview expression failed', error);
    return false;
  }
}

// Plays one motion group of the model on stage, for the character window's
// motion buttons.
export function motion(group: string): boolean {
  try {
    const live = started ? LAppLive2DManager.getInstance().getModel(0) : null;
    if (!live?.getModel() || !group) return false;
    const count = live._modelSetting?.getMotionCount?.(group) || 0;
    if (count <= 0) return false;
    if (!live._motions?.getValue(group + '_0')) return false;
    live.startRandomMotion(group, PriorityForce);
    currentMotion = group;
    return true;
  } catch (error) {
    console.error('preview motion failed', error);
    return false;
  }
}

export function status() {
  const model = started ? LAppLive2DManager.getInstance().getModel(0) : null;
  return {
    url: current,
    ready: !!model?.getModel(),
    expression: currentExpression,
    motion: currentMotion,
    zoom: transform.zoom,
  };
}
