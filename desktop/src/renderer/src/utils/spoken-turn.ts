// The durable transcript can arrive minutes before the sound. Keep the pet's
// playback cursor ephemeral and tied to one generation of one stream.
type Snapshot = {
  id: string;
  updatedAt: number;
  input: string;
  kind: 'voice' | 'text';
  reply: string;
  played: number;
  total: number;
  missed: boolean;
  interrupted: boolean;
};

function caption(text: string) {
  // Count original letters/numbers, never Markdown URLs or the longer spoken
  // spelling of dates and units. Keep punctuation with the preceding word.
  const starts: number[] = [];
  for (const m of text.matchAll(/\]\([^\n)]*\)|[\p{L}\p{N}]/gu)) {
    if (!m[0].startsWith(']')) starts.push(m.index!);
  }
  return { text, starts, counted: 0, shown: 0, done: false };
}

export type PlaybackProgress = (
  ratio: number,
  silent?: boolean,
  preview?: number,
) => string | undefined;

export class SpokenTurn {
  private value?: Snapshot;
  private open = false;
  private rows = new Map<number, ReturnType<typeof caption>>();
  private listeners = new Set<() => void>();
  snapshot = () => this.value;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };

  private publish(next?: Omit<Snapshot, 'updatedAt'>) {
    this.value = next && { ...next, updatedAt: Date.now() };
    this.listeners.forEach((notify) => notify());
  }

  begin(id?: string) {
    this.rows.clear();
    this.open = !!id;
    this.publish(
      id
        ? {
            id,
            input: '',
            kind: 'text',
            reply: '',
            played: 0,
            total: 0,
            missed: false,
            interrupted: false,
          }
        : undefined,
    );
  }

  receive(id: string, input: string, kind: Snapshot['kind']) {
    if (this.open && this.value?.id === id) this.publish({ ...this.value, input, kind });
  }

  retry(id: string) {
    const prev = this.value;
    if (!this.open || prev?.id !== id) return;
    this.begin(id);
    this.receive(id, prev.input, prev.kind);
  }

  add(id: string, part: number, text: string) {
    if (!this.open || this.value?.id !== id || this.rows.has(part)) return;
    const row = caption(text);
    this.rows.set(part, row);
    this.publish({ ...this.value, total: this.value.total + row.starts.length });
  }

  // Bind when enqueued. A retry may reuse both stream ID and part number.
  bind(id?: string, part?: number, text = '', from = 0, to = 1): PlaybackProgress | undefined {
    if (!id || part === undefined || !this.open || id !== this.value?.id) return;
    if (text) this.add(id, part, text);
    const row = this.rows.get(part);
    if (!row) return;
    return (ratio, silent = false, preview = ratio) => {
      const prev = this.value;
      if (!this.open || prev?.id !== id || row !== this.rows.get(part) || row.done) return;
      const length = row.starts.length;
      const done = ratio >= 1 && to === 1;
      // The meter follows the speaker. Only the text may look ahead, never
      // beyond this packet or more than three readable characters.
      const position = (r: number) => length * (from + (to - from) * Math.min(1, Math.max(0, r)));
      const counted = done
        ? length
        : Math.min(Math.max(0, length - 1), Math.floor(position(ratio)));
      const delta = Math.max(0, counted - row.counted);
      const ahead =
        preview > ratio && !silent
          ? Math.min(counted + 3, Math.floor(position(1)), Math.round(position(preview)))
          : counted;
      const shown = Math.max(row.shown, ahead);
      if (!delta && shown === row.shown && !done) return;
      const offset = (n: number) => (n === 0 ? 0 : (row.starts[n] ?? row.text.length));
      const end = done ? row.text.length : offset(shown);
      const reply = prev.reply + row.text.slice(offset(row.shown), end);
      row.counted += delta;
      row.shown = shown;
      row.done = done;
      this.publish({
        ...prev,
        reply,
        played: prev.played + (silent ? 0 : delta),
        missed: prev.missed || (silent && delta > 0),
      });
      return row.text.slice(0, end);
    };
  }

  interrupt() {
    if (!this.open || !this.value) return;
    this.open = false;
    this.rows.clear();
    this.publish({ ...this.value, interrupted: true });
  }

  finish(id?: string) {
    if (!this.open || !id || this.value?.id !== id) return;
    // If the server finished without delivering audio, retain readable text.
    for (const [part, row] of this.rows) {
      if (!row.done) this.bind(id, part)?.(1, true);
    }
    this.rows.clear();
    this.open = false;
  }
}

export const spokenTurn = new SpokenTurn();
