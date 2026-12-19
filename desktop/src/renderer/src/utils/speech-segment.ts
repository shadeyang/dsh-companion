// Silero v5 emits 512 samples per frame at 16 kHz. Count actual speech,
// excluding the pre-roll, playback echo and silence at the end of the clip.
export class SpeechSegment {
  private samples = 0;
  private strong = 0;
  private span = 0;
  private gap = 0;
  private run = 0;
  private longest = 0;
  private echo = false;
  private detected = false;

  frame(confidence: number, threshold: number, frame: Float32Array, echo: boolean) {
    if (echo) {
      this.echo = true;
      frame.fill(0);
    }
    const candidate = !echo && Number.isFinite(confidence) && confidence >= threshold;
    if (candidate) this.detected = true;
    let power = 0;
    if (candidate) for (const value of frame) power += value * value;
    if (!candidate || power < frame.length * 0.000009) {
      if (this.samples) this.gap += frame.length;
      this.run = 0;
      return;
    }
    this.span += frame.length + this.gap;
    this.gap = 0;
    this.samples += frame.length;
    this.run += frame.length;
    this.longest = Math.max(this.longest, this.run);
    if (confidence >= 0.7) this.strong += frame.length;
  }

  result(): 'echo' | 'short' | 'unclear' | 'speech' {
    if (!this.samples && this.echo && !this.detected) return 'echo';
    if (this.samples && this.samples < 4000) return 'short';
    if (this.strong < 1536 || this.longest < 2048 || this.samples < this.span * 0.35)
      return 'unclear';
    return 'speech';
  }
}
