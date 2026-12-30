'use client';

import { createContext, useContext, useState, useCallback, ReactNode } from 'react';

interface Position {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Live2DPositionContextType {
  live2dPosition: Position | null;
  setLive2DPosition: (position: Position) => void;
}

const Live2DPositionContext = createContext<Live2DPositionContextType | null>(null);

export function Live2DPositionProvider({ children }: { children: ReactNode }) {
  const [live2dPosition, setLive2dPositionState] = useState<Position | null>(null);

  const setLive2DPosition = useCallback((position: Position) => {
    setLive2dPositionState((prev) =>
      prev && prev.x === position.x && prev.y === position.y &&
      prev.width === position.width && prev.height === position.height ? prev : position,
    );
  }, []);

  return (
    <Live2DPositionContext.Provider value={{ live2dPosition, setLive2DPosition }}>
      {children}
    </Live2DPositionContext.Provider>
  );
}

export function useLive2DPosition() {
  const context = useContext(Live2DPositionContext);
  if (!context) {
    throw new Error('useLive2DPosition must be used within Live2DPositionProvider');
  }
  return context;
}
