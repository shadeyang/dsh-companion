/// <reference lib="es2022.intl" />

export type PlayingSentence = {
  part: number;
  start: number;
  text: string;
  cursor: number;
  next: number;
};

const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'sentence' });

// TTS may join neighbouring sentences to keep the voice continuous. Split the
// display only, retaining UTF-16 offsets into the original caption for playback.
export function captionSentences(text: string) {
  const masked = text.replace(/\]\([^\n)]*\)|\x60[^\x60\n]*\x60|[；;]/gu, (s) =>
    s.length === 1 ? '。' : 'x'.repeat(s.length),
  );
  const starts = [0];
  for (const { index, segment } of segmenter.segment(masked)) {
    if (index && /[\p{L}\p{N}]/u.test(segment)) starts.push(index);
  }
  return starts.map((start, i) => ({ start, text: text.slice(start, starts[i + 1]) }));
}

// The durable transcript can arrive minutes before the sound. Keep the pet's
// playback cursor ephemeral and tied to one generation of one stream.
type Snapshot = {
  id: string;
  updatedAt: number;
  captionAt: number;
  input: string;
  kind: 'voice' | 'text';
  reply: string;
  reading?: 'text' | 'stopped';
  subtitle?: PlayingSentence;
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
  return {
    text,
    starts,
    sentences: captionSentences(text),
    sentence: 0,
    counted: 0,
    shown: 0,
    done: false,
  };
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

  // Sub-character movement only affects the overflowing line. Avoid updating
  // every React subscriber at audio-clock frequency.
  private motion = new Set<(line: PlayingSentence, fraction: number) => void>();
  followCaption(notify: (line: PlayingSentence, fraction: number) => void) {
    this.motion.add(notify);
    return () => {
      this.motion.delete(notify);
    };
  }

  private publish(next?: Omit<Snapshot, 'updatedAt' | 'captionAt'>) {
    const now = Date.now();
    const prev = this.value;
    const changed =
      !prev ||
      !next ||
      prev.id !== next.id ||
      prev.input !== next.input ||
      prev.subtitle !== next.subtitle ||
      (!!next.reading && prev.reply !== next.reply);
    this.value = next && { ...next, updatedAt: now, captionAt: changed ? now : prev.captionAt };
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
    this.publish({
      ...this.value,
      total: this.value.total + row.starts.length,
      reply: this.value.reading ? this.value.reply + text : this.value.reply,
    });
  }

  showText(id: string, reading: 'text' | 'stopped') {
    if (!this.open || this.value?.id !== id) return;
    this.publish({
      ...this.value, reading, subtitle: undefined,
      reply: Array.from(this.rows.values(), (row) => row.text).join(''),
    });
  }

  // Bind when enqueued. A retry may reuse both stream ID and part number.
  bind(id?: string, part?: number, text = '', from = 0, to = 1): PlaybackProgress | undefined {
    if (!id || part === undefined || !this.open || id !== this.value?.id) return;
    if (text) this.add(id, part, text);
    const row = this.rows.get(part);
    if (!row) return;
    return (ratio, silent = false, preview = ratio) => {
      const prev = this.value;
      if (!this.open || prev?.id !== id || prev.reading || row !== this.rows.get(part) || row.done) return;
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
      const active = prev.subtitle?.part === part;
      if (!delta && !done && active && !silent) {
        const fraction = Math.max(0, Math.min(1, position(ratio) - row.counted));
        this.motion.forEach((notify) => notify(prev.subtitle!, fraction));
      }
      if (!delta && shown === row.shown && !done && active) return;
      const offset = (n: number) => (n === 0 ? 0 : (row.starts[n] ?? row.text.length));
      const end = done ? row.text.length : offset(shown);
      const reply = prev.reply + row.text.slice(offset(row.shown), end);
      row.counted += delta;
      row.shown = shown;
      row.done = done;
      // A packet boundary need not be a sentence boundary. Only audible
      // progress selects the sentence, never a queued part or the text preview.
      let subtitle = prev.subtitle;
      if (row.text.trim() && (!active || delta || done)) {
        const offset = row.starts[row.counted] ?? row.text.length;
        while (row.sentences[row.sentence + 1]?.start <= offset) row.sentence++;
        const { start, text } = row.sentences[row.sentence];
        const cursor = offset - start;
        const next = Math.min(
          text.length,
          (row.starts[row.counted + 1] ?? row.text.length) - start,
        );
        subtitle = { part, start, text, cursor, next };
      }
      this.publish({
        ...prev,
        reply,
        subtitle,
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
      if (!this.value.reading && !row.done) this.bind(id, part)?.(1, true);
    }
    this.rows.clear();
    this.open = false;
  }
}

export const spokenTurn = new SpokenTurn();
