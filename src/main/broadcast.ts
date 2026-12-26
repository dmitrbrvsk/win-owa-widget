import { BrowserWindow } from 'electron';

import { IPC } from '../shared/types';

import { snapshotFor, snapshotUpdate } from './app-snapshot';
import { changeCenter } from './change-center';
import { updateTrayMenu } from './tray-menu';

let overflowTimer: ReturnType<typeof setTimeout> | undefined;

export function broadcast() {
    const s = snapshotUpdate();
    // Refill a capped changes page even when Exchange is offline. Single-window
    // snapshot reads must not cancel the refresh for the other windows.
    clearTimeout(overflowTimer);
    if (s.hiddenCalendarChanges) {
        const delay = Math.min(2_147_483_647, changeCenter.overflowExpiry - Date.now());
        overflowTimer = setTimeout(broadcast, Math.max(1, delay));
        overflowTimer.unref();
    }
    for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed()) w.webContents.send(IPC.snapshot, snapshotFor(s, w.webContents));
    updateTrayMenu();
}
