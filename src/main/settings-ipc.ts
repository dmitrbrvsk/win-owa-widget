import { BrowserWindow } from 'electron';

import { IPC, type SettingsUpdate } from '../shared/types';

import { accountSettings } from './account-ipc';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { calendarContext, calendarFor } from './calendar-context';
import { registerCertificateIpc } from './certificate-ipc';
import { handle } from './ipc-handlers';
import { askNative, prompts } from './meeting-dialogs';

export function registerSettingsIpc() {
    handle(IPC.saveSettings, async (e, update, source) => {
        if (runtime.accounts) accountSettings(e);
        const { calendar, check } = calendarContext(e.sender, source);
        const next = calendar.serverChangeOf(update);
        if (
            next &&
            !(await prompts.confirmServerChange(
                next,
                BrowserWindow.fromWebContents(e.sender) ?? undefined,
            ))
        ) {
            throw new Error('Смена сервера отменена: адрес не изменён');
        }
        check();
        return calendar.applySettings(update as SettingsUpdate, async () => {
            const allowed = await prompts.confirmAuthenticationRetry(
                BrowserWindow.fromWebContents(e.sender) ?? undefined,
            );
            check();
            return allowed;
        });
    });
    handle(IPC.testConnection, async (e, update, source) => {
        if (runtime.accounts) accountSettings(e);
        const { calendar, check, checkSelection } = calendarContext(e.sender, source);
        const next = runtime.accounts ? null : calendar.serverChangeOf(update);
        if (
            next &&
            !(await prompts.confirmServerChange(
                next,
                BrowserWindow.fromWebContents(e.sender) ?? undefined,
            ))
        ) {
            return {
                ok: false,
                message: 'Проверка отменена: подключение к новому серверу не подтверждено',
            };
        }
        check();
        const result = await calendar.testConnection(
            update as SettingsUpdate,
            (progress) => {
                if (e.sender.isDestroyed()) return;
                try {
                    check();
                } catch {
                    return;
                }
                e.sender.send(IPC.connectionProgress, progress);
            },
            async () => {
                const allowed = await prompts.confirmAuthenticationRetry(
                    BrowserWindow.fromWebContents(e.sender) ?? undefined,
                );
                check();
                return allowed;
            },
        );
        checkSelection();
        return result;
    });
    registerCertificateIpc({
        handle,
        accounts: runtime.accounts,
        calendarContext,
        popup: () => appWindows.popup,
        settings: () => appWindows.settingsWin,
        askNative,
    });
    handle(IPC.clearCache, (e) => calendarFor(e.sender).clearCache());
}
