import type { ModelState, ModelRoute } from '../../../preload/chat-models';

type Connection = Pick<WebSocket, 'readyState' | 'send'>;
type Receipt = 'accepted' | 'invalid' | 'model-changed';
type Result = Receipt | 'changed' | 'pending' | 'offline' | 'model-busy' | 'unavailable' | 'unknown';

// A receipt confirms queue admission only. Never carry a pending send across connections.
export class TextSubmission {
  private submitting = false;
  private pending?: { socket: Connection; id: string; finish: (status: Result) => void };

  constructor(
    private socket: () => Connection | null,
    private models: () => Promise<ModelState>,
    private receipt?: (id: string, accepted: boolean, person: string) => void,
  ) {}

  receive(socket: Connection, id: string, status: string) {
    const pending = this.pending;
    if (!pending || pending.socket !== socket || pending.id !== id) return;
    if (status === 'accepted' || status === 'invalid' || status === 'model-changed') {
      pending.finish(status);
    }
  }

  disconnected(socket: Connection) {
    if (this.pending?.socket === socket) this.pending.finish('unknown');
  }

  async submit(draft: string, person: string, current = () => true,
    followup?: { uid: string; id: string; text: string; at: number },
    matches?: (route: ModelRoute) => boolean): Promise<Result> {
    if (this.submitting) return 'pending';
    const text = draft.trim();
    if (!text || draft.length > 4096) return 'invalid';
    const socket = this.socket();
    if (socket?.readyState !== WebSocket.OPEN) return 'offline';
    this.submitting = true;
    try {
      const { selected, models, busy, error } = await this.models();
      if (busy) return 'model-busy';
      if (error || !selected || !models.some(
        (m) => m.provider === selected.provider && m.model === selected.model,
      )) return 'unavailable';
      if (this.socket() !== socket || socket.readyState !== WebSocket.OPEN) return 'offline';

      if (matches && !matches(selected)) return 'model-changed';
      if (!current()) return 'changed';
      const id = crypto.randomUUID();
      return await new Promise<Result>((resolve) => {
        const finish = (status: Result) => {
          clearTimeout(timer);
          this.pending = undefined;
          resolve(status);
          if (status === 'accepted' || status === 'unknown')
            this.receipt?.(id, status === 'accepted', person);
        };
        const timer = setTimeout(() => finish('unknown'), 5000);
        this.pending = { socket, id, finish };
        try {
          socket.send(JSON.stringify({
            type: 'text-input', request_id: id, selection: selected, person, text, followup,
          }));
        } catch {
          finish('offline');
        }
      });
    } catch {
      return 'unavailable';
    } finally {
      this.submitting = false;
    }
  }
}
