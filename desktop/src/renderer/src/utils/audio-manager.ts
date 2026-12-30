// The playback source and the mouth envelope always share one decoded PCM buffer.
// One envelope sample every 10 ms. The noise gate leaves quiet gaps fully closed.
export function speechEnvelope(pcm: Float32Array, rate: number) {
  const stride = Math.max(1, Math.round(rate / 100));
  const levels = new Float32Array(Math.ceil(pcm.length / stride));
  const voiced: number[] = [];
  for (let i = 0; i < levels.length; i++) {
    const start = i * stride;
    const end = Math.min(start + stride, pcm.length);
    let sum = 0;
    for (let k = start; k < end; k++) sum += pcm[k] * pcm[k];
    const rms = Math.sqrt(sum / (end - start));
    levels[i] = rms;
    if (rms > 0.0015) voiced.push(rms);
  }
  voiced.sort((a, b) => a - b);
  const reference = Math.max(0.008, voiced[Math.floor(voiced.length * 0.95)] || 0);
  const gate = Math.max(0.0015, reference * 0.055);
  const mouth = levels.map((rms, i) => {
    const smooth = ((levels[i - 1] ?? 0) + 2 * rms + (levels[i + 1] ?? 0)) / 4;
    return Math.min(1, Math.pow(Math.max(0, (smooth - gate) / (reference - gate)), 0.66));
  });
  return { mouth, levels, step: stride / rate };
}

export function sampleAt(values: Float32Array, step: number, seconds: number) {
  if (seconds < 0 || seconds >= values.length * step) return 0;
  const x = Math.max(0, seconds / step - 0.5);
  const i = Math.floor(x);
  return values[i] + ((values[i + 1] ?? 0) - values[i]) * (x - i);
}

// getOutputTimestamp accounts for buffered output (including wireless audio).
// Do not advance with render delta time. A skipped frame cannot accumulate drift.
export function outputTime(ctx: AudioContext) {
  const stamp = ctx.getOutputTimestamp?.();
  if (stamp?.performanceTime && stamp.contextTime !== undefined) {
    const age = Math.max(0, (performance.now() - stamp.performanceTime) / 1000);
    if (age < 0.25) return Math.min(ctx.currentTime, stamp.contextTime + age);
  }
  return ctx.currentTime - (ctx.outputLatency || 0) - (ctx.baseLatency || 0);
}

// Additional far-end check after browser echo cancellation. VAD v5 input is
// 16 kHz. Search recent playback for the same waveform at an unknown gain,
// polarity and device delay. Never compare a recorded voice to a transcript.
export function playbackMatch(frame: Float32Array, reference: Float32Array, cursor: number) {
  const first = Math.max(0, Math.floor(cursor - 6400));
  const last = Math.min(reference.length - frame.length, Math.ceil(cursor + 800));
  if (first > last || frame.length < 128) return false;
  let energy = 0;
  for (let j = 0; j < frame.length; j += 4) energy += frame[j] * frame[j];
  if (energy < 1e-6) return false;
  for (let offset = first; offset <= last; offset++) {
    let dot = 0,
      power = 0;
    for (let j = 0; j < frame.length; j += 4) {
      const x = reference[offset + j];
      dot += x * frame[j];
      power += x * x;
    }
    if (power > 1e-5 && dot * dot > 0.5 * 0.5 * energy * power) return true;
  }
  return false;
}
// Count audible time so a breath or a long pause doesn't advance the caption.
export function speechClock({ mouth, step }: ReturnType<typeof speechEnvelope>) {
  const elapsed = new Uint32Array(mouth.length + 1);
  for (let i = 0; i < mouth.length; i++) elapsed[i + 1] = elapsed[i] + Number(mouth[i] > 0.03);
  const total = elapsed[mouth.length];
  return (position: number) => {
    const i = Math.max(0, Math.min(mouth.length, Math.floor(position / step)));
    return Math.min(0.999999, total ? elapsed[i] / total : i / Math.max(1, mouth.length));
  };
}

const captionLeadSeconds = 0.45;

