import type { BrowserWindow } from 'electron';

// Keep the pet above normal windows. Companion panels sit just above the pet,
// below macOS input candidates, menus and modal panels. Spaces are independent.
export function setCompanionLayer(win: BrowserWindow, role: 'pet' | 'panel') {
  win.setAlwaysOnTop(true, 'floating', role === 'pet' ? 0 : 1);
}
