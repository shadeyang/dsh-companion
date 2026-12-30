import { app, BrowserWindow, safeStorage } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { micStatus, requestMic, lockMicForEnrollment } from './permissions';
import { showPrompt } from './prompt';
import { setCompanionLayer } from './window-layer';
import {
  publicPeople,
  checkShortSample,
  ambientClip,
  changeShortSamples,
  shortProfiles,
  everydayProfiles,
  changeEverydaySamples,
  extractSpeaker,
  matchSpeaker,
  updateSpeaker,
  cosine,
  UNKNOWN,
} from '../../../plugin/speakers.mjs';
import { ensureSpeakerModel } from '../../../portable/resources.mjs';
import { matchingCodec } from './speaker-cache.mjs';

const codec = {
  forMatch(people) {
    if (!app.isPackaged) return codec;
    const helper = join(process.resourcesPath, 'companion', 'voice', 'speaker-cache');
    return matchingCodec(process.env.COMPANION_ROOT!, people, codec, helper);
  },
  seal(v: number[]) {
    if (!safeStorage.isEncryptionAvailable()) throw Error('KEYCHAIN');
    return safeStorage.encryptString(JSON.stringify(v)).toString('base64');
  },
  open(s: string) {
    if (!safeStorage.isEncryptionAvailable()) throw Error('KEYCHAIN');
    return JSON.parse(safeStorage.decryptString(Buffer.from(s, 'base64')));
  },
};
let pet: BrowserWindow;
let panel: BrowserWindow;
export function setupSpeakers(window: BrowserWindow) {
  pet = window;
  return (vector: number[], options: { voiced: number; recentId: string | null }) => {
    const match = matchSpeaker(process.env.COMPANION_ROOT!, vector, codec, options);
    return { id: match.id, reason: match.reason };
  };
}

type Person = { id: string; name: string; alias: string };
type Screen = {
  mode: 'list' | 'edit' | 'test' | 'delete';
  people: Person[];
  person?: Person;
  count?: number;
  status?: string;
  warn?: boolean;
  record?: boolean;
  short?: boolean;
  daily?: boolean;
  calibrated?: string[];
  enhanced?: string[];
};
type Answer = { op: string; person?: Person };

