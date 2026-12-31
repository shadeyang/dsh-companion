import { join } from 'node:path';

type Listener = (event: 'open' | 'message' | 'close' | 'error', text?: string) => void;

// Keep loopback traffic out of Chromium's network session across macOS sleep.
// Use the same ws package as the local service, including in the signed app.
export function openCompanionSocket(notify: Listener) {
  const Socket: typeof WebSocket = require(__dirname.includes('/app.asar/')
    ? join(__dirname, '../../../companion/node_modules/ws')
    : 'ws');
  const socket = new Socket('ws://127.0.0.1:12493/client-ws?resume=1', 'dsh.' + process.env.COMPANION_KEY);
  const dispose = () => {
    socket.onopen = socket.onmessage = socket.onclose = null;
    // Closing during the handshake can still emit an error in ws.
    socket.onerror = () => {};
    socket.close();
  };
  window.addEventListener('pagehide', dispose, { once: true });
  socket.onopen = () => notify('open');
  socket.onmessage = ({ data }) => {
    if (typeof data === 'string') notify('message', data);
  };
  socket.onerror = () => notify('error');
  socket.onclose = () => {
    window.removeEventListener('pagehide', dispose);
    notify('close');
  };
  return {
    send(text: string) {
      if (typeof text !== 'string' || socket.readyState !== Socket.OPEN) throw new Error('Connection unavailable');
      socket.send(text);
    },
    close: () => socket.close(),
  };
}