// One feed belongs to one caption. Even if it is waiting behind other
// captions, subsequent chunks must attach to it without adding queue tasks.
export class AudioFeed {
  private pending: string[] = [];
  private wake?: () => void;
  private ended = false;
  failed = false;
  private readonly received = performance.now();
  constructor(readonly estimate: number) {}

  // Absorb jitter from the first inference steps. A phrase synthesized while
  // the previous one was playing has already waited and needs no extra gap.
  startupDelay(now = performance.now()) {
    if (this.ended || this.pending.length) return 0.025;
    return Math.max(0.025, 0.34 - (now - this.received) / 1000);
  }

  push(audio?: string, done = false, failed = false) {
    if (this.ended) return;
    if (audio) this.pending.push(audio);
    this.ended = done;
    this.failed = failed;
    this.wake?.();
  }
  async next() {
    if (!this.pending.length && !this.ended) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => this.push(undefined, true, true), 16000);
        this.wake = () => {
          clearTimeout(timer);
          this.wake = undefined;
          resolve();
        };
      });
    }
    return this.pending.shift();
  }
}

class AudioManager {
  private recent: { pcm: Float32Array; start: number; end: number }[] = [];
  isEcho(frame: Float32Array) {
    if (!this.context || !this.recent.length) return false;
    const now = outputTime(this.context);
    this.recent = this.recent.filter((x) => now - x.end < 0.42);
    return this.recent.some((x) => playbackMatch(frame, x.pcm, (now - x.start) * 16000));
  }
  private context?: AudioContext;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private suspending?: Promise<void>;

  private scheduleSuspend() {
    clearTimeout(this.idleTimer);
    const ctx = this.context;
    if (this.current || !ctx?.suspend) return;
    this.idleTimer = setTimeout(() => {
      if (this.current || this.context !== ctx) return;
      // The output clock stops during suspension. Never reuse old echo references.
      this.recent.length = 0;
      if (ctx.state === 'running')
        this.suspending = ctx.suspend().catch(() => {}).finally(() => {
          this.suspending = undefined;
        });
    }, 60000);
  }

  private async resume(ctx: AudioContext) {
    if (this.suspending) await this.suspending;
    if (ctx.state !== 'running') await ctx.resume();
  }

  private current?: {
    finish: (played: boolean) => void;
    frame?: () => { position: number; open: number; rms: number };
  };
  private reset = false;
  private gain?: GainNode;
  private volume = 1;
  private speed = 1;
  configure(volume: number, speed: number) {
    this.volume = volume / 100;
    this.speed = speed;
    if (this.gain) this.gain.gain.value = this.volume;
  }

  // Called at the end of the Cubism update, after expressions, motion and physics.
  mouthFrame() {
    if (this.current?.frame) return this.current.frame();
    if (!this.reset) return null;
    this.reset = false;
    return { position: -1, open: 0, rms: 0 };
  }

  prepare() {
    // Prime the output device while the first clause is still being generated.
    try {
      const ctx = (this.context ??= new AudioContext({ latencyHint: 'interactive' }));
      void this.resume(ctx).catch(() => {});
      this.scheduleSuspend();
    } catch {
      /* playback retries on demand */
    }
  }

  stopCurrentAudioAndLipSync() {
    this.current?.finish(false);
  }

