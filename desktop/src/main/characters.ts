import { BrowserWindow, dialog, shell, app } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  describeModel,
  saveInteraction,
  characterInstallDir,
  characterRoot,
  forgetImported,
  listCharacters,
  rememberImported,
  reservedNames,
  syncModelDict,
} from '../../../portable/characters.mjs';
import {
  exportCharacter,
  expressionsOf,
  importCharacter,
  listImported,
  motionGroupsOf,
  peekPackageName,
  writeImported,
} from '../../../portable/character-package.mjs';
import { forget, list, record, restore } from '../../../portable/trash.mjs';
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
  expressions: { name: string; file: string }[];
  motions: string[];
};

type Trashed = {
  id: string;
  kind: string;
  label: string;
  stamp: number;
};

type Options = {
  available: () => boolean;
  install: (name: string) => Promise<{ ok: boolean; error?: string }>;
  switchTo: (name: string) => void;
  preview?: { bundle: string; core: string };
};

let panel: BrowserWindow | undefined;
let reload: () => Promise<void> = async () => {};
let lastExport = '';

// The install flow and the renderer both change the character set behind this window.
export function refreshCharacters(): void {
  void reload();
}

type CharacterModel = { name: string; url: string; emotionMap?: Record<string, number> };

// The list no longer shows a still frame: the window renders the model itself,
// so only the expression list is read from the model description.
function details(root: string, row: { model: CharacterModel; installed: boolean }) {
  const empty = { expressions: [] as { name: string; file: string }[], motions: [] as string[] };
  if (!row.installed) return empty;
  try {
    const spec = JSON.parse(readFileSync(join(root, 'assets', row.model.url), 'utf8'));
    const model = describeModel(root, row.model);
    return { expressions: expressionsOf(spec), motions: motionGroupsOf(spec), model };
  } catch {
    return empty;
  }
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
        ...details(root, row as { model: CharacterModel; installed: boolean }),
      };
    }),
  );
}

