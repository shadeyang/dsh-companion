import { onSpeakerChange, typedSpeaker } from '@/components/ui/speaker-picker';
import { needsReview, taskHistory, type Summary, type Task } from '@/utils/task-history';

type Connection = Pick<WebSocket, 'readyState' | 'send'>;
type Status = {
  query: number;
  history_uid: string;
  speaker?: string;
  tasks: Summary[];
};

// A new connection, history selection or identity invalidates all earlier replies.
class TaskReview {
  private socket?: Connection;
  private uid?: string;
  private speaker?: string;
  private query = 0;
  private previous = '';
  private scoped = false;
  private unconfirmed: Task[] = [];
  private waiting = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    taskHistory.subscribe(() => this.attention());
    onSpeakerChange((next, prev) => {
      if (next.choice !== prev.choice ||
        (next.choice === 'auto' && next.lastVoice !== prev.lastVoice)) {
        this.unconfirmed = [];
        this.reset();
        taskHistory.clear();
      }
      this.refresh();
    });
  }

  private attention() {
    const state = {
      uid: this.uid, speaker: this.speaker,
      unread: taskHistory.snapshot().some((task) => needsReview(task) && !task.seen),
    };
    const key = JSON.stringify(state);
    if (key === this.previous) return;
    this.previous = key;
    window.electron?.ipcRenderer?.send('task-attention', state);
  }

  private reset() {
    this.query++;
    this.speaker = undefined;
    this.waiting.forEach(clearTimeout);
    this.waiting.clear();
    this.attention();
  }

  connect(socket: Connection) {
    this.socket = socket;
  }

  disconnect(socket: Connection) {
    if (this.socket !== socket) return;
    this.socket = undefined;
    this.scoped = false;
    this.query++;
    for (const id of this.waiting.keys()) this.received(id);
    // Empty conversations get a fresh UID on reconnect. Carry only local receipt
    // placeholders until the new service confirms the owner's identity.
    if (this.speaker === 'owner' || typedSpeaker() === 'owner') {
      const pending = taskHistory.snapshot().filter(task => task.id === task.requestId);
      if (pending.length) this.unconfirmed = pending;
    }
    this.reset();
  }

  scope(uid: string) {
    this.scoped = true;
    if (this.uid !== uid) {
      this.uid = uid;
      this.reset();
    }
    this.refresh();
  }

  private received(id: string) {
    this.started(id);
    taskHistory.receipt(id, true);
    this.refresh();
  }

  started(id: string) {
    clearTimeout(this.waiting.get(id));
    this.waiting.delete(id);
  }

  receipt(id: string, accepted: boolean, person: string) {
    if (typedSpeaker() !== person) return;
    if (accepted) {
      // Give the matching start frame time to arrive without flashing an alert.
      this.waiting.set(id, setTimeout(() => this.received(id), 5000));
    } else {
      taskHistory.receipt(id, false);
      this.refresh();
    }
  }

  refresh(markSeen = false) {
    const reviewed = markSeen ? taskHistory.reviewed() : undefined;
    if (!this.scoped || !this.uid || this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({
      type: 'task-status', query: ++this.query, person: typedSpeaker(),
      history_uid: this.uid, reviewed,
    }));
  }

  receive(status: Status) {
    if (status.query !== this.query || status.history_uid !== this.uid) return;
    this.speaker = status.speaker;
    const unconfirmed = this.unconfirmed;
    this.unconfirmed = [];
    if (status.speaker === 'owner') taskHistory.restore(status.tasks, unconfirmed);
    else if (!status.speaker) taskHistory.clear();
    this.attention();
    return true;
  }
}

export const taskReview = new TaskReview();
