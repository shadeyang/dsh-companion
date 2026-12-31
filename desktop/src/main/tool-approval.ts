import { app } from 'electron';
import { showPrompt } from './prompt';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { chmodSync, realpathSync, existsSync, lstatSync, unlinkSync, writeFileSync } from 'node:fs';

const labels = new Map([
  ['bash', '执行终端命令'],
  ['read', '读取文件'],
  ['write', '写入文件（可能覆盖原内容）'],
  ['edit', '修改文件'],
]);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
type Operation = {
  tool: string;
  cwd: string;
  args: Record<string, unknown>;
  session: string;
  nonce: string;
  preset?: string;
  speakerId?: string;
  speakerScope?: 'owner' | 'registered' | 'guest';
};

const levels = new Map([
  ['read-only', 'Read Only'],
  ['workspace-write', 'Workspace Write'],
  ['danger-full-access', 'Full Access'],
]);
const sessionOption = '当前会话允许';
const choices = (eligible: boolean) =>
  eligible ? ['拒绝', '仅允许这一次', sessionOption] : ['拒绝', '仅允许这一次'];

// Scope is supplied by the authenticated, admitted pet turn, never by the renderer.
// Only the requested level is reusable. Do not infer a wider level from free text.
function grantScope(op: Operation, reason?: string) {
  const { preset, speakerId, speakerScope, tool, args } = op;
  if (
    !preset ||
    !levels.has(preset) ||
    !speakerId ||
    !speakerScope ||
    !(speakerScope === 'owner'
      ? speakerId === 'owner'
      : speakerScope === 'guest'
        ? speakerId === 'unknown'
        : speakerScope === 'registered' && uuid.test(speakerId)) ||
    (!labels.has(tool) && tool !== 'cua_run_code') ||
    args.run_in_background ||
    args.host ||
    (tool === 'bash' && (typeof args.command !== 'string' || !args.command.trim()))
  )
    return null;
  const requested = args.sandbox_permissions === undefined ? preset : args.sandbox_permissions;
  if (typeof requested !== 'string' || !levels.has(requested)) return null;
  if (
    reason?.startsWith('escalate sandbox to ') &&
    !reason.startsWith('escalate sandbox to ' + requested + ':')
  )
    return null;
  if (reason?.includes('danger-full-access') && requested !== 'danger-full-access') return null;
  const action =
    tool === 'bash'
      ? '所有终端命令'
      : tool === 'cua_run_code'
        ? '电脑操作脚本'
        : ({ read: '文件读取', write: '文件写入', edit: '文件修改' } as Record<string, string>)[
            tool
          ];
  return {
    key: JSON.stringify([
      op.cwd,
      op.session,
      speakerScope,
      speakerId,
      preset,
      requested,
      tool,
      reason !== undefined,
    ]),
    hint:
      '会话授权涵盖后续' +
      (requested !== preset ? levels.get(requested) + ' 下的' : '') +
      action +
      '，可在状态栏撤销。',
  };
}

// Kept only in the companion main process. Even a pending choice is invalidated
// by a switch or revocation. The desktop plugin can live longer than the app.
const grants = new Set<string>();
let session = '';
let revision = 0;
type Pending = { id: string; done: Promise<void>; settle: (approved: boolean) => void };
let pending: Pending | undefined;

export const sessionGrantCount = () => grants.size;
export function revokeSessionGrants() {
  revision++;
  pending?.settle(false);
  grants.clear();
  session = '';
}

// Only the matching DSH approval/decided event may commit a pet choice.
// Wait briefly for that audit event before displaying another queued card.
function awaitDecision(id: string, key: string) {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const timer = setTimeout(() => settle(false), 2000);
  function settle(approved: boolean) {
    if (pending?.id !== id) return;
    clearTimeout(timer);
    pending = undefined;
    if (approved) grants.add(key);
    finish();
  }
  pending = { id, done, settle };
}

