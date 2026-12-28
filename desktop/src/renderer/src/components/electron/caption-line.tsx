import { useLayoutEffect, useMemo, useRef } from 'react';
import { captionTrack, captionShift } from '@/utils/caption-track';
import { spokenTurn, type PlayingSentence } from '@/utils/spoken-turn';

// Without a playback clock, move at a reading pace. Observe the strip so
// streamed chunks extend the destination without restarting the scroll.
function scrollText(frame: HTMLElement, content: HTMLElement) {
  let position = 0;
  let limit = 0;
  let manual = false;
  let animation = 0;
  let last = 0;
  const speed = parseFloat(getComputedStyle(frame).fontSize) * 5;
  const tick = (now: number) => {
    if (now > last) {
      position = Math.min(limit, position + (speed * Math.min(now - last, 100)) / 1000);
      frame.scrollLeft = position;
      last = now;
    }
    animation = position < limit ? requestAnimationFrame(tick) : 0;
  };
  const resize = () => {
    limit = Math.max(0, frame.scrollWidth - frame.clientWidth);
    position = Math.min(position, limit);
    if (!limit) manual = false;
    if (!manual && !animation && position < limit) {
      last = performance.now() + (position ? 0 : 900);
      animation = requestAnimationFrame(tick);
    }
  };
  const wheel = (event: WheelEvent) => {
    if (!limit || event.ctrlKey) return;
    const { deltaX, deltaY, deltaMode } = event;
    const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
    if (!delta) return;
    event.preventDefault();
    cancelAnimationFrame(animation);
    animation = 0;
    const unit = deltaMode === 1 ? frame.clientHeight : deltaMode === 2 ? frame.clientWidth : 1;
    position = Math.max(0, Math.min(limit, position + delta * unit));
    frame.scrollLeft = position;
    manual = position < limit;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(frame);
  observer.observe(content);
  frame.addEventListener('wheel', wheel, { passive: false });
  return () => {
    observer.disconnect();
    frame.removeEventListener('wheel', wheel);
    cancelAnimationFrame(animation);
  };
}

export function CaptionLine({
  text,
  sentence,
  onScroll,
}: {
  text: string;
  sentence?: PlayingSentence;
  onScroll: () => void;
}) {
  const line = useRef<HTMLSpanElement>(null);
  const strip = useRef<HTMLSpanElement>(null);
  const track = useMemo(() => captionTrack(text), [text]);
  const textOnly = !sentence;

  useLayoutEffect(() => {
    if (textOnly) return scrollText(line.current!, strip.current!);
  }, [textOnly]);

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
    <span
      ref={line}
      className="pet-caption-line"
      data-caption-line=""
      data-text-only={textOnly || undefined}
      onScroll={textOnly ? onScroll : undefined}
    >
      <span ref={strip} className="pet-caption-strip">
        {track.text}
      </span>
    </span>
  );
}
