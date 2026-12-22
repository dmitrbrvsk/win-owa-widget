import { app, BrowserWindow } from 'electron';

import { IPC } from '../shared/types';
import { parseHeight, parseMinutes } from '../shared/validate';

import { runtime } from './appRuntime';
import { appWindows } from './appWindows';
import { handle, listen } from './ipcHandlers';
import { hidePopup } from './popupWindow';
import { fitReminder } from './windows';

export function registerWindowIpc() {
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
        if (h !== null && win && win === appWindows.reminderWindow.window) fitReminder(win, h);
    });
}
