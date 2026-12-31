type Request = {
  op: 'authorize' | 'save';
  uid: string;
  grant?: number;
  index?: number;
  privateList?: boolean;
  at?: number;
  zone?: string;
  text?: string;
};

type Target = { id: string; sourceID: string; account: string; name: string; local: boolean };
type Result = { status: string; lists?: Target[] };

export class ReminderConfirmation {
  private grant?: { uid: string; id: number; lists: Target[] };
  private busy = false;
  private generation = 0;

  constructor(
    private readonly owner: (uid: string) => Promise<boolean>,
    private readonly invoke: (request: object) => Promise<Result>,
  ) {}

  reset() {
    this.grant = undefined;
    this.generation++;
  }

  async handle(request: Request) {
    if (!request?.uid || this.busy) return { status: 'invalid' };
    const { op, uid, text, at, zone, index } = request;
    const grant = this.grant;
    this.reset();
    const version = this.generation;
    this.busy = true;
    let submitted = false;
    try {
      if (!(await this.owner(uid)) || version !== this.generation) return { status: 'owner' };
      if (op === 'authorize') {
        const { status, lists } = await this.invoke({ op });
        if (version !== this.generation) return { status: 'owner' };
        if (status !== 'ready' || !lists?.length)
          return { status: status === 'denied' ? 'denied' : 'missing' };
        this.grant = { uid, id: version, lists };
        return {
          status: 'ready',
          grant: version,
          lists: lists.map(({ account, name, local }) => ({ account, name, local })),
        };
      }
      const target = grant?.lists[index];
      if (
        op !== 'save' ||
        grant?.uid !== uid ||
        grant.id !== request.grant ||
        !Number.isInteger(index) ||
        !target ||
        (!target.local && request.privateList !== true) ||
        typeof text !== 'string' ||
        !text.trim() ||
        text.length > 256 ||
        !Number.isSafeInteger(at) ||
        !at ||
        at % 60000 !== 0 ||
        at <= Date.now() ||
        zone !== Intl.DateTimeFormat().resolvedOptions().timeZone
      )
        return { status: 'invalid' };
      submitted = true;
      const { status } = await this.invoke({ op, target, text: text.trim(), at, zone });
      return {
        status: ['saved', 'invalid', 'failed', 'missing', 'denied'].includes(status)
          ? status
          : 'unknown',
      };
    } catch {
      return { status: submitted ? 'unknown' : 'unavailable' };
    } finally {
      this.busy = false;
    }
  }
}