  play(
    base64: string,
    started: () => void,
    progress?: (ratio: number, preview: number) => void,
    feed?: AudioFeed,
    speed = 1,
  ): Promise<boolean> {
    this.stopCurrentAudioAndLipSync();
    clearTimeout(this.idleTimer);
    const rate = Math.max(0.93, Math.min(1.07, speed)) * this.speed;
    return new Promise((resolve, reject) => {
      const pieces: {
        source: AudioBufferSourceNode;
        start: number;
        end: number;
        offset: number;
        duration: number;
        envelope: ReturnType<typeof speechEnvelope>;
        clock: ReturnType<typeof speechClock>;
      }[] = [];
      let timer: ReturnType<typeof setInterval>;
      let done = false;
      let complete = false;
      let duration = 0;
      let previous = 0;
      const job: NonNullable<AudioManager['current']> = {
        finish: (played) => {
          if (done) return;
          done = true;
          clearInterval(timer);
          feed?.push(undefined, true, true);
          for (const piece of pieces) {
            if (!played) {
              try {
                piece.source.stop();
              } catch {
                /* already ended */
              }
            }
            piece.source.disconnect();
          }
          if (!played && this.context) {
            const now = this.context.currentTime;
            this.recent = this.recent.filter((item) => item.start <= now);
            for (const ref of this.recent) ref.end = Math.min(ref.end, now);
          }
          this.current = undefined;
          this.scheduleSuspend();
          this.reset = true;
          resolve(played);
        },
      };
      this.current = job;
      const run = async () => {
        const ctx = (this.context ??= new AudioContext({ latencyHint: 'interactive' }));
        if (this.suspending || ctx.state !== 'running') await this.resume(ctx);
        if (done) return;
        const active = (now: number) => pieces.find((x) => x.start <= now && x.end > now);
        job.frame = () => {
          const now = outputTime(ctx);
          const x = active(now);
          if (ctx.state !== 'running' || !x) return { position: -1, open: 0, rms: 0 };
          const t = (now - x.start) * rate;
          return {
            position: x.offset + t,
            open: sampleAt(x.envelope.mouth, x.envelope.step, t),
            rms: sampleAt(x.envelope.levels, x.envelope.step, t),
          };
        };
        const tick = () => {
          if (done || ctx.state !== 'running') return;
          const now = outputTime(ctx);
          const last = pieces.at(-1);
          if (complete && last && (now >= last.end || ctx.currentTime > last.end + 2)) {
            job.finish(true);
            return;
          }
          const x = active(now);
          if (!x || !progress) return;
          const time = (now - x.start) * rate;
          const total = complete ? duration : Math.max(duration + 0.4, feed?.estimate || 0);
          const ratio = (t: number) => (x.offset + x.clock(t) * x.duration) / total;
          previous = Math.max(previous, ratio(time));
          progress(previous, Math.max(previous, ratio(time + captionLeadSeconds)));
        };
        let packet: string | undefined = base64;
        while (packet && !done) {
          const bytes = Uint8Array.from(atob(packet), (c) => c.charCodeAt(0));
          const buffer = await ctx.decodeAudioData(bytes.buffer);
          if (done) return;
          const raw = buffer.getChannelData(0);
          const envelope = speechEnvelope(raw, buffer.sampleRate);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          if (source.playbackRate) source.playbackRate.value = rate;
          if (!this.gain && ctx.createGain) {
            this.gain = ctx.createGain();
            this.gain.gain.value = this.volume;
            this.gain.connect(ctx.destination);
          }
          source.connect(this.gain ?? ctx.destination);
          // Schedule on the output clock, without waiting for onended or
          // inserting silence between consecutive chunks of a sentence.
          const start = Math.max(
            ctx.currentTime + (pieces.length ? 0.004 : (feed?.startupDelay() ?? 0.025)),
            pieces.at(-1)?.end || 0,
          );
          const end = start + buffer.duration / rate;
          const pcm = new Float32Array(Math.ceil((end - start) * 16000));
          for (let i = 0; i < pcm.length; i++)
            pcm[i] = raw[Math.floor((i * rate * buffer.sampleRate) / 16000)] || 0;
          const now = outputTime(ctx);
          this.recent = this.recent.filter((x) => now - x.end < 0.42);
          this.recent.push({ pcm, start, end });
          pieces.push({
            source,
            start,
            end,
            offset: duration,
            duration: buffer.duration,
            envelope,
            clock: speechClock(envelope),
          });
          duration += buffer.duration;
          source.start(start);
          if (pieces.length === 1) {
            timer = setInterval(tick, 18);
            started();
          }
          packet = await feed?.next();
        }
        complete = true;
        tick();
      };
      run().catch((err) => {
        if (!done) {
          reject(err);
          job.finish(false);
        }
      });
    });
  }
}

export const audioManager = new AudioManager();
