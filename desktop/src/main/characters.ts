import { BrowserWindow, dialog, shell, app } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  characterInstallDir,
  characterRoot,
  forgetImported,
  listCharacters,
  rememberImported,
  reservedNames,
  writeModelDict,
} from '../../../portable/characters.mjs';
import { exportCharacter, importCharacter, peekPackageName } from '../../../portable/character-package.mjs';
import { setCompanionLayer } from './window-layer';

const sizeOf = promisify(execFile);

type Row = {
  name: string;
  source: string;
  model: unknown;
  installed: boolean;
  active: boolean;
  count: number;
  previous: boolean;
  bytes: number;
  locked: string;
};

type Options = {
  available: () => boolean;
  install: (name: string) => Promise<{ ok: boolean; error?: string }>;
  switchTo: (name: string) => void;
};

let panel: BrowserWindow | undefined;
let reload: () => Promise<void> = async () => {};
let lastExport = '';

// The install flow and the renderer both change the character set behind this window.
export function refreshCharacters(): void {
  void reload();
}

async function inventory(root: string, payload: string): Promise<Row[]> {
  const rows = listCharacters(root, payload);
  return Promise.all(
    rows.map(async (row) => {
      let bytes = 0;
      if (row.installed) {
        try {
          const { stdout } = await sizeOf(
            '/usr/bin/du',
            ['-sk', characterInstallDir(root, row.model)],
            { timeout: 15000 },
          );
          bytes = Number.parseInt(stdout, 10) * 1024;
          if (!Number.isSafeInteger(bytes) || bytes < 0) bytes = 0;
        } catch {
          bytes = 0;
        }
      }
      return {
        name: row.name,
        source: row.source,
        model: row.model,
        installed: row.installed,
        active: row.active,
        count: row.count,
        previous: row.previous,
        bytes,
        locked: row.active
          ? '正在使用，请先切换到其他角色。'
          : row.previous
            ? '有待恢复的旧版本，已保护。'
            : '',
      };
    }),
  );
}

async function syncModelDict(root: string, payload: string): Promise<void> {
  await writeModelDict(root, payload);
  const run = join(root, 'run/model_dict.json');
  if (existsSync(run)) writeFileSync(run, readFileSync(join(root, 'assets/model_dict.json')));
}

