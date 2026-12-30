import { useCallback } from 'react';
import { useWebSocket } from '@/context/websocket-context';

export function useSwitchCharacter() {
  const { sendMessage } = useWebSocket();
  const switchCharacter = useCallback((fileName: string) => {
    // Keep rendering the current turn until the server applies the latest choice.
    sendMessage({ type: 'switch-config', file: fileName });
  }, [sendMessage]);

  return { switchCharacter };
}
