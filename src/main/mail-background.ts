import { mailToast } from '../shared/mail-toasts';
import { type AppSettings } from '../shared/types';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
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
                    {},
                    { group: toastGroup(id), accountId: id },
                );
        },
        changed: () => {},
    });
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
