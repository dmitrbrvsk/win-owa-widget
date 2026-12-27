import { BrowserWindow } from 'electron';

import { type AccountDraft, accountDraft } from '../shared/accounts';
import { serverKey } from '../shared/server-url';
import { IPC } from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { snapshot } from './app-snapshot';
import { appWindows, windowAccounts } from './app-windows';
import { handle } from './ipc-handlers';
import { askNative, prompts } from './meeting-dialogs';
import { refreshMini } from './mini-window';

export const accountSettings = (e: Electron.IpcMainInvokeEvent) => {
    if (
        !runtime.accounts ||
        !appWindows.settingsWin ||
        BrowserWindow.fromWebContents(e.sender) !== appWindows.settingsWin
    )
        throw new Error('Откройте настройки аккаунтов');
    return runtime.accounts;
};

export function registerAccountIpc() {
    handle(IPC.addAccount, async (e, raw: AccountDraft) => {
        const registry = accountSettings(e);
        const draft = accountDraft(raw);
        if (
            !(await prompts.confirmServerChange(
                serverKey(draft.settings.serverUrl),
                appWindows.settingsWin ?? undefined,
            ))
        )
            throw new Error('Подключение отменено');
        accountSettings(e);
        const id = registry.add(raw);
        refreshMini();
        windowAccounts.set(e.sender, { id });
        e.sender.send(IPC.snapshot, snapshot(e.sender));
        return id;
    });
    handle(IPC.renameAccount, (e, id, label, color) => accountSettings(e).rename(id, label, color));
    handle(IPC.setPrimaryAccount, (e, id) => {
        accountSettings(e).setPrimary(id);
        refreshMini();
    });
    handle(IPC.removeAccount, async (e, id) => {
        const registry = accountSettings(e);
        const profile = registry.profile(id);
        const en = uiLang() === 'en';
        const label = profile.label || profile.settings.username || profile.settings.serverUrl;
        const answer = await askNative(
            {
                type: 'warning',
                title: 'OWA Widget',
                message: en
                    ? 'Remove this account from OWA Widget?'
                    : 'Удалить этот аккаунт из OWA Widget?',
                detail:
                    label +
                    (en
                        ? '\nIts local data and MCP access will be removed.'
                        : '\nЛокальные данные и доступ MCP будут удалены.'),
                buttons: en ? ['Cancel', 'Remove'] : ['Отмена', 'Удалить'],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            },
            appWindows.settingsWin ?? undefined,
        );
        if (answer !== 1) return;
        accountSettings(e);
        windowAccounts.delete(e.sender);
        registry.remove(profile.id);
    });
    handle(IPC.setAccountVisible, (_e, id, visible) => runtime.accounts?.setVisible(id, visible));
    handle(IPC.showAllAccounts, () => runtime.accounts?.showAll());
    handle(IPC.selectAccount, (e, id) => {
        if (!runtime.accounts) return;
        const win = BrowserWindow.fromWebContents(e.sender);
        if (
            !win ||
            ![
                appWindows.settingsWin,
                appWindows.createWin,
                appWindows.availabilityWin,
                appWindows.statsWin,
                appWindows.mail?.window,
                appWindows.calendarWin,
            ].includes(win) ||
            (win === appWindows.createWin && appWindows.pendingPrefill?.editId)
        )
            throw new Error('Выбор аккаунта недоступен');
        const profile = runtime.accounts.profile(id);
        windowAccounts.set(e.sender, { id: profile.id });
        e.sender.send(IPC.snapshot, snapshot(e.sender));
    });
}
