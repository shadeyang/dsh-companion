/* eslint-disable no-shadow */
/* eslint-disable no-underscore-dangle */
/* eslint-disable @typescript-eslint/ban-ts-comment */
import { presence } from '@/utils/live2d-presence';
import { memo, useRef, useEffect } from "react";
import { useLive2DConfig } from "@/context/live2d-config-context";
import { useIpcHandlers } from "@/hooks/utils/use-ipc-handlers";
import { useInterrupt } from "@/hooks/utils/use-interrupt";
import { useAudioTask } from "@/hooks/utils/use-audio-task";
import { useLive2DModel } from "@/hooks/canvas/use-live2d-model";
import { useLive2DResize } from "@/hooks/canvas/use-live2d-resize";
import { useAiState, AiStateEnum } from "@/context/ai-state-context";
import { useLive2DExpression } from "@/hooks/canvas/use-live2d-expression";
import { useForceIgnoreMouse } from "@/hooks/utils/use-force-ignore-mouse";
import { useMode } from "@/context/mode-context";
import { useLive2DPosition } from "@/context/live2d-position-context";

interface Live2DProps {
  showSidebar?: boolean;
}

export const Live2D = memo(
  ({ showSidebar }: Live2DProps): JSX.Element => {
    useEffect(() => {
      const wake = () => presence.wake();
      const input = (event: Event) => {
        if (event.target instanceof HTMLTextAreaElement) presence.input();
      };
      document.addEventListener('input', input, true);
      document.addEventListener('keydown', wake);
      document.addEventListener('pointerdown', wake);
      return () => {
        document.removeEventListener('input', input, true);
        document.removeEventListener('keydown', wake);
        document.removeEventListener('pointerdown', wake);
      };
    }, []);

    const { forceIgnoreMouse } = useForceIgnoreMouse();
    const { modelInfo } = useLive2DConfig();
    const { mode } = useMode();
    const internalContainerRef = useRef<HTMLDivElement>(null);
    const { aiState } = useAiState();
    const { resetExpression } = useLive2DExpression();
    const { setLive2DPosition } = useLive2DPosition();
    const isPet = mode === 'pet';
    // Get canvasRef from useLive2DResize
    const { canvasRef } = useLive2DResize({
      containerRef: internalContainerRef,
      modelInfo,
      showSidebar,
    });

    // Pass canvasRef to useLive2DModel
    const { isDragging, handlers } = useLive2DModel({
      modelInfo,
      canvasRef,
    });

    // Update Live2D position for bubble toast - use container position
    useEffect(() => {
      const updatePosition = () => {
        // Try live2d container
        const container = document.getElementById('live2d') || internalContainerRef.current;
        if (container) {
          const rect = container.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            setLive2DPosition({
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height,
            });
          }
        } else {
          // Fallback to canvas
          const canvas = canvasRef.current || document.getElementById('canvas') as HTMLCanvasElement | null;
          if (canvas) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              setLive2DPosition({
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height,
              });
            }
          }
        }
      };

      // Update after mount and periodically
      const timer = setTimeout(updatePosition, 1000);
      const interval = setInterval(updatePosition, 2000);

      // Update on resize
      window.addEventListener('resize', updatePosition);

      return () => {
        clearTimeout(timer);
        clearInterval(interval);
        window.removeEventListener('resize', updatePosition);
      };
    }, [canvasRef, internalContainerRef, setLive2DPosition]);

    // Setup hooks
    useIpcHandlers();
    useInterrupt();
    useAudioTask();

    // Reset expression to default when AI state becomes idle
    useEffect(() => {
      if (aiState !== AiStateEnum.IDLE && aiState !== AiStateEnum.INTERRUPTED) return;
      const timer = setTimeout(() => {
        const adapter = (window as any).getLAppAdapter?.();
        if (adapter) resetExpression(adapter, modelInfo);
      }, aiState === AiStateEnum.IDLE ? 1200 : 0);
      return () => clearTimeout(timer);
    }, [aiState, modelInfo, resetExpression]);

    // Expose setExpression for console testing
    // useEffect(() => {
    //   const testSetExpression = (expressionValue: string | number) => {
    //     const lappAdapter = (window as any).getLAppAdapter?.();
    //     if (lappAdapter) {
    //       setExpression(expressionValue, lappAdapter, `[Console Test] Set expression to: ${expressionValue}`);
    //     } else {
    //       console.error('[Console Test] LAppAdapter not found.');
    //     }
    //   };

    //   // Expose the function to the window object
    //   (window as any).testSetExpression = testSetExpression;
    //   console.log('[Debug] testSetExpression function exposed to window.');

    //   // Cleanup function to remove the function from window when the component unmounts
    //   return () => {
    //     delete (window as any).testSetExpression;
    //     console.log('[Debug] testSetExpression function removed from window.');
    //   };
    // }, [setExpression]);

    const handlePointerDown = (e: React.PointerEvent) => {
      handlers.onMouseDown(e);
    };

    const handleContextMenu = (e: React.MouseEvent) => {
      e.preventDefault();
      console.log(
        "[ContextMenu] Right-click detected, requesting menu...",
      );
      window.api?.showContextMenu?.();
    };

    return (
      <div
        ref={internalContainerRef}
        id="live2d-internal-wrapper"
        style={{
          width: "100%",
          height: "100%",
          pointerEvents: isPet && forceIgnoreMouse ? "none" : "auto",
          overflow: "hidden",
          position: "relative",
          cursor: isDragging ? "grabbing" : "default",
          // Ensure Live2D area is never part of the drag region
          // @ts-ignore - WebkitAppRegion is not in React.CSSProperties but works at runtime
          WebkitAppRegion: "no-drag",
        } as React.CSSProperties}
        onPointerDown={handlePointerDown}
        onContextMenu={handleContextMenu}
        {...handlers}
      >
        <canvas
          id="canvas"
          ref={canvasRef}
          style={{
            width: "100%",
            height: "100%",
            pointerEvents: isPet && forceIgnoreMouse ? "none" : "auto",
            display: "block",
            cursor: isDragging ? "grabbing" : "default",
            backgroundColor: "transparent",
          }}
        />
      </div>
    );
  },
);

Live2D.displayName = "Live2D";

export { useInterrupt, useAudioTask };
