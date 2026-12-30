import type { LAppModel } from '../../WebSDK/src/lappmodel';

type Point = { x: number; y: number };
type Zone = Point & { w: number; h: number; part: string };
type Area = Zone & { source: string; mesh?: number };
type Entry = { group: string; index: number };
export type Interaction = {
  version: string;
  zones: Zone[];
  bindings: Record<string, Entry>;
  actions: Record<string, { kind: string; entries: Entry[] }>;
};
export type Info = { interaction?: Interaction; emotionMap?: Record<string, number | string> };

export const labels: Record<string, string> = {
  head: '头部', cheek: '脸颊', body: '身体', hand: '手部', ear: '耳朵', tail: '尾巴', accessory: '配饰',
  NodYes: '点头', ShakeNo: '摇头', HeadTilt: '歪头', BowThanks: '鞠躬', WaveHello: '招手', WaveGoodbye: '挥手告别',
};

function identify(name: string) {
  return Object.entries({
    ear: /ear(?!t)|耳/i, tail: /tail|尾/i, cheek: /cheek|脸颊|頬/i, hand: /hand|手/i,
    accessory: /accessory|配饰/i, head: /head|face|hair|头|頭|髪|顔/i, body: /body|身体|体|身體/i,
  }).find(([, re]) => re.test(name))?.[0];
}

function bounds(v: Float32Array, part: string, source: string): Area {
  let x = Infinity, y = Infinity, right = -Infinity, top = -Infinity;
  for (let i = 0; i < v.length; i += 2) {
    x = Math.min(x, v[i]); right = Math.max(right, v[i]);
    y = Math.min(y, v[i + 1]); top = Math.max(top, v[i + 1]);
  }
  return { x, y, w: right - x, h: top - y, part, source };
}

export function covers(v: Float32Array, indices: Uint16Array, p: Point) {
  const side = (i: number, j: number) =>
    (v[j] - v[i]) * (p.y - v[i + 1]) - (v[j + 1] - v[i + 1]) * (p.x - v[i]);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 2, b = indices[i + 1] * 2, c = indices[i + 2] * 2;
    const u = side(a, b), v1 = side(b, c), w = side(c, a);
    if (u + v1 + w !== 0 && (Math.min(u, v1, w) >= 0 || Math.max(u, v1, w) <= 0)) return true;
  }
  return false;
}

// Work in model-matrix coordinates. Keep margins and snap distance in CSS pixels.
export function fitPetAxis(position: number, start: number, size: number,
    scale: number, half: number, pixels: number, snap: boolean) {
  const unit = 2 * half / pixels;
  const left = -half + 8 * unit - start * scale;
  const right = half - 8 * unit - (start + size) * scale;
  const a = position + start * scale, b = position + (start + size) * scale;
  // Intentional cropping takes precedence over snapping, even a pixel past the edge.
  const low = Math.min(a, b), high = Math.max(a, b);
  const lost = low >= half || high <= -half;
  if (!lost && (!snap || low < -half || high > half)) return position;
  // Recover a fully lost character at the closest edge, including oversized models.
  const min = Math.min(left, right), max = Math.max(left, right);
  const edge = position - min < max - position ? min : max;
  if (lost) return edge;
  return Math.abs(position - edge) <= 16 * unit ? edge : position;
}

// Cubism's current orthographic MVP includes pet placement, preview pan and zoom.
export class InteractionView {
  matrix = new Float32Array(16);
  private estimated?: Area[];
  private extent?: Area;
  private viewport?: { width: number; height: number; x: number; y: number; scale: number };

  fitPet(live: LAppModel, canvas: HTMLCanvasElement, projection: Float32Array) {
    const scale = live.getModelMatrix().getArray()[0];
    const width = canvas.width / window.devicePixelRatio, height = canvas.height / window.devicePixelRatio;
    const last = this.viewport;
    if (!width || !height || !projection[0] || !projection[5]) return;
    if (last && last.width === width && last.height === height && last.scale === scale) return;
    if (!this.extent) this.areas(live);
    if (!this.extent) return;
    this.viewport = { width, height, x: 1 / projection[0], y: 1 / projection[5], scale };
    this.placePet(live, false);
  }

  invalidatePlacement() {
    this.viewport = undefined;
  }

  placePet(live: LAppModel, snap: boolean) {
    const box = this.extent, view = this.viewport;
    if (!box || !view) return;
    const m = live.getModelMatrix().getArray();
    m[12] = fitPetAxis(m[12], box.x, box.w, m[0], view.x, view.width, snap);
    m[13] = fitPetAxis(m[13], box.y, box.h, m[5], view.y, view.height, snap);
  }
  private pending?: (gl: WebGLRenderingContext) => void;

