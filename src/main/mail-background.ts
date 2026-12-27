import { type AppSettings } from '../shared/types';

import { runtime } from './app-runtime';
import { type CalendarAccounts } from './calendar-accounts';
import { type CalendarService } from './calendar-service';
import { MailWatch, type WatchedAccount } from './mail-watch';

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

const available = ({ mailEnabled, privacyMode }: AppSettings) => mailEnabled && !privacyMode;

/** Checks for new mail after each calendar sync, which already paces itself and backs off. */
export function connectMail(lifecycle: CalendarAccounts | CalendarService) {
    const watch = new MailWatch({
        accounts: watchedAccounts,
        enabled: () => available(runtime.service.settings),
        arrived: () => {},
        changed: () => {},
    });
    lifecycle.on('synced', (accountId?: string) => {
        void watch.check(accountId);
    });
    lifecycle.on('settings', (before: AppSettings, after: AppSettings) => {
        if (!available(after)) watch.clear();
        else if (!available(before)) watch.checkAll();
    });
    // A reassigned profile is another mailbox: nothing of the former one may stay.
    lifecycle.on('accountChanged', (id: string) => watch.forget(runtime.accounts ? id : ''));
    runtime.accounts?.on('removed', (id: string) => watch.forget(id));
}