// Render all user data as plain text and keep voice features out of the DOM.
function speakerStep(ui: Screen): Promise<Answer> {
  return new Promise((resolve) => {
    const content = document.getElementById('content')!;
    const foot = document.querySelector('footer')!;
    const title = document.querySelector('h1')!;
    const status = document.getElementById('status')!;
    content.replaceChildren();
    foot.replaceChildren(status);
    status.className = ui.warn ? 'warn' : '';
    status.textContent = ui.status || '';
    const add = (tag: string, parent: HTMLElement, text = '') => {
      const el = document.createElement(tag);
      el.textContent = text;
      parent.append(el);
      return el;
    };
    const button = (parent: HTMLElement, text: string, fn: () => void, cls = '') => {
      const btn = add('button', parent, text) as HTMLButtonElement;
      btn.className = cls;
      btn.onclick = (e) => {
        if (e.isTrusted) fn();
      };
      return btn;
    };
    const send = (op: string, person?: Person) => {
      document.onkeydown = null;
      for (const b of Array.from(
        document.querySelectorAll<HTMLButtonElement>('button:not(#close)'),
      ))
        b.disabled = true;
      resolve({ op, person });
    };
    const cancel = () => send(ui.mode === 'list' ? 'close' : 'back');
    document.onkeydown = (e) => {
      if (e.isTrusted && !e.isComposing && e.key === 'Escape') cancel();
    };
    if (ui.mode === 'list') {
      title.textContent = '声纹与称呼';
      add(
        'p',
        content,
        '语音按每次说话的声音识别。文字可在输入框指定说话人，或选「自动」跟随最近一次语音。',
      );
      if (!ui.people.length) {
        const card = add('div', content);
        card.className = 'card';
        add('strong', card, '先登记你自己的声音');
        add('p', card, '输入称呼，再本人朗读三段短句。录好后可继续添加家人或朋友。');
      }
      for (const person of ui.people) {
        const row = add('article', content),
          box = add('div', row);
        add('strong', box, person.name + (person.id === 'owner' ? '（本人）' : ''));
        add(
          'small',
          box,
          '称呼 · ' + person.alias + (ui.calibrated.includes(person.id) ? ' · 已补录日常' : ''),
        );
        button(row, ui.enhanced.includes(person.id) ? '追加短句' : '补录短句', () =>
          send('short', person),
        );
        button(row, '编辑', () => send('edit', person));
        button(row, '删除', () => send('delete', person), 'red');
      }
      if (ui.people.length) {
        add(
          'p',
          content,
          '短句不准可补录短句。日常聊天常被识别为访客，可在「编辑」中补录日常说话。声纹可能误认，请谨慎设置 Full Access。',
        );
        button(foot, '测试声纹', () => send('test'));
      }
      if (!ui.people.some((p) => p.id === 'owner'))
        button(
          foot,
          '登记本人',
          () => send('edit', { id: 'owner', name: '我', alias: '' }),
          'primary',
        );
      if (ui.people.length)
        button(
          foot,
          '添加说话人',
          () => send('edit', { id: 'new', name: '', alias: '' }),
          'primary',
        );
      return;
    }
    const person = ui.person;
    button(foot, '返回', cancel);
    if (ui.mode === 'delete') {
      if (ui.daily) {
        title.textContent = '移除「' + person.name + '」的日常补录？';
        add('p', content, '保留主声纹、短句、称呼和聊天记录。');
        button(foot, '确认移除', () => send('remove-daily', person), 'red');
        return;
      }
      if (ui.short) {
        title.textContent = '移除「' + person.name + '」的补录短句？';
        add('p', content, '保留原声纹、称呼和聊天记录。');
        button(foot, '确认移除', () => send('remove-short', person), 'red');
        return;
      }
      title.textContent = '删除「' + person.name + '」的声纹？';
      add(
        'p',
        content,
        '将永久删除这份声纹和称呼。已有聊天及记忆保留。' +
          (ui.people.length === 1 ? '删除最后一份后，未识别的语音将按访客处理。' : ''),
      );
      button(foot, '确认删除', () => send('confirm', person), 'red');
      return;
    }
    const testing = ui.mode === 'test',
      count = ui.count || 0;
    const existing = person && ui.people.some((p) => p.id === person.id);
    title.textContent = testing
      ? '测试声纹'
      : existing
        ? '编辑声纹与称呼'
        : person.id === 'owner'
          ? '登记本人'
          : '添加说话人';
    if (ui.daily) title.textContent = '补录日常说话 · ' + person.name;
    if (ui.short) title.textContent = '补录短句 · ' + person.name;
    const prompts = ui.daily
      ? [
          '按平时聊天的音量，自然说一句「现在帮我看一下时间」。',
          '坐在日常使用的位置，随口问「明天会不会下雨呀」。',
          '换个自然的语气，说一句「那就按刚才说的办吧」。',
        ]
      : ui.short
        ? (ui.enhanced.includes(person.id)
            ? ['你好', '知道了', '可以']
            : ['好的', '继续', '等一下']
          ).map((x) => '请自然说一次「' + x + '」，也可以换成自己常说的两三个字。')
        : [
            '今天的天气很舒服，我想出去走走，听听小鸟的声音。',
            '早上好，我刚吃完早餐，今天有什么好玩的事情吗？',
            '窗外的月亮又大又圆，晚风吹过树叶，特别好听。',
          ];
    let draft = () => person;
    if (!testing && !ui.short && !ui.daily) {
      const row = add('div', content);
      row.className = 'row';
      const field = (text: string, placeholder: string, value: string) => {
        const el = add('input', add('label', row, text)) as HTMLInputElement;
        el.placeholder = placeholder;
        el.value = value;
        el.maxLength = 20;
        el.autocomplete = 'off';
        el.spellcheck = false;
        return el;
      };
      const name = field('显示名', '例如 小林', person.name);
      const alias = field('桌宠怎么称呼你', '例如 哥哥', person.alias);
      draft = () => ({ id: person.id, name: name.value.trim(), alias: alias.value.trim() });
      if (existing && !ui.record) {
        const card = add('div', content);
        card.className = 'card';
        add('small', card, '已登记 · 修改称呼无需重新录音');
        button(
          card,
          ui.calibrated.includes(person.id) ? '追加日常说话' : '补录日常说话',
          () => send('daily', person),
          'primary',
        );
        if (ui.calibrated.includes(person.id))
          button(card, '移除日常补录', () => send('clear-daily', person), 'red');
        add('small', card, '重新登记主声纹会清除日常补录和短句。');
        button(card, '重新录制三段', () => send('again', draft()));
        if (ui.enhanced.includes(person.id)) {
          add('small', card, '重录主声纹后需重新补录短句。');
          button(card, '移除补录短句', () => send('clear-short', person), 'red');
        }
        button(foot, '保存修改', () => send('save', draft()), 'primary');
        return;
      }
    }
    const card = add('div', content);
    card.className = 'card';
    add(
      'small',
      card,
      testing
        ? '本机测试 · 录音不会发起对话'
        : count === 3
          ? '三段录音已通过检查'
          : '第 ' + (count + 1) + ' 段 / 共 3 段 · 每段 ' + (ui.short ? 3 : 6) + ' 秒',
    );
    add(
      'p',
      card,
      testing
        ? '请自然说一句话，例如「早上好，你还记得该怎么称呼我吗？」'
        : prompts[count] ||
            (ui.daily
              ? '追加后保留最近 9 段日常说话，主声纹和短句不变。'
              : ui.short
                ? '保留最近 9 段短句及其模拟底噪声纹，不保存录音。'
                : '请核对上方称呼，点击保存后开始识别。'),
    );
    const meter = add('progress', card) as HTMLProgressElement;
    meter.id = 'meter';
    meter.value = testing ? 0 : count / 3;
    if (count === 3) {
      button(foot, '重新录制', () => send('again', draft()));
      button(
        foot,
        ui.daily ? '保存日常补录' : ui.short ? '保存短句' : '保存登记',
        () => send('save', draft()),
        'primary',
      );
    } else {
      add(
        'p',
        content,
        testing
          ? '点击后会停止桌宠对话收音。请单独说话，保持环境安静。'
          : '请由被登记人本人同意并操作。点击后会停止对话收音，等待提示再朗读。返回会放弃本次录制。',
      );
      button(
        foot,
        testing ? '开始测试' : '开始录音',
        () => {
          if (!testing && (!draft().name || !draft().alias)) {
            status.textContent = '请填写显示名和称呼';
            return;
          }
          send('record', draft());
        },
        'primary',
      );
    }
  });
}

