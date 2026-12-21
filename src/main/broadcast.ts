import { BrowserWindow } from 'electron';

import { IPC } from '../shared/types';

import { snapshotFor, snapshotUpdate } from './appSnapshot';
import { updateTrayMenu } from './trayMenu';

export function broadcast() {
    const s = snapshotUpdate();
    for (const w of BrowserWindow.getAllWindows())
        if (!w.isDestroyed()) w.webContents.send(IPC.snapshot, snapshotFor(s, w.webContents));
    updateTrayMenu();
}
