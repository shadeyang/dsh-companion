import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { readDialog, saveDialog, type DialogSettings } from '@/utils/pet-settings';

type Position = { x: number; y: number };

export function useDraggable({ componentId }: { componentId: string }) {
  const [initial] = useState(() => readDialog(componentId));
  const saved = useRef(initial);
  const [isVisible, show] = useState(!initial.auto && initial.visible);
  const [isDragging, setIsDragging] = useState(false);
  const positionRef = useRef<Position>({ x: 0, y: 0 });
  const elementRef = useRef<HTMLDivElement>(null);
  const finishDrag = useRef<((event?: Event) => void) | null>(null);

  // In follow mode only clicks change visibility. Keep transient state out of preferences.
  useLayoutEffect(() => {
    const ipc = window.electron?.ipcRenderer;
    const onTap = (event: Event) => {
      if (saved.current.auto) show((event as CustomEvent<boolean>).detail);
    };
    const dismiss = () => {
      if (saved.current.auto) show(false);
    };
    const changeMode = (_event: unknown, settings: DialogSettings) => {
      finishDrag.current?.();
      saved.current = settings;
      show(!settings.auto && settings.visible);
    };
    window.addEventListener('pet-dialog-click', onTap);
    ipc?.on('pet-dialog-dismiss', dismiss);
    ipc?.on('pet-dialog-mode', changeMode);
    return () => {
      window.removeEventListener('pet-dialog-click', onTap);
      ipc?.removeListener('pet-dialog-dismiss', dismiss);
      ipc?.removeListener('pet-dialog-mode', changeMode);
    };
  }, []);

  useLayoutEffect(() => {
    if (!isVisible || !saved.current.auto) return;
    const ipc = window.electron?.ipcRenderer;
    ipc?.send('pet-dialog-active', true);
    return () => { ipc?.send('pet-dialog-active', false); };
  }, [isVisible]);

  // Commit user choices immediately, including when the next action is Quit.
  const setIsVisible = useCallback(
    (visible: boolean) => {
      finishDrag.current?.();
      if (saved.current.auto) {
        show(visible);
        return;
      }
      saved.current = { visible, position: saved.current.position };
      saveDialog(componentId, saved.current);
      show(visible);
    },
    [componentId],
  );

  const place = useCallback((wanted: Position, snap = false) => {
    const el = elementRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const { x, y } = positionRef.current;
    const fit = (value: number, min: number, max: number) => {
      if (snap && value <= min + 16) return min;
      if (snap && value >= max - 16) return max;
      return Math.max(min, Math.min(value, max));
    };
    const next = {
      x: Math.round(
        fit(wanted.x, x + 8 - rect.left, x + innerWidth - 8 - rect.right),
      ),
      y: Math.round(
        fit(wanted.y, y + 8 - rect.top, y + innerHeight - 8 - rect.bottom),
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
    const restore = () => {
      if (finishDrag.current) return;
      const p = saved.current.position;
      place(
        p ? { x: (p.x * innerWidth) / p.width, y: (p.y * innerHeight) / p.height } : { x: 0, y: 0 },
      );
    };
    const changeDisplay = (event: Event) => {
      finishDrag.current?.(event);
      saved.current = readDialog(componentId);
      if (!saved.current.auto) show(saved.current.visible);
      restore();
    };
    window.addEventListener('pet-desktop', changeDisplay);
    if (!el || !isVisible) return () => window.removeEventListener('pet-desktop', changeDisplay);
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(el);
    window.addEventListener('resize', restore);
    return () => {
      window.removeEventListener('pet-desktop', changeDisplay);
      (window.api as any)?.updateComponentHover(componentId, false);
      observer.disconnect();
      window.removeEventListener('resize', restore);
      finishDrag.current?.();
    };
  }, [isVisible, place, componentId]);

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
    const finish = (event?: Event) => {
      finishDrag.current = null;
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('mouseup', finish, true);
      window.removeEventListener('blur', finish);
      window.removeEventListener('pagehide', finish);
      if (moved && event?.type !== 'pet-desktop') {
        place(positionRef.current, true);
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
