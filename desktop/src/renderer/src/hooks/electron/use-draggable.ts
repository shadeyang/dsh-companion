import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { readDialog, saveDialog } from '@/utils/pet-settings';

type Position = { x: number; y: number };

export function useDraggable({ componentId }: { componentId: string }) {
  const [initial] = useState(() => readDialog(componentId));
  const saved = useRef(initial);
  const [isVisible, show] = useState(initial.visible);
  const [isDragging, setIsDragging] = useState(false);
  const positionRef = useRef<Position>({ x: 0, y: 0 });
  const elementRef = useRef<HTMLDivElement>(null);
  const finishDrag = useRef<(() => void) | null>(null);

  // Commit user choices immediately, including when the next action is Quit.
  const setIsVisible = useCallback(
    (visible: boolean) => {
      finishDrag.current?.();
      saved.current = { ...saved.current, visible };
      saveDialog(componentId, saved.current);
      show(visible);
    },
    [componentId],
  );

  const place = useCallback((wanted: Position) => {
    const el = elementRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const { x, y } = positionRef.current;
    const next = {
      x: Math.round(
        Math.max(x + 8 - rect.left, Math.min(wanted.x, x + innerWidth - 8 - rect.right)),
      ),
      y: Math.round(
        Math.max(y + 8 - rect.top, Math.min(wanted.y, y + innerHeight - 8 - rect.bottom)),
      ),
    };
    positionRef.current = next;
    el.style.transform = 'translateX(-50%) translate(' + next.x + 'px, ' + next.y + 'px)';
  }, []);

  useLayoutEffect(() => {
    // Also migrate installations which only have browser storage.
    saveDialog(componentId, saved.current);
  }, [componentId]);

  useLayoutEffect(() => {
    const el = elementRef.current;
    if (!el || !isVisible) return;
    const restore = () => {
      if (finishDrag.current) return;
      const p = saved.current.position;
      place(
        p ? { x: (p.x * innerWidth) / p.width, y: (p.y * innerHeight) / p.height } : { x: 0, y: 0 },
      );
    };
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(el);
    window.addEventListener('resize', restore);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', restore);
      finishDrag.current?.();
    };
  }, [isVisible, place]);

  const hover = (value: boolean) => (window.api as any)?.updateComponentHover(componentId, value);
  const handleMouseDown = (e: React.MouseEvent) => {
    if (
      e.button !== 0 ||
      finishDrag.current ||
      (e.target as Element).closest(
        'button, textarea, input, select, label, a, [data-companion-prompt], [data-companion-reply]',
      )
    )
      return;
    const start = { x: e.clientX - positionRef.current.x, y: e.clientY - positionRef.current.y };
    let moved = false;
    const move = (event: MouseEvent) => {
      if (!elementRef.current) return;
      moved = true;
      place({ x: event.clientX - start.x, y: event.clientY - start.y });
    };
    const finish = () => {
      finishDrag.current = null;
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('mouseup', finish, true);
      window.removeEventListener('blur', finish);
      window.removeEventListener('pagehide', finish);
      if (moved) {
        saved.current.position = { ...positionRef.current, width: innerWidth, height: innerHeight };
        saveDialog(componentId, saved.current);
      }
      setIsDragging(false);
      if (!elementRef.current?.matches(':hover')) hover(false);
    };
    finishDrag.current = finish;
    setIsDragging(true);
    document.addEventListener('mousemove', move, true);
    document.addEventListener('mouseup', finish, true);
    window.addEventListener('blur', finish);
    window.addEventListener('pagehide', finish);
  };

  return {
    elementRef,
    positionRef,
    isDragging,
    isVisible,
    setIsVisible,
    handleMouseDown,
    handleMouseEnter: () => hover(true),
    handleMouseLeave: () => {
      if (!finishDrag.current) hover(false);
    },
  };
}
