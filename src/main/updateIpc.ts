import {
    type BrowserWindow,
    type IpcMainInvokeEvent,
    type MessageBoxOptions,
    type WebContents,
} from 'electron';

import { IPC } from '../shared/types';

import { type AppUpdates } from './appUpdates';
import { SlidingWindow } from './meetingGate';

interface UpdateIpc {
    handle: <A extends unknown[]>(
        channel: string,
        fn: (event: IpcMainInvokeEvent, ...args: A) => unknown,
    ) => void;
    updates: AppUpdates;
    /** The native dialog belongs to the window that asked, so it cannot be stacked on another screen. */
    parent: (sender: WebContents) => BrowserWindow | undefined;
    askNative: (options: MessageBoxOptions, parent?: BrowserWindow) => Promise<number>;
}

/** Download and install of a new version: the window asks, the main process decides and confirms. */
export function registerUpdateIpc({ handle, updates, parent, askNative }: UpdateIpc) {
    let installing = false;
    const prompts = new SlidingWindow(3, 60_000);
    handle(IPC.checkForUpdates, () => updates.notifications.check());
    handle(IPC.openUpdatePage, (_e, version) => updates.open(version));
    handle(IPC.setUpdateNotifications, async (e, enabled) => {
        if (!updates.isSettingsSender(e.sender))
            throw new Error('Настройка доступна в окне настроек');
        if (typeof enabled !== 'boolean') throw new TypeError('Invalid update preference');
        if (enabled && !updates.notifications.state().enabled) {
            const now = Date.now();
            if (!prompts.allows(now)) throw new Error('Повторите запрос позже');
            prompts.take(now);
            const t = updates.text();
            if (
                (await askNative(
                    {
                        type: 'question',
                        title: 'OWA Widget',
                        message: t.updatesAuto,
                        detail: t.updatesAutoHint,
                        buttons: [t.cancel, t.updatesEnable],
                        defaultId: 0,
                        cancelId: 0,
                        noLink: true,
                    },
                    parent(e.sender),
                )) !== 1
            )
                return;
        }
        updates.notifications.setEnabled(enabled);
    });
    handle(IPC.deferUpdate, (_e, version, skip) => updates.notifications.defer(version, skip));
    handle(IPC.downloadUpdate, (_e, version) => updates.download(version));
    handle(IPC.installUpdate, async (e, version) => {
        // One confirmation across all windows, including the asynchronous checks after OK.
        if (installing) return;
        if (typeof version !== 'string' || !updates.ready(version))
            throw new Error('Обновление еще не загружено');
        const now = Date.now();
        if (!prompts.allows(now)) throw new Error('Повторите запрос позже');
        prompts.take(now);
        const t = updates.text();
        installing = true;
        try {
            const answer = await askNative(
                {
                    type: 'question',
                    title: 'OWA Widget',
                    message: t.updatesInstallConfirm(version),
                    detail: t.updatesInstallConfirmDetail,
                    buttons: [t.cancel, t.updatesInstallNow],
                    defaultId: 0,
                    cancelId: 0,
                    noLink: true,
                },
                parent(e.sender),
            );
            if (answer !== 1) return;
            if (!updates.ready(version)) throw new Error(t.updatesChanged);
            await updates.install(version);
        } finally {
            installing = false;
        }
    });
}