export function review(op: Operation, cwd: string) {
  if (
    !op ||
    !labels.has(op.tool) ||
    op.cwd !== cwd ||
    !uuid.test(op.nonce) ||
    !op.session?.startsWith('session-') ||
    !uuid.test(op.session.slice(8)) ||
    !op.args ||
    typeof op.args !== 'object' ||
    Array.isArray(op.args)
  )
    return null;
  const scope = grantScope(op);
  const args = JSON.stringify(op.args, null, 2);
  // Reject oversize, invisible and direction-changing content rather than hiding it with an ellipsis.
  if (
    args.length > 1200 ||
    args.split('\n').length > 18 ||
    /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/u.test(args)
  )
    return null;
  return {
    type: 'warning' as const,
    title: 'DSH Companion · 工具授权',
    scope,
    message: '允许' + labels.get(op.tool) + '吗？',
    detail: [
      scope?.hint,
      '操作结果可能发给所选模型。',
      '工作目录  ' + cwd,
      '本人  ·  会话  ' +
        op.session.slice(8, 16) +
        (op.preset && levels.has(op.preset) ? '  ·  ' + levels.get(op.preset) : ''),
    ]
      .filter(Boolean)
      .join('\n'),
    disclosure: { code: args, note: '拒绝、关闭或 60 秒未选择均不执行。' },
    buttons: choices(!!scope),
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
}

type NativeRequest = Operation & {
  approval: string;
  reason: string;
};
const nativeLabels = new Map([
  ...labels,
  ['cua_run_code', '操作电脑'],
  ['cua-app-access', '访问应用'],
  ['cua-system-input', '控制键盘和鼠标'],
]);

export function reviewDSH(op: NativeRequest, cwd: string) {
  if (
    !op ||
    op.cwd !== cwd ||
    !nativeLabels.has(op.tool) ||
    !uuid.test(op.approval) ||
    !uuid.test(op.nonce) ||
    typeof op.session !== 'string' ||
    !op.session.startsWith('session-') ||
    !uuid.test(op.session.slice(8)) ||
    typeof op.reason !== 'string' ||
    !op.args ||
    typeof op.args !== 'object' ||
    Array.isArray(op.args)
  )
    return null;
  const sessionGrant = op.tool === 'cua-app-access' || op.tool === 'cua-system-input';
  const speaker =
    op.speakerScope === 'guest' ? '访客' : op.speakerScope === 'registered' ? '登记成员' : '本人';
  const sessionInfo = [
    speaker,
    '会话  ' + (op.speakerScope === 'owner' ? op.session.slice(8, 16) : op.session.slice(-8)),
    nativeLabels.get(op.tool),
    op.preset ? levels.get(op.preset) : undefined,
  ]
    .filter(Boolean)
    .join('   ·   ');
  const wide =
    op.preset === 'danger-full-access' ||
    op.reason.includes('danger-full-access') ||
    op.args.sandbox_permissions === 'danger-full-access';
  const access =
    op.tool === 'cua-app-access'
      ? '允许 DSH 在本会话中启动、查看、截取并控制以下应用吗？'
      : op.tool === 'cua-system-input'
        ? '允许 DSH 在本会话中直接控制键盘和鼠标吗？'
        : wide
          ? '允许本次操作以当前账户的完整权限执行吗？'
          : '是否允许 DSH ' + nativeLabels.get(op.tool) + '？';
  const args = { ...op.args };
  let body = '';
  if (op.tool === 'bash') {
    if (typeof args.command !== 'string' || !args.command.trim()) return null;
    body = '命令全文\n' + args.command;
    delete args.command;
  }
  if (op.tool === 'cua_run_code' && typeof args.code === 'string') {
    body = '操作代码\n' + args.code;
    delete args.code;
  }
  if (Object.keys(args).length)
    body += (body ? '\n\n其他参数\n' : '') + JSON.stringify(args, null, 2);
  const scope = grantScope(op, op.reason);
  const detail = [
    sessionInfo,
    '请求说明  ' + (op.reason || nativeLabels.get(op.tool)),
    '工作目录  ' + cwd,
    wide
      ? '可访问工作区以外的文件，结果可能发给所选模型。'
      : sessionGrant
        ? '屏幕内容可能发给所选模型。'
        : '操作结果可能发给所选模型。',
    scope?.hint,
  ]
    .filter(Boolean)
    .join('\n');
  const disclosure = {
    code: body,
    note: '只需在一处选择。关闭或超时不会批准，若 DSH 仍在等待，可在那里处理。',
  };
  const fullText = [detail, disclosure.code, disclosure.note].join('\n');
  // Never grant an incomplete or visually disguised operation.
  const safe =
    fullText.length <= 32768 &&
    !/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/u.test(
      fullText,
    );
  return {
    type: 'warning' as const,
    title: 'DSH Companion · DSH 授权请求',
    message: safe ? access : '操作内容无法完整显示，请在 DSH 中核对。',
    detail: safe
      ? detail
      : [
          sessionInfo,
          op.reason && op.reason.length <= 500 && !/[\p{C}]/u.test(op.reason)
            ? '请求说明  ' + op.reason
            : '请求说明  请在 DSH 中核对。',
        ].join('\n'),
    disclosure: safe ? disclosure : undefined,
    scope: safe ? scope : null,
    buttons: safe
      ? sessionGrant
        ? ['拒绝', '允许本会话']
        : choices(!!scope)
      : ['拒绝', '留在 DSH 处理'],
    defaultId: 0,
    cancelId: -1,
    noLink: true,
    canGrant: safe,
  };
}

// A separate, main-process-only socket. The renderer has no API to accept tool calls.
export function serveApprovals(
  root: string,
  identify?: (
    vector: number[],
    options: { voiced: number; recentId: string | null },
  ) => { id: string; reason?: string },
  onPending?: (speaker: string, uid: string) => () => void,
) {
  const run = join(root, 'run'),
    socket = join(run, 'approval.sock'),
    keyFile = join(run, 'approval.key');
  const key = randomBytes(32).toString('hex');
  if (existsSync(socket)) {
    if (!lstatSync(socket).isSocket()) throw Error('Unexpected file in approval socket path');
    unlinkSync(socket);
  }
  revokeSessionGrants();
  const waiting = new Set<AbortController>();
  let tail = Promise.resolve();
  const server = createServer(async (req, res) => {
    if (
      req.method !== 'POST' ||
      (req.url !== '/once' && req.url !== '/dsh' && !(req.url === '/speaker' && identify)) ||
      req.headers.authorization !== 'Bearer ' + key
    ) {
      res.writeHead(403).end('{}');
      return;
    }
    if (req.url === '/speaker' && identify) {
      try {
        let raw = '';
        for await (const data of req.setEncoding('utf8')) {
          raw += data;
          if (raw.length > 16000) throw Error('oversize');
        }
        const { vector, voiced, recentId } = JSON.parse(raw);
        const { id, reason } = identify(vector, { voiced, recentId });
        res.writeHead(200, { 'Cache-Control': 'no-store' }).end(JSON.stringify({ id, reason }));
      } catch {
        res.writeHead(400).end('{}');
      }
      return;
    }
    const ctl = new AbortController();
    const native = req.url === '/dsh';
    const lifetime = native ? 300000 : 60000;
    const deadline = Date.now() + lifetime;
    const timer = setTimeout(() => ctl.abort(), lifetime);
    res.on('close', () => ctl.abort());
    waiting.add(ctl);
    let decision = 'defer';
    let nonce = '',
      once = false;
    try {
      let raw = '';
      for await (const chunk of req.setEncoding('utf8')) {
        raw += chunk;
        if (raw.length > (native ? 262144 : 4096)) throw Error('oversize');
      }
      const operation = JSON.parse(raw);
      if (native && operation.phase === 'clear') {
        if (operation.session === session) revokeSessionGrants();
        nonce = operation.nonce;
        return;
      }
      if (native && operation.phase === 'settle') {
        if (operation.session === session && pending && operation.approval === pending.id)
          pending.settle(operation.outcome === 'allowed-once');
        nonce = operation.nonce;
        return;
      }
      const cwd = realpathSync(join(run, 'work'));
      const options = native ? reviewDSH(operation, cwd) : review(operation, cwd);
      if (!options || ctl.signal.aborted) return;
      nonce = operation.nonce;
      const key = options.scope?.key;
      const check = native && operation.phase === 'check';
      if (operation.phase !== undefined && !check) return;
      if(operation.preset==='read-only'){
        if(native&&!check)decision='rejected';
        return;
      }
      if (key && operation.session !== session) {
        revokeSessionGrants();
        session = operation.session;
      }
      const generation = revision;
      const task = tail.then(async () => {
        await pending?.done;
        if (ctl.signal.aborted || Date.now() >= deadline || (key && generation !== revision))
          return;
        if (key && grants.has(key)) {
          if (native) decision = 'allowed-once';
          else once = true;
          return;
        }
        if (check) return;
        const clear = onPending?.(operation.speakerId ?? 'owner', operation.session);
        if (clear) ctl.signal.addEventListener('abort', clear, { once: true });
        const answer = await showPrompt(
          { ...options, signal: ctl.signal },
          Math.max(1, deadline - Date.now()),
        ).finally(() => {
          if (clear) ctl.signal.removeEventListener('abort', clear);
          if (!ctl.signal.aborted) clear?.();
        });
        if (ctl.signal.aborted || Date.now() >= deadline || (key && generation !== revision))
          return;
        if (answer.response === 2 && key) {
          if (native) {
            awaitDecision(operation.approval, key);
            decision = 'session';
          } else {
            grants.add(key);
            once = true;
          }
          return;
        }
        if (native) {
          if (answer.response === 0) decision = 'rejected';
          if (answer.response === 1 && 'canGrant' in options && options.canGrant)
            decision = 'allowed-once';
        } else once = answer.response === 1;
      });
      tail = task.catch(() => {});
      await task;
    } catch {
      once = false;
    } finally {
      clearTimeout(timer);
      waiting.delete(ctl);
      if (!res.destroyed)
        res
          .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify(native ? { nonce, decision } : { nonce, once }));
    }
  });
  server.on(
    'error',
    () =>
      void showPrompt({
        type: 'error',
        message: '桌宠授权服务不可用',
        detail: '系统状态查询仍可使用。命令和文件请求将被拒绝，请重新打开桌宠。',
        buttons: ['好'],
      }),
  );
  server.listen(socket, () => {
    chmodSync(socket, 0o600);
    writeFileSync(keyFile, key, { mode: 0o600 });
  });
  app.once('before-quit', () => {
    revokeSessionGrants();
    for (const ctl of waiting) ctl.abort();
    server.close();
    server.closeAllConnections();
    if (existsSync(keyFile)) unlinkSync(keyFile);
  });
}
