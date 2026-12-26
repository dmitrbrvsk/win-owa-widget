import { app, BrowserWindow } from 'electron';

import { IPC } from '../shared/types';
import { parseHeight, parseMinutes } from '../shared/validate';

import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { broadcast } from './broadcast';
import { changeCenter } from './change-center';
import { handle, listen } from './ipc-handlers';
import { hidePopup } from './popup-window';
import { createChanges, fitReminder } from './windows';

export function openChanges(automatic = false) {
    if (runtime.service.settings.privacyMode || runtime.quitting) return;
    const current = appWindows.changesWin;
    if (current && !current.isDestroyed()) {
        if (current.isMinimized()) current.restore();
        if (automatic) {
            if (!current.isVisible() || !current.isFocused()) {
                current.showInactive();
                // An already visible window can be fully covered by another application.
                current.moveTop();
            }
        } else {
            current.show();
            current.focus();
        }
        return;
    }
    const win = createChanges(runtime.service.settings.theme);
    appWindows.changesWin = win;
    win.once('closed', () => {
        if (appWindows.changesWin === win) appWindows.changesWin = undefined;
    });
    win.once('ready-to-show', () => {
        if (!win.isDestroyed() && !runtime.service.settings.privacyMode) {
            if (automatic) win.showInactive();
            else win.show();
        }
    });
}

export function registerWindowIpc() {
    handle(IPC.openChanges, () => openChanges());
    handle(IPC.dismissChanges, (e, tokens) => {
        if (runtime.service.settings.privacyMode || appWindows.changesWin?.webContents !== e.sender)
            throw new Error('Unavailable');
        changeCenter.dismiss(tokens);
        broadcast();
    });
    handle(IPC.closeWindow, (e) => {
        const win = BrowserWindow.fromWebContents(e.sender);
        if (win === appWindows.popup) hidePopup();
        else win?.close();
    });
    handle(IPC.quit, () => app.quit());
    handle(IPC.getReminder, () => appWindows.reminderWindow.payload());
    handle(IPC.snoozeReminder, (_e, minutes) => {
        if (appWindows.reminderWindow.events)
            runtime.reminders.snooze(appWindows.reminderWindow.events, parseMinutes(minutes));
        appWindows.reminderWindow.close();
    });
    listen(IPC.resizePopup, (e, height) => {
        const h = parseHeight(height);
        const win = BrowserWindow.fromWebContents(e.sender);
        if (h !== null && win && win === appWindows.reminderWindow.window)
            fitReminder(win, h, runtime.service.settings.reminderPosition);
    });
}