// Runs only after a trusted click and OS permission in a separate local window.
async function recordClip(seconds: number) {
  const status = document.getElementById('status')!;
  const meter = document.getElementById('meter') as HTMLProgressElement;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      autoGainControl: true,
      noiseSuppression: true,
      echoCancellation: true,
    },
    video: false,
  });
  let ctx: AudioContext | undefined;
  try {
    ctx = new AudioContext({ sampleRate: 16000 });
    await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(2048, 1, 1);
    const data = new Float32Array(seconds * 16000);
    let offset = 0;
    const cancel = document.createElement('button');
    cancel.textContent = '取消录音';
    document.querySelector('footer')!.append(cancel);
    status.className = '';
    status.textContent = '请开始说话 · ' + seconds + ' 秒';
    return await new Promise<number[] | null>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('MIC_TIMEOUT')), 10000);
      cancel.onclick = (e) => {
        if (e.isTrusted) {
          clearTimeout(timer);
          resolve(null);
        }
      };
      node.onaudioprocess = (e) => {
        const samples = e.inputBuffer.getChannelData(0).subarray(0, data.length - offset);
        data.set(samples, offset);
        offset += samples.length;
        const left = Math.ceil((data.length - offset) / 16000);
        status.textContent = left ? '正在录音 · 还剩 ' + left + ' 秒' : '正在本机比对…';
        meter.value = offset / data.length;
        if (offset === data.length) {
          clearTimeout(timer);
          node.disconnect();
          resolve(Array.from(data));
        }
      };
      source.connect(node);
      node.connect(ctx!.destination);
    });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    await ctx?.close();
  }
}

