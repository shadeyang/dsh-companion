// One clock per spoken turn, across synthesis requests. Only the newest
// reaction can take over. A stopped audio stream never schedules a change.
export class ExpressionPacer {
  private stream?: string;
  private since = -Infinity;
  private shown?: number | string;
  private pending?: number | string;

  update(stream: string | undefined, now: number, candidate?: number | string) {
    if (stream === undefined) return candidate;
    if (stream !== this.stream) {
      this.stream = stream;
      this.since = -Infinity;
      this.shown = undefined;
      this.pending = undefined;
    }
    if (candidate !== undefined) this.pending = candidate === this.shown ? undefined : candidate;
    if (this.pending === undefined || now - this.since < 1800) return;
    this.since = now;
    this.shown = this.pending;
    this.pending = undefined;
    return this.shown;
  }
}
