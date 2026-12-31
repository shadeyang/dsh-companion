import { app, ipcMain, systemPreferences, type BrowserWindow } from 'electron';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

const limit = 16 * 1024 * 1024;
export function helper(name: string, input: Uint8Array, timeout = 30000): Promise<string> {
  const file = join(
    app.isPackaged
      ? join(process.resourcesPath, 'companion')
      : join(__dirname, '../../../run/payload'),
    'voice',
    name,
  );
  return new Promise((resolve, reject) => {
    const child = execFile(file, [], { timeout, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (error) reject(new Error('LOCAL_HELPER_FAILED'));
      else resolve(stdout);
    });
    child.stdin?.on('error', () => {}).end(input);
  });
}

async function capture() {
  const dir = await mkdtemp(join(app.getPath('temp'), 'companion-region-'));
  const file = join(dir, 'region.png');
  try {
    const ok = await new Promise<boolean>((resolve) => {
      execFile(
        '/usr/sbin/screencapture',
        ['-i', '-s', '-x', '-t', 'png', file],
        { timeout: 120000 },
        (error) => resolve(!error),
      );
    });
    const info = ok && (await stat(file).catch(() => null));
    if (!info || !info.size)
      return {
        error:
          systemPreferences.getMediaAccessStatus('screen') === 'granted'
            ? '已取消框选'
            : '未截图。请检查系统设置中的屏幕录制权限，或粘贴图片。',
      };
    if (info.size > limit) return { error: '图片超过 16 MB，请缩小选区' };
    return { bytes: await readFile(file) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function installVision(window: BrowserWindow) {
  let pending = false;
  ipcMain.handle('local-vision', async (event, input: unknown) => {
    if (
      event.sender !== window.webContents ||
      event.senderFrame !== event.sender.mainFrame ||
      !window.isVisible() ||
      pending
    )
      return { error: '暂时无法识别，请稍后再试' };
    pending = true;
    try {
      if (input === null) return await capture();
      if (!(input instanceof Uint8Array) || !input.length || input.length > limit)
        return { error: '请选择一张不超过 16 MB 的 PNG 或 JPEG 图片' };
      return { text: await helper('recognize', input) };
    } catch {
      return { error: '本机识别失败，请换用较小的静态 PNG 或 JPEG，或手动输入' };
    } finally {
      pending = false;
    }
  });
}