  frame(m: Float32Array, gl: WebGLRenderingContext) {
    this.matrix.set(m);
    const check = this.pending;
    this.pending = undefined;
    check?.(gl);
  }

  point(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
    const r = canvas.getBoundingClientRect(), m = this.matrix;
    return { x: (2 * (clientX - r.left) / r.width - 1 - m[12]) / m[0],
      y: (1 - 2 * (clientY - r.top) / r.height - m[13]) / m[5] };
  }

  areas(live: LAppModel, data?: Interaction): Area[] {
    const model = live.getModel(), spec = live._modelSetting;
    const areas: Area[] = (data?.zones || []).map(z => ({ ...z, source: '手工标注' }));
    const native: Area[] = [];
    for (let i = 0; i < spec.getHitAreasCount(); i++) {
      const id = spec.getHitAreaId(i);
      const part = identify(spec.getHitAreaName(i) + ' ' + id.getString().s);
      const mesh = model.getDrawableIndex(id);
      if (!part || mesh < 0 || areas.some(a => a.part === part)) continue;
      const box = bounds(model.getDrawableVertices(mesh), part, '模型自带');
      if (box.w > 0 && box.h > 0) native.push({ ...box, mesh });
    }
    if (!this.estimated) {
      const points: number[] = [];
      for (let i = 0; i < model.getDrawableCount(); i++) {
        if (model.getDrawableDynamicFlagIsVisible(i) && model.getDrawableOpacity(i) > 0.02)
          for (const n of model.getDrawableVertices(i)) points.push(n);
      }
      const box = bounds(new Float32Array(points), 'body', '估算');
      if (box.w > 0 && box.h > 0) {
        this.extent = box;
        this.estimated = [
          { ...box, part: 'head', y: box.y + box.h * 0.65, h: box.h * 0.35 },
          { ...box, h: box.h * 0.65 },
        ];
      }
    }
    const rank = (a: Area) => Number(['head', 'body'].includes(a.part));
    const order = (a: Area, b: Area) => rank(a) - rank(b) || a.w*a.h - b.w*b.h;
    return areas.sort(order).concat(native.sort(order))
      .concat((this.estimated || []).filter(z => !native.some(a => a.part === z.part) && !areas.some(a => a.part === z.part)));
  }

  hit(live: LAppModel, areas: Area[], p: Point) {
    const model = live.getModel();
    const inside = (i: number) => covers(model.getDrawableVertices(i), model.getDrawableVertexIndices(i), p);
    const area = areas.find(a => p.x >= a.x && p.x <= a.x+a.w && p.y >= a.y && p.y <= a.y+a.h &&
      (a.mesh === undefined || inside(a.mesh)));
    if (!area) return;
    for (let i = 0; i < model.getDrawableCount(); i++) {
      if (model.getDrawableDynamicFlagIsVisible(i) && model.getDrawableOpacity(i) > 0.02 && inside(i)) return area;
    }
  }

  // Read only one pixel, after drawing, before WebGL discards the frame.
  tap(live: LAppModel, canvas: HTMLCanvasElement, x: number, y: number, info: Info,
      done?: (message: string) => void, consumeHit?: () => boolean) {
    this.pending = gl => {
      const r = canvas.getBoundingClientRect();
      const u = (x - r.left) / r.width, v = (y - r.top) / r.height;
      if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return done?.('');
      const pixel = new Uint8Array(4);
      gl.readPixels(Math.floor(u * canvas.width), canvas.height - 1 - Math.floor(v * canvas.height),
        1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (pixel[3] < 8) return done?.('');
      const area = this.hit(live, this.areas(live, info.interaction), this.point(canvas, x, y));
      if (!area) return done?.('');
      if (consumeHit?.()) return;
      const result = live.feedback.touch(live, area.part, info, u * 2 - 1, 1 - v * 2);
      done?.(labels[area.part] + '（' + area.source + '） · ' + result);
    };
  }
}

export class Feedback {
  private kind = '';
  private since = -Infinity;
  private last = new Map<string, number>();
  private previous?: Entry;
  private look = { x: 0, y: 0, since: -Infinity };
  private manual = false;
  private busy = false;
  private expressionUntil = 0;
  private playing = false;

  expressionChanged() { this.expressionUntil = 0; }

  private start(live: LAppModel, kind: string, entries: Entry[], now: number) {
    const loaded = entries.filter(e => live._motions.getValue(e.group + '_' + e.index));
    const entry = loaded.find(e => e.group !== this.previous?.group || e.index !== this.previous.index) || loaded[0];
    this.kind = '';
    if (entry) {
      this.previous = entry;
      live.startMotion(entry.group, entry.index, 3);
      this.playing = true;
      return entry.group + ' #' + (entry.index + 1);
    }
    if (['NodYes', 'ShakeNo', 'HeadTilt', 'BowThanks', 'body'].includes(kind)) {
      this.kind = kind;
      this.since = now;
      return kind === 'body' ? '侧身' : labels[kind];
    }
    return '视线跟随';
  }

