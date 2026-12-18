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

class AudioManager {
  private recent: { pcm: Float32Array; start: number; end: number }[] = [];
  isEcho(frame: Float32Array) {
    if (!this.context || !this.recent.length) return false;
    const now = outputTime(this.context);
    this.recent = this.recent.filter((x) => now - x.end < 0.42);
    return this.recent.some((x) => playbackMatch(frame, x.pcm, (now - x.start) * 16000));
  }
  private context?: AudioContext;
  private current?: {
    finish: (played: boolean) => void;
    frame?: () => { position: number; open: number; rms: number };
  };
  private reset = false;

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
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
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
  ): Promise<boolean> {
    this.stopCurrentAudioAndLipSync();
    return new Promise((resolve, reject) => {
      let source: AudioBufferSourceNode | undefined;
      let timer: ReturnType<typeof setTimeout>;
      let ticker: ReturnType<typeof setInterval> | undefined;
      let done = false;
      const job: NonNullable<AudioManager['current']> = {
        finish: (played) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          clearInterval(ticker);
          if (source) {
            source.onended = null;
            if (!played && source.buffer) {
              try {
                source.stop();
                const last = this.recent.at(-1);
                if (last && this.context) last.end = Math.min(last.end, this.context.currentTime);
              } catch {
                /* stopped before scheduling */
              }
            }
            source.disconnect();
          }
          this.current = undefined;
          this.reset = true;
          resolve(played);
        },
      };
      this.current = job;
      const run = async () => {
        const ctx = (this.context ??= new AudioContext({ latencyHint: 'interactive' }));
        if (ctx.state !== 'running') await ctx.resume();
        if (done) return;
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const buffer = await ctx.decodeAudioData(bytes.buffer);
        if (done) return;
        const envelope = speechEnvelope(buffer.getChannelData(0), buffer.sampleRate);
        source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        const start = ctx.currentTime + 0.025;
        const end = start + buffer.duration;
        const raw = buffer.getChannelData(0);
        const pcm = new Float32Array(Math.ceil(buffer.duration * 16000));
        for (let i = 0; i < pcm.length; i++)
          pcm[i] = raw[Math.floor((i * buffer.sampleRate) / 16000)] || 0;
        this.recent = [...this.recent.slice(-2), { pcm, start, end }];
        job.frame = () => {
          const position = outputTime(ctx) - start;
          if (ctx.state !== 'running' || position < 0 || position >= buffer.duration)
            return { position, open: 0, rms: 0 };
          return {
            position,
            open: sampleAt(envelope.mouth, envelope.step, position),
            rms: sampleAt(envelope.levels, envelope.step, position),
          };
        };
        source.onended = () => {
          // Rendering finishes before the last buffered samples leave the speaker.
          const deadline = performance.now() + 1500;
          const drain = () => {
            if (done) return;
            if (outputTime(ctx) >= end || performance.now() > deadline) job.finish(true);
            else timer = setTimeout(drain, 8);
          };
          drain();
        };
        source.start(start);
        if (progress) {
          const clock = speechClock(envelope);
          ticker = setInterval(() => {
            if (ctx.state !== 'running' || done) return;
            const position = outputTime(ctx) - start;
            if (position >= 0) progress(clock(position), clock(position + captionLeadSeconds));
          }, 35);
        }
        started();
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
