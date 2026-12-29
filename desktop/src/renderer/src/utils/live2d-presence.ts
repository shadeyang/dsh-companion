// Shared by the renderer's avatars. Only transient timing and turn identity live here.
export type Phase = 'idle' | 'rest' | 'typing' | 'listening' | 'thinking' | 'executing' | 'speaking' | 'complete';

export class Presence {
  generation = 0;
  private activeAt = performance.now();
  private typingUntil = 0;
  private completeUntil = 0;
  private listening = false;
  private turn?: string;
  private executing = false;

  wake(now = performance.now()) {
    this.activeAt = now;
  }

  input(now = performance.now()) {
    this.wake(now);
    this.typingUntil = now + 3000;
  }

  listen(on: boolean) {
    this.listening = on;
    this.wake();
  }

  begin(id?: string) {
    this.cancel();
    this.turn = id;
  }

  progress(id: string, stage?: string) {
    if (id === this.turn) this.executing = stage === 'tool' || stage === 'approval';
  }

  finish(id?: string, now = performance.now()) {
    if (!id || id !== this.turn) return;
    this.turn = undefined;
    this.executing = false;
    this.wake(now);
    this.completeUntil = now + 1100;
  }

  cancel(now = performance.now()) {
    this.generation++;
    this.turn = undefined;
    this.executing = false;
    this.typingUntil = this.completeUntil = 0;
    this.wake(now);
  }

  phase(now: number, speaking: boolean): Phase {
    if (speaking) {
      this.wake(now);
      return 'speaking';
    }
    if (this.turn) return this.executing ? 'executing' : 'thinking';
    if (this.listening) return 'listening';
    if (now < this.typingUntil) return 'typing';
    if (now < this.completeUntil) return 'complete';
    return now - this.activeAt >= 180000 ? 'rest' : 'idle';
  }
}

export const presence = new Presence();

type Motion = { group: string; index: number };

// Cache only playable indices, including gaps left by failed downloads.
export class IdleMotions {
  private choices: Motion[] = [];
  private last = -1;

  constructor(groups: Map<string, number[]>) {
    const available = [...groups.keys()].filter((group) => groups.get(group)!.length);
    const group = available.find((name) => name === 'Idle')
      ?? available.find((name) => /idle|待机|待機|待命/i.test(name))
      ?? available[0];
    if (group !== undefined) this.choices = groups.get(group)!.map((index) => ({ group, index }));
  }

  next(random = Math.random): Motion | undefined {
    const count = this.choices.length;
    if (count < 2) return this.choices[0];
    let pick = Math.floor(random() * (this.last < 0 ? count : count - 1));
    if (this.last >= 0 && pick >= this.last) pick++;
    this.last = pick;
    return this.choices[pick];
  }
}

// One instance per Cubism model. Head offsets are additive, never saved as its base pose.
export class LivePose {
  phase: Phase = 'idle';
  pitch = 0;
  roll = 0;
  x = 0;
  y = 0;
  private targetX = 0;
  private targetY = 0;
  private until = 0;
  private near = false;
  private approach = -Infinity;
  private since = 0;

  hover(x: number, y: number, now: number) {
    const distance = Math.hypot(x, y);
    if (!this.near && distance < 0.5) {
      this.near = true;
      if (this.phase === 'idle' && now - this.approach > 5000) this.approach = now;
    } else if (distance > 0.72) this.near = false;
    this.until = now + 1600;
    this.targetX = Math.max(-1, Math.min(1, x)) * 0.65;
    this.targetY = Math.max(-1, Math.min(1, y)) * 0.65;
  }

  leave() {
    this.until = 0;
    this.near = false;
  }

  update(phase: Phase, now: number, dt: number, occupied: boolean) {
    if (this.phase !== phase) {
      this.phase = phase;
      this.since = now;
    }
    const seconds = (now - this.since) / 1000;
    let pitch = 0;
    let roll = 0;
    if (!occupied) {
      switch (phase) {
        case 'rest': pitch = -12; roll = 6; break;
        case 'typing': pitch = -4; break;
        case 'listening': roll = -6; pitch = 2; break;
        case 'thinking': pitch = 5; roll = 3; break;
        case 'executing': pitch = -6; roll = -2; break;
        case 'speaking': pitch = 2.5 * Math.sin(seconds * 4); break;
        case 'complete': pitch = -8 * Math.sin(Math.PI * Math.min(1, seconds / 0.75)); break;
        case 'idle': pitch = 4 * Math.sin(Math.PI * Math.min(1, (now - this.approach) / 800)); break;
      }
    }
    const tracking = !occupied && now < this.until && phase !== 'rest';
    const step = Math.min(0.1, Math.max(0, dt));
    const eyes = 1 - Math.exp(-step * 10);
    const head = 1 - Math.exp(-step * (phase === 'rest' ? 1.3 : 5));
    this.x += ((tracking ? this.targetX : 0) - this.x) * eyes;
    this.y += ((tracking ? this.targetY : 0) - this.y) * eyes;
    this.pitch += (pitch - this.pitch) * head;
    this.roll += (roll - this.roll) * head;
  }
}