  private captions: { data?: Interaction; expression?: string | number; motion?: string }[] = [];
  private nextAt = 0;

  private reset(live: LAppModel, generation: number) {
    if (this.playing) live.stopGesture();
    if (this.expressionUntil) live.stopTouchExpression();
    this.playing = this.manual = false;
    this.expressionUntil = this.nextAt = 0;
    this.kind = '';
    this.captions.length = 0;
    this.generation = generation;
  }

  caption(live: LAppModel, generation: number, data?: Interaction, expression?: string | number, motion?: string) {
    if (expression === undefined && !motion) return;
    if (generation !== this.generation) this.reset(live, generation);
    this.captions.push({ data, expression, motion });
  }

  reply(live: LAppModel, data: Interaction, tag: string, generation: number, now = performance.now()) {
    if (generation !== this.generation) this.reset(live, generation);
    if (!data || !Object.prototype.hasOwnProperty.call(data.actions, tag)) return;
    const action = data.actions[tag];
    this.manual = false;
    this.start(live, action.kind, action.entries, now);
  }

  touch(live: LAppModel, part: string, info: Info, x: number, y: number, now = performance.now()) {
    if (now - (this.last.get(part) ?? -Infinity) < 800) return '冷却中';
    this.last.set(part, now);
    this.look = { x, y, since: now };
    if (this.busy || this.captions.length || now < this.nextAt) return '视线跟随';
    this.manual = true;
    const kind = ({ head: 'NodYes', cheek: 'HeadTilt', hand: 'WaveHello' } as Record<string,string>)[part] || part;
    const data = info.interaction;
    const binding = data?.bindings[part];
    const entries = Object.values(data?.actions || {}).find(a => a.kind === kind)?.entries || [];
    const motion = this.start(live, kind, binding ? [binding] : entries, now);
    const tags = part === 'cheek' ? ['surprise','surprised','惊讶'] :
      ['head','hand'].includes(part) ? ['joy','smile','happy','微笑','开心'] : [];
    for (const tag of tags) {
      const index = info.emotionMap?.[tag];
      if (typeof index !== 'number' || index < 0 || index >= live._modelSetting.getExpressionCount()) continue;
      const name = live._modelSetting.getExpressionName(index);
      if (!name || !live._expressions.getValue(name)) continue;
      live.setExpression(name);
      this.expressionUntil = now + 1200;
      return motion + ' + ' + name;
    }
    return motion;
  }

  update(live: LAppModel, now: number, busy: boolean, generation: number) {
    if (this.playing && live.gestureFinished()) this.playing = false;
    if ((busy && this.manual) || this.generation !== generation) this.reset(live, generation);
    this.busy = busy;
    // A streamed text reply may deliver several clauses within a single frame.
    if (this.captions.length && now >= this.nextAt) {
      const { data, expression, motion } = this.captions.shift()!;
      const name = typeof expression === 'number' && expression >= 0 && expression < live._modelSetting.getExpressionCount()
        ? live._modelSetting.getExpressionName(expression) : expression;
      if (typeof name === 'string' && live._expressions.getValue(name)) live.setExpression(name);
      if (motion && data) this.reply(live, data, motion, generation, now);
      this.nextAt = now + (motion ? (this.kind === 'BowThanks' ? 1150 : 850) : 400);
    }
    if (this.expressionUntil && now >= this.expressionUntil) {
      live.stopTouchExpression();
      this.expressionUntil = 0;
    }
    const t = Math.min(1, (now - this.since) / (this.kind === 'BowThanks' ? 1150 : 850));
    const s = Math.sin(t * Math.PI) ** 2;
    const gaze = Math.max(0, 1 - (now - this.look.since) / 700);
    // Ease out only the temporary touch expression during its last 320 ms.
    const remaining = this.expressionUntil ? Math.min(1, (this.expressionUntil - now) / 320) : 1;
    return {
      expressionWeight: remaining * remaining * (3 - 2 * remaining),
      pitch: this.kind === 'BowThanks' ? -18*s : this.kind === 'NodYes' ? -11*s : 0,
      yaw: this.kind === 'ShakeNo' ? 14*Math.sin(t * 4*Math.PI)*s : 0,
      roll: this.kind === 'HeadTilt' ? 12*s : 0, body: this.kind === 'body' ? 8*s : 0,
      x: this.look.x * gaze, y: this.look.y * gaze, gaze,
    };
  }
  private generation = 0;
}