export async function openCharacters(root: string, payload: string, options: Options) {
  if (panel && !panel.isDestroyed()) {
    panel.show();
    return;
  }
  const window = (panel = new BrowserWindow({
    width: 1020,
    height: 700,
    minWidth: 860,
    minHeight: 520,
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
  let trashed: Trashed[] = [];
  let activeName = '';

  const refresh = async (message = '') => {
    try {
      rows = await inventory(root, payload);
      activeName = rows.find((row) => row.active)?.name || '';
      trashed = list(root)
        .filter((entry) => entry.kind === 'character')
        .map((entry) => ({
          id: entry.id,
          kind: entry.kind,
          label: entry.label,
          stamp: entry.stamp,
        }));
    } catch {
      rows = [];
      message = '无法确认角色目录，请稍后重试。';
    }
    if (!window.isDestroyed())
      await page
        .executeJavaScript(
          'window.showCharacters(' +
            JSON.stringify(rows) +
            ',' +
            JSON.stringify(message) +
            ',' +
            JSON.stringify(trashed) +
            ')',
        )
        .catch(() => {});
  };
  reload = refresh;

  // Progress must not look like the end of the action: the page keeps its
  // own lock until the final refresh arrives.
  const progress = (text: string) => {
    if (window.isDestroyed()) return;
    void page.executeJavaScript('window.showNotice(' + JSON.stringify(text) + ')').catch(() => {});
  };

  const act = async (url: URL) => {
    const op = url.hostname;
    const name = url.searchParams.get('name') || '';
    const row = rows.find((item) => item.name === name);
    let notice = '';
    try {
      if (op === 'reveal') {
        if (lastExport) shell.showItemInFolder(lastExport);
        return refresh();
      }
      if (op === 'interaction') {
        if (!row?.installed || !options.available()) throw Error('请等待角色资源准备完成。');
        await saveInteraction(root, row.model, JSON.parse(url.searchParams.get('data') || '{}'));
        await syncModelDict(root, payload);
        const { interaction } = describeModel(root, row.model);
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed() && win.webContents.getURL().split(/[?#]/)[0].endsWith('/renderer/index.html'))
            win.webContents.send('companion-interaction', name, interaction);
        }
        notice = '已保存点击区域和动作映射。';
      } else if (op === 'install') {
        if (!row) throw Error('角色已变化，请刷新后重试。');
        if (!options.available()) throw Error('角色资源正在更新，请稍后再试。');
        progress('正在下载并安装 ' + name + '…');
        const result = await options.install(name);
        notice = result.ok
          ? name + ' 已就绪，角色与动作文件已校验。'
          : '下载未完成：' + (result.error || '请检查网络或镜像设置后重试。');
      } else if (op === 'switch') {
        if (!row?.installed) throw Error('该角色尚未安装。');
        if (!options.available()) throw Error('角色资源正在更新，请稍后再试。');
        options.switchTo(name);
        notice = '已切换到 ' + name + '。';
      } else if (op === 'export') {
        if (!row?.installed) throw Error('该角色尚未安装。');
        const result = await dialog.showSaveDialog(window, {
          title: '导出角色',
          defaultPath: join(app.getPath('downloads'), 'DSH-Character-' + row.name + '.zip'),
          filters: [{ name: 'ZIP', extensions: ['zip'] }],
          properties: ['createDirectory', 'showOverwriteConfirmation'],
        });
        if (result.canceled || !result.filePath) return refresh();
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
        if (result.canceled || !result.filePaths.length) return refresh();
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
          if (response !== 1) return refresh();
        } else if (existing) {
          const { response } = await dialog.showMessageBox(window, {
            type: 'warning',
            message: '替换已安装的角色 ' + name + '？',
            detail: '本机已有的同名角色会移入废纸篓，然后安装角色包里的版本。',
            buttons: ['取消', '替换'],
            cancelId: 0,
            defaultId: 1,
          });
          if (response !== 1) return refresh();
          const dir = characterInstallDir(root, existing.model);
          const entry = await record(root, {
            kind: 'character',
            label: existing.name,
            path: dir,
            meta: { model: existing.model },
          });
          try {
            await shell.trashItem(dir);
          } catch (error) {
            await forget(root, entry.id);
            throw error;
          }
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
        if (row.locked) throw Error(row.locked);
        if (row.source === 'local') {
          const { response } = await dialog.showMessageBox(window, {
            type: 'warning',
            message: '删除私人角色 ' + row.name + '？',
            detail: '私人角色不能重新下载。删除后只能从回收站恢复。',
            buttons: ['取消', '删除'],
            cancelId: 0,
            defaultId: 0,
          });
          if (response !== 1) return refresh();
        }
        const dir = characterInstallDir(root, row.model);
        const entry = await record(root, {
          kind: 'character',
          label: row.name,
          path: dir,
          meta: { model: row.model },
        });
        try {
          await shell.trashItem(dir);
        } catch (error) {
          await forget(root, entry.id);
          throw error;
        }
        await forgetImported(root, row.name);
        await syncModelDict(root, payload);
        notice =
          '已将角色 ' +
          row.name +
          ' 移入废纸篓，可在回收站恢复。' +
          (row.source === 'local' ? '' : '公共角色可以重新下载。');
      } else if (op === 'recover') {
        const entry = await restore(root, name);
        if (entry.meta?.model) await rememberImported(root, entry.meta.model);
        await syncModelDict(root, payload);
        notice = '已从废纸篓恢复角色 ' + entry.label + '。';
      } else if (op === 'forget') {
        await forget(root, name);
        notice = '已移除该回收站记录，废纸篓里的文件不受影响。';
      } else if (op === 'batch-remove') {
        const names = JSON.parse(url.searchParams.get('names') || '[]');
        if (!Array.isArray(names) || !names.length) throw Error('请先选择角色。');
        const removed: string[] = [];
        const skipped: string[] = [];
        for (const item of names) {
          const target = rows.find((entry) => entry.name === item);
          if (!target?.installed || target.source === 'local' || target.locked) {
            skipped.push(item);
            continue;
          }
          const dir = characterInstallDir(root, target.model);
          const entry = await record(root, {
            kind: 'character',
            label: target.name,
            path: dir,
            meta: { model: target.model },
          });
          try {
            await shell.trashItem(dir);
          } catch (error) {
            await forget(root, entry.id);
            throw error;
          }
          await forgetImported(root, target.name);
          removed.push(target.name);
        }
        await syncModelDict(root, payload);
        notice =
          '已移入废纸篓 ' +
          removed.length +
          ' 个角色' +
          (skipped.length ? '，跳过 ' + skipped.length + ' 个' : '') +
          '。可在回收站恢复。';
      } else if (op === 'batch-export') {
        const names = JSON.parse(url.searchParams.get('names') || '[]');
        if (!Array.isArray(names) || !names.length) throw Error('请先选择角色。');
        const picked = names
          .map((item) => rows.find((entry) => entry.name === item))
          .filter((entry) => entry?.installed);
        if (!picked.length) throw Error('选中的角色都尚未安装。');
        const picked_dir = await dialog.showOpenDialog(window, {
          title: '选择导出目录',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (picked_dir.canceled || !picked_dir.filePaths.length) return refresh();
        const target_dir = picked_dir.filePaths[0];
        let exported = 0;
        for (const target of picked) {
          await exportCharacter({
            dir: characterRoot(root, target.model),
            name: target.name,
            out: join(target_dir, 'DSH-Character-' + target.name + '.zip'),
            model: target.model,
          });
          exported++;
        }
        notice = '已导出 ' + exported + ' 个角色到 ' + target_dir + '。';
      } else {
        return refresh();
      }
    } catch (error) {
      notice = error instanceof Error ? error.message : '操作失败，请稍后重试。';
    }
    await refresh(notice);
  };

  // The active character can change from the menu bar or a running turn, so
  // watch the record the plugin writes and refresh the list when it moves.
  const watcher = setInterval(() => {
    try {
      const name = JSON.parse(readFileSync(join(root, 'run/active-pet.json'), 'utf8')).name;
      if (name !== activeName) void refresh();
    } catch {}
  }, 1500);
  window.once('closed', () => {
    clearInterval(watcher);
    if (panel === window) panel = undefined;
  });
  page.on('will-navigate', (e) => e.preventDefault());
  // Actions run one after another. A request that arrives while another one is
  // running waits its turn instead of being dropped, so the page always gets
  // an answer for what it asked.
  let chain: Promise<void> = Promise.resolve();
  page.setWindowOpenHandler(({ url }) => {
    if (
      page.getURL().split(/[?#]/)[0] === pathToFileURL(file).href &&
      /^companion:\/\/(interaction|install|switch|export|import|remove|reveal|recover|forget|batch-remove|batch-export)\b/.test(
        url,
      )
    ) {
      chain = chain.then(() => act(new URL(url))).catch(() => {});
    }
    return { action: 'deny' };
  });
  window.on('show', () => void refresh());
  try {
    // The page renders the selected model itself, so it needs the preview
    // bundle and the Cubism core that the pet window uses.
    await window.loadFile(
      file,
      options.preview
        ? { query: { bundle: options.preview.bundle, core: options.preview.core } }
        : undefined,
    );
    await refresh();
    if (!window.isDestroyed()) window.show();
  } catch {
    if (!window.isDestroyed()) window.close();
  }
}