export async function openCharacters(root: string, payload: string, options: Options) {
  if (panel && !panel.isDestroyed()) {
    panel.show();
    return;
  }
  const window = (panel = new BrowserWindow({
    width: 560,
    height: 620,
    minWidth: 460,
    minHeight: 420,
    show: false,
    skipTaskbar: true,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#212328',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  }));
  setCompanionLayer(window, 'panel');
  const file = join(payload, 'characters.html');
  const page = window.webContents;
  let rows: Row[] = [];
  let pending = false;

  const refresh = async (message = '') => {
    try {
      rows = await inventory(root, payload);
    } catch {
      rows = [];
      message = '无法确认角色目录，请稍后重试。';
    }
    if (!window.isDestroyed())
      await page
        .executeJavaScript(
          'window.showCharacters(' + JSON.stringify(rows) + ',' + JSON.stringify(message) + ')',
        )
        .catch(() => {});
  };
  reload = refresh;

  const act = async (url: URL) => {
    const op = url.hostname;
    const name = url.searchParams.get('name') || '';
    const row = rows.find((item) => item.name === name);
    if (op === 'reveal') {
      if (lastExport) shell.showItemInFolder(lastExport);
      return;
    }
    if (op === 'install') {
      if (!row) return refresh('角色已变化，请刷新后重试。');
      if (!options.available()) return refresh('角色资源正在更新，请稍后再试。');
      await refresh('正在下载并安装 ' + name + '…');
      const result = await options.install(name);
      return refresh(
        result.ok
          ? name + ' 已就绪，角色与动作文件已校验。'
          : '下载未完成：' + (result.error || '请检查网络或镜像设置后重试。'),
      );
    }
    if (op === 'switch') {
      if (!row?.installed) return refresh('该角色尚未安装。');
      if (!options.available()) return refresh('角色资源正在更新，请稍后再试。');
      options.switchTo(name);
      return refresh('已切换到 ' + name + '。');
    }
    let notice = '';
    try {
      if (op === 'export') {
        if (!row?.installed) throw Error('该角色尚未安装。');
        const result = await dialog.showSaveDialog(window, {
          title: '导出角色',
          defaultPath: join(app.getPath('downloads'), 'DSH-Character-' + row.name + '.zip'),
          filters: [{ name: 'ZIP', extensions: ['zip'] }],
          properties: ['createDirectory', 'showOverwriteConfirmation'],
        });
        if (result.canceled || !result.filePath) return;
        const exported = await exportCharacter({
          dir: characterRoot(root, row.model),
          name: row.name,
          out: result.filePath,
          model: row.model,
        });
        lastExport = result.filePath;
        notice =
          '已导出 ' + row.name + '（' + exported.files + ' 个文件）到 ' + result.filePath;
      } else if (op === 'import') {
        const result = await dialog.showOpenDialog(window, {
          title: '导入角色包',
          filters: [{ name: '角色包', extensions: ['zip'] }],
          properties: ['openFile'],
        });
        if (result.canceled || !result.filePaths.length) return;
        const file = result.filePaths[0];
        const name = await peekPackageName(file);
        const existing = rows.find((item) => item.name === name);
        if (existing?.source === 'catalog') {
          const { response } = await dialog.showMessageBox(window, {
            type: 'warning',
            message: '名称 ' + name + ' 与公共角色冲突',
            detail: '将作为副本导入，例如 ' + name + '-2。公共角色本身不受影响。',
            buttons: ['取消', '导入为副本'],
            cancelId: 0,
            defaultId: 1,
          });
          if (response !== 1) return;
        } else if (existing) {
          const { response } = await dialog.showMessageBox(window, {
            type: 'warning',
            message: '替换已安装的角色 ' + name + '？',
            detail: '本机已有的同名角色会移入废纸篓，然后安装角色包里的版本。',
            buttons: ['取消', '替换'],
            cancelId: 0,
            defaultId: 1,
          });
          if (response !== 1) return;
          await shell.trashItem(characterInstallDir(root, existing.model));
        }
        const imported = await importCharacter({
          zip: file,
          root,
          reserved: reservedNames(payload),
        });
        await rememberImported(root, imported.model);
        await syncModelDict(root, payload);
        notice =
          '已导入角色 ' +
          imported.name +
          '，共 ' +
          imported.files +
          ' 个资源。' +
          (imported.copied ? '名称与公共角色冲突，已使用副本名。' : '');
      } else if (op === 'remove') {
        if (!row?.installed) throw Error('该角色尚未安装。');
        if (row.source === 'local') throw Error('私人角色不在此处清理，请手动移出角色目录。');
        if (row.locked) throw Error(row.locked);
        await shell.trashItem(characterInstallDir(root, row.model));
        await forgetImported(root, row.name);
        await syncModelDict(root, payload);
        notice = '已将角色 ' + row.name + ' 移入废纸篓。公共角色可以重新下载。';
      } else {
        return;
      }
    } catch (error) {
      notice = error instanceof Error ? error.message : '操作失败，请稍后重试。';
    }
    await refresh(notice);
  };

  window.once('closed', () => {
    if (panel === window) panel = undefined;
  });
  page.on('will-navigate', (e) => e.preventDefault());
  page.setWindowOpenHandler(({ url }) => {
    if (
      !pending &&
      page.getURL() === pathToFileURL(file).href &&
      /^companion:\/\/(install|switch|export|import|remove|reveal)\b/.test(url)
    ) {
      pending = true;
      setImmediate(
        () =>
          void act(new URL(url))
            .catch(() => {})
            .finally(() => {
              pending = false;
            }),
      );
    }
    return { action: 'deny' };
  });
  window.on('show', () => void refresh());
  try {
    await window.loadFile(file);
    await refresh();
    if (!window.isDestroyed()) window.show();
  } catch {
    if (!window.isDestroyed()) window.close();
  }
}
