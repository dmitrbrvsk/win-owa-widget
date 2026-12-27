import { mailToast } from '../shared/mail-toasts';
import { type AppSettings, IPC } from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { broadcast } from './broadcast';
import { type CalendarAccounts } from './calendar-accounts';
import { type CalendarService } from './calendar-service';
import { MailWatch, type WatchedAccount } from './mail-watch';
import { dismissToastGroup, showToast } from './toasts';

function watchedAccounts(): WatchedAccount[] {
    const { accounts } = runtime;
    if (!accounts) return [{ visible: true, mail: runtime.service.mail }];
    const summaries = accounts.summaries();
    return summaries.map(({ id, label, visible }) => ({
        id,
        visible,
        label: summaries.length > 1 ? label : undefined,
        mail: accounts.calendar(id).mail,
    }));
}

const toastGroup = (accountId = '') => `mail:${accountId}`;

const available = ({ mailEnabled, privacyMode }: AppSettings) => mailEnabled && !privacyMode;
/** Something outside the mail window shows what the check finds. */
const wanted = (settings: AppSettings) =>
    available(settings) && (settings.mailNotify || settings.mailTray);

/** The number goes with the snapshot; the windows that list letters read them again. */
function announce(accountId?: string) {
    broadcast();
    for (const window of [appWindows.popup, appWindows.mail?.window])
        if (window && !window.isDestroyed()) window.webContents.send(IPC.mailChanged, accountId);
}

/** Checks for new mail after each calendar sync, which already paces itself and backs off. */
export function connectMail(lifecycle: CalendarAccounts | CalendarService) {
    const watch = new MailWatch({
        accounts: watchedAccounts,
        enabled: () =>
            wanted(runtime.service.settings) ||
            (available(runtime.service.settings) && !!appWindows.mail?.window),
        arrived: ({ id, label }, fresh) => {
            if (runtime.service.settings.mailNotify)
                showToast(
                    mailToast(fresh, label, uiLang()),
                    {
                        onClick: () => {
                            appWindows.mail?.open({
                                accountId: id,
                                conversation: fresh.length === 1 ? fresh[0].id : undefined,
                            });
                        },
                    },
                    { group: toastGroup(id), accountId: id },
                );
        },
        changed: announce,
    });
    runtime.mailWatch = watch;
    lifecycle.on('synced', (accountId?: string) => {
        void watch.check(accountId);
    });
    lifecycle.on('settings', (before: AppSettings, after: AppSettings) => {
        if (!wanted(after)) {
            watch.clear();
            for (const { id } of watchedAccounts()) dismissToastGroup(toastGroup(id));
        } else if (!wanted(before)) watch.checkAll();
    });
    // A reassigned profile is another mailbox: nothing of the former one may stay.
    lifecycle.on('accountChanged', (id: string) => watch.forget(runtime.accounts ? id : ''));
    runtime.accounts?.on('removed', (id: string) => watch.forget(id));
}