const errors: Record<string, string> = {
  LABEL: '请使用 1 至 20 个汉字、字母、数字或常用分隔符。',
  DUPLICATE_NAME: '显示名已被使用，请换一个。',
  DUPLICATE_VOICE: '声音与已有档案太相似，请在列表中编辑原档案。',
  KEYCHAIN: '无法使用系统钥匙串，请解锁后重试。',
  TOO_SHORT: '有效声音太短，请靠近麦克风再试一次。',
  SHORT_MISMATCH: '与主声纹差异较大，请换一句更清楚的短语。',
  SHORT_LONG: '这句有点长，请只说一次两三个字的短语。',
  INCONSISTENT: '与前一段声音差异过大，请本人重新录制这一段。',
  SPEAKER_MODEL: '无法加载声纹模型，请检查网络后重试。',
  BUSY: '请等桌宠说完后再录音。',
  LIMIT: '本机最多登记 24 人。',
  MIC: '未能录音，请在「系统设置 → 隐私与安全性 → 麦克风」中检查权限。',
};
export async function openSpeakers() {
  if (panel && !panel.isDestroyed()) {
    panel.show();
    panel.focus();
    return;
  }
  const root = process.env.COMPANION_ROOT!,
    payload = join(process.resourcesPath, 'companion');
  const file = join(payload, 'speaker.html');
  const win = (panel = new BrowserWindow({
    title: 'DSH Companion · 声纹与称呼',
    width: 580,
    height: 528,
    minWidth: 510,
    minHeight: 450,
    show: false,
    skipTaskbar: true,
    transparent: true,
    frame: false,
    fullscreenable: false,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      devTools: false,
      partition: 'companion-speaker',
    },
  }));
  const wc = win.webContents;
  setCompanionLayer(win, 'panel');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  wc.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown' || !key.meta || key.isComposing) return;
    const actions = {
      a: 'selectAll',
      c: 'copy',
      v: 'paste',
      x: 'cut',
      z: key.shift ? 'redo' : 'undo',
    } as const;
    const method = actions[key.key.toLowerCase() as keyof typeof actions];
    if (method && typeof method === 'string') {
      event.preventDefault();
      wc[method]();
    }
  });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  const ctl = new AbortController();
  let recording = false;
  const permit = (target: Electron.WebContents) =>
    recording &&
    target === wc &&
    !wc.isDestroyed() &&
    wc.getURL() === pathToFileURL(file).href &&
    micStatus() === 'granted';
  wc.session.setPermissionCheckHandler(
    (target, permission, _, d) =>
      permission === 'media' && d.isMainFrame && d.mediaType === 'audio' && permit(target),
  );
  wc.session.setPermissionRequestHandler((target, permission, cb, d) =>
    cb(
      permission === 'media' &&
        d.isMainFrame &&
        'mediaTypes' in d &&
        d.mediaTypes?.length === 1 &&
        d.mediaTypes[0] === 'audio' &&
        permit(target),
    ),
  );
  // Destroying a BrowserWindow does not settle an outstanding injected promise.
  // Never leave enrollment holding the chat microphone lock after the user closes it.
  const closed = new Promise<null>((resolve) => win.once('closed', () => resolve(null)));
  const close = () => {
    if (!win.isDestroyed()) win.destroy();
  };
  app.once('before-quit', close);
  win.on('closed', () => {
    recording = false;
    ctl.abort();
    app.off('before-quit', close);
    if (panel === win) panel = undefined;
  });
  const status = (text: string, value?: number) => {
    if (!wc.isDestroyed())
      void wc
        .executeJavaScript(
          'document.getElementById("status").textContent=' +
            JSON.stringify(text) +
            (value == null ? '' : ';document.getElementById("meter").value=' + value),
        )
        .catch(() => {});
  };
  let samples: number[][] = [];
  const variants: number[][] = [];
  let screen: Screen = { mode: 'list', people: [] };
  try {
    await win.loadFile(file);
    await wc.executeJavaScript(
      "document.getElementById('close').onclick=e=>{if(e.isTrusted)window.close()};void 0",
    );
    win.show();
    win.focus();
    while (!win.isDestroyed()) {
      screen.people = publicPeople(root);
      screen.enhanced = shortProfiles(root);
      screen.calibrated = everydayProfiles(root);
      screen.count = samples.length;
      variants.length = samples.length;
      const answer: Answer | null = await Promise.race([
        closed,
        wc.executeJavaScript('(' + speakerStep.toString() + ')(' + JSON.stringify(screen) + ')'),
      ]);
      if (!answer || answer.op === 'close' || win.isDestroyed()) break;
      const person = answer.person;
      const reset = (message = '') => {
        samples = [];
        screen = { mode: 'list', people: [], status: message };
      };
      screen.warn = false;
      screen.status = '';
      try {
        if (answer.op === 'back') reset();
        if (answer.op === 'edit' || answer.op === 'delete' || answer.op === 'test') {
          samples = [];
          screen = { mode: answer.op, people: [], person };
        }
        if (answer.op === 'short' || answer.op === 'daily' || answer.op === 'again') {
          samples = [];
          screen = {
            mode: 'edit',
            people: [],
            person,
            record: true,
            short: answer.op === 'short' || screen.short,
            daily: answer.op === 'daily' || screen.daily,
          };
        }
        if (answer.op === 'clear-daily')
          screen = { mode: 'delete', people: [], person, daily: true };
        if (answer.op === 'remove-daily') {
          changeEverydaySamples(root, person.id, null, codec);
          reset('已移除日常补录');
        }
        if (answer.op === 'clear-short') {
          screen = { mode: 'delete', people: [], person, short: true };
        }
        if (answer.op === 'remove-short') {
          changeShortSamples(root, person.id, null, codec);
          reset('已移除补录短句');
        }
        if (answer.op === 'confirm') {
          updateSpeaker(root, { op: 'delete', id: person.id }, codec);
          reset('声纹与称呼已删除');
        }
        if (answer.op === 'save') {
          screen.person = person;
          if (screen.daily) changeEverydaySamples(root, person.id, samples, codec);
          else if (screen.short) changeShortSamples(root, person.id, samples, codec, variants);
          else
            updateSpeaker(
              root,
              { ...person, op: 'save', samples: samples.length ? samples : undefined },
              codec,
            );
          reset('已保存 · 下次对话生效');
        }
        if (answer.op === 'record') {
          screen.person = person;
          status('正在检查声纹模型…');
          await ensureSpeakerModel(root, ctl.signal, (action, detail, value) =>
            status('声纹模型 · ' + action + ' ' + detail, value),
          ).catch(() => {
            throw Error('SPEAKER_MODEL');
          });
          ctl.signal.throwIfAborted();
          const health = await fetch('http://127.0.0.1:12493/health', {
            headers: { authorization: 'Bearer ' + process.env.COMPANION_KEY },
            signal: AbortSignal.timeout(2500),
          }).then((r) => r.json() as Promise<{ busy: boolean }>);
          if (health.busy) throw Error('BUSY');
          win.setAlwaysOnTop(false);
          const ok = await requestMic();
          if (win.isDestroyed()) break;
          setCompanionLayer(win, 'panel');
          win.focus();
          if (!ok) throw Error('MIC');
          const release = lockMicForEnrollment(pet);
          let audio: number[] | null = null;
          try {
            await delay(350, undefined, { signal: ctl.signal });
            recording = true;
            audio = await Promise.race([
              closed,
              wc
                .executeJavaScript(
                  '(' + recordClip.toString() + ')(' + (screen.short ? 3 : 6) + ')',
                  true,
                )
                .catch(() => {
                  throw Error('MIC');
                }),
            ]);
          } finally {
            recording = false;
            release();
          }
          if (!audio) {
            screen.status = '已取消录音';
            continue;
          }
          const { vector, voiced, variant } = await (async () => {
            try {
              const clean = await extractSpeaker(root, payload, audio, ctl.signal);
              if (!screen.short) return { ...clean, variant: undefined };
              if (clean.voiced >= 16000) throw Error('SHORT_LONG');
              checkShortSample(root, person.id, clean.vector, codec);
              const noisy = ambientClip(audio);
              try {
                return {
                  ...clean,
                  variant: (await extractSpeaker(root, payload, noisy, ctl.signal)).vector,
                };
              } finally {
                noisy.fill(0);
              }
            } finally {
              audio.fill(0);
            }
          })();
          if (screen.mode === 'test') {
            const match = matchSpeaker(root, vector, codec, { voiced });
            const found = screen.people.find((p) => p.id === match.id);
            const detail =
              ' · 有效语音 ' +
              (voiced / 16000).toFixed(1) +
              ' 秒 · 相似度 ' +
              match.score.toFixed(2);
            screen.status =
              (match.id === UNKNOWN || !found
                ? match.reason === 'ambiguous'
                  ? '多位声纹接近 · 请单独说话'
                  : voiced < 16000
                    ? '短句未确认 · 可补录短句'
                    : '匹配偏低 · 可补录日常说话'
                : found.name + ' · 称呼「' + found.alias + '」') + detail;
          } else {
            if (screen.short) {
              variants.push(variant);
            } else {
              if (voiced < (screen.daily ? 11200 : 28800)) throw Error('TOO_SHORT');
              if (screen.daily) checkShortSample(root, person.id, vector, codec);
              if (samples.some((v) => cosine(v, vector) < 0.5)) throw Error('INCONSISTENT');
            }
            samples.push(vector);
            screen.status = '已录好 ' + samples.length + ' / 3 段';
          }
        }
      } catch (e) {
        screen.warn = true;
        screen.status = errors[e.message] || '操作未完成，请稍后重试。';
      }
    }
  } catch {
    if (!win.isDestroyed()) {
      close();
      await showPrompt({
        message: '无法打开声纹管理',
        detail: '请检查应用与本机档案是否完整。',
        buttons: ['知道了'],
      });
    }
  } finally {
    close();
  }
}
