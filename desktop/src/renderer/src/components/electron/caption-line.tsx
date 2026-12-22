import { useLayoutEffect, useMemo, useRef } from 'react';
import { captionTrack, captionShift } from '@/utils/caption-track';
import { spokenTurn, type PlayingSentence } from '@/utils/spoken-turn';

export function CaptionLine({ text, sentence }: { text: string; sentence?: PlayingSentence }) {
  const line = useRef<HTMLSpanElement>(null);
  const strip = useRef<HTMLSpanElement>(null);
  const track = useMemo(() => captionTrack(text), [text]);

  useLayoutEffect(() => {
    const frame = line.current!,
      content = strip.current!;
    const node = content.firstChild;
    if (!node || !sentence) return;
    // Measure the two adjacent glyph positions just once per character.
    // The audio clock interpolates between them without forcing a layout per tick.
    const range = document.createRange();
    range.setStart(node, 0);
    const prefix = (offset: number) => {
      range.setEnd(node, track.offsets[offset] ?? track.text.length);
      return range.getBoundingClientRect().width;
    };
    let unsubscribe: (() => void) | undefined;
    const measure = (smooth: boolean) => {
      unsubscribe?.();
      const width = frame.clientWidth;
      const total = content.getBoundingClientRect().width;
      const overflow = total > width;
      const from = overflow ? prefix(sentence.cursor) : 0;
      const to = overflow ? prefix(sentence.next) : 0;
      const move = (fraction: number, animate: boolean) => {
        const x = captionShift(width, total, from + (to - from) * fraction);
        content.style.transition = animate ? 'transform 65ms linear' : 'none';
        content.style.transform = 'translate3d(' + -x + 'px,0,0)';
      };
      move(0, smooth && overflow);
      if (overflow && to > from) {
        unsubscribe = spokenTurn.followCaption((current, fraction) => {
          if (current === sentence) move(fraction, true);
        });
      }
    };
    measure(!!content.style.transform);
    let width = frame.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== frame.clientWidth) {
        width = frame.clientWidth;
        measure(false);
      }
    });
    observer.observe(frame);
    return () => {
      observer.disconnect();
      unsubscribe?.();
    };
  }, [track, sentence]);
  return (
    <span ref={line} className="pet-caption-line" data-caption-line="">
      <span ref={strip} className="pet-caption-strip">
        {track.text}
      </span>
    </span>
  );
}
