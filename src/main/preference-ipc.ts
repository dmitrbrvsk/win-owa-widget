import {
    app,
    BrowserWindow,
    type IpcMainInvokeEvent,
    type MessageBoxOptions,
    shell,
} from 'electron';

import { dict, type Lang } from '../shared/i18n-common';
import { IPC } from '../shared/types';
import { privacyPolicyUrl, type WelcomeChoices } from '../shared/welcome';

import { type CalendarService } from './calendar-service';
import { SlidingWindow } from './meeting-gate';
import { type UpdateNotifications } from './update-notifications';

interface Dependencies {
    handle: <A extends unknown[]>(
        channel: string,
        fn: (e: IpcMainInvokeEvent, ...args: A) => unknown,
    ) => void;
    settings: () => BrowserWindow | undefined;
    welcome: () => BrowserWindow | undefined;
    service: CalendarService;
    updates: UpdateNotifications;
    askNative: (options: MessageBoxOptions, parent: BrowserWindow) => Promise<number>;
    language: () => Lang;
}

// Installed and portable copies share a profile. Starting either must leave the Windows entry alone.
export function syncLoginItem(previous: boolean, enabled: boolean) {
    if (previous !== enabled && app.isPackaged)
        app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] });
}

function isChoices(value: unknown): value is WelcomeChoices {
    return (
        !!value &&
        typeof value === 'object' &&
        'launchAtLogin' in value &&
        typeof value.launchAtLogin === 'boolean' &&
        'checkUpdates' in value &&
        typeof value.checkUpdates === 'boolean'
    );
}

export function registerPreferenceIpc({
    handle,
    settings,
    welcome,
    service,
    updates,
    askNative,
    language,
}: Dependencies) {
    const prompts = new SlidingWindow(3, 60_000);
    async function approved(parent: BrowserWindow, enabled: boolean) {
        if (!enabled || updates.state().enabled) return true;
        const now = Date.now();
        if (!prompts.allows(now)) throw new Error('Повторите запрос позже');
        prompts.take(now);
        const t = dict(language());
        const answer = await askNative(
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
            parent,
        );
        return answer === 1;
    }

    handle(IPC.setUpdateNotifications, async (e, enabled) => {
        const parent = settings();
        if (!parent || BrowserWindow.fromWebContents(e.sender) !== parent)
            throw new Error('Настройка доступна в окне настроек');
        if (typeof enabled !== 'boolean') throw new TypeError('Invalid update preference');
        if ((await approved(parent, enabled)) && parent === settings() && !parent.isDestroyed())
            updates.setEnabled(enabled);
    });
    handle(IPC.finishWelcome, async (e, _openSettings, choices) => {
        const parent = welcome();
        if (!parent || BrowserWindow.fromWebContents(e.sender) !== parent)
            throw new Error('Invalid welcome window');
        if (choices !== undefined) {
            if (service.settings.welcomeDone || !isChoices(choices))
                throw new TypeError('Invalid welcome choices');
            if (
                !(await approved(parent, choices.checkUpdates)) ||
                parent !== welcome() ||
                parent.isDestroyed()
            )
                return;
            service.setLaunchAtLogin(choices.launchAtLogin);
            updates.setEnabled(choices.checkUpdates);
        }
        parent.close();
    });
    handle(IPC.openPrivacyPolicy, (e) => {
        const parent = BrowserWindow.fromWebContents(e.sender);
        if (!parent || (parent !== settings() && parent !== welcome()))
            throw new Error('Invalid privacy policy window');
        return shell.openExternal(privacyPolicyUrl(language()));
    });
}
