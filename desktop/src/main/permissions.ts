import { withPrompt } from './prompt';
import { ipcMain, systemPreferences, type BrowserWindow } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const micStatus = () => systemPreferences.getMediaAccessStatus('microphone');

// A click in the voice UI is already a request. Only the OS can grant access.
// Share its pending request across the dialog, voiceprint panel and menu.
let pending: Promise<boolean> | undefined;
export function requestMic(): Promise<boolean> {
  if (pending) return pending;
  const status = micStatus();
  if (status !== 'not-determined') return Promise.resolve(status === 'granted');
  pending = withPrompt(() => systemPreferences.askForMediaAccess('microphone'))
    .catch(() => false)
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

let exclusiveMic = false;
export function lockMicForEnrollment(win: BrowserWindow) {
  exclusiveMic = true;
  if (win && !win.isDestroyed()) win.webContents.send('end-voice-session');
  return () => {
    exclusiveMic = false;
  };
}
export function installMicPolicy(win: BrowserWindow) {
  const contents = win.webContents;
  const expected = pathToFileURL(join(__dirname, '../renderer/index.html')).href;
  const local = () => !contents.isDestroyed() && contents.getURL().split(/[?#]/)[0] === expected;
  let enabled = false;
  let session = false;
  let generation = 0;
  const end = () => {
    enabled = false;
    session = false;
    ++generation;
  };
  contents.on('did-start-navigation', (_event, _url, inPage, main) => {
    if (main && !inPage) end();
  });
  ipcMain.handle('companion-microphone', async (event, resume = false) => {
    if (
      exclusiveMic ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      !local()
    )
      return false;
    const ticket = ++generation;
    const allowed = resume ? session && micStatus() === 'granted' : await requestMic();
    if (exclusiveMic || ticket !== generation || !local()) return false;
    session = enabled = allowed;
    return enabled;
  });
  ipcMain.on('companion-mic-pause', (event) => {
    if (event.sender === contents) enabled = false;
  });
  ipcMain.on('companion-mic-stop', (event) => {
    if (event.sender === contents) end();
  });
  contents.session.setPermissionCheckHandler((wc, permission, _origin, details) => {
    return (
      wc === contents &&
      local() &&
      !exclusiveMic &&
      enabled &&
      permission === 'media' &&
      details.isMainFrame &&
      details.mediaType === 'audio' &&
      micStatus() === 'granted'
    );
  });
  contents.session.setPermissionRequestHandler((wc, permission, callback, details) => {
    const audio =
      'mediaTypes' in details &&
      details.mediaTypes?.length === 1 &&
      details.mediaTypes[0] === 'audio';
    callback(
      wc === contents &&
        local() &&
        !exclusiveMic &&
        enabled &&
        permission === 'media' &&
        details.isMainFrame &&
        audio &&
        micStatus() === 'granted',
    );
  });
}
