// Keep an offset map between the raw caption and its single visible line.
// Audio cursors refer to UTF-16 offsets in the original text, including links.
export function captionTrack(raw: string) {
  const masked = raw.replace(/\]\([^\n)]*\)|^#{1,6} |\*\*|__|[\x60\[\]]/gmu, (part) =>
    '\0'.repeat(part.length),
  );
  let text = '';
  const offsets = new Uint32Array(raw.length + 1);
  let space = false;
  for (let i = 0; i < masked.length; i++) {
    offsets[i] = text.length;
    const char = masked[i];
    if (char === '\0') continue;
    if (/\s/u.test(char)) {
      space = !!text.length;
      continue;
    }
    if (space) {
      text += ' ';
      space = false;
    }
    offsets[i] = text.length;
    text += char;
  }
  offsets[raw.length] = text.length;
  return { text, offsets };
}

// Leave some context after the spoken word. Never move a short line, or
// slide the end of the sentence past the right edge.
export function captionShift(viewport: number, total: number, spoken: number) {
  if (viewport <= 0 || total <= viewport) return 0;
  return Math.min(total - viewport, Math.max(0, spoken - viewport * 0.7));
}
