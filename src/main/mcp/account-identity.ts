import { type AppSettings } from '../../shared/types';
import { type CalendarAccounts } from '../calendar-accounts';
import { type CalendarService } from '../calendar-service';

/** Which mailbox acts, for a native dialog: label, login and server. */
export function mailIdentity(account: AppSettings['account'], label?: string): string {
    const { username, serverUrl, useWindowsAuth } = account;
    return [
        ...new Set([label, useWindowsAuth ? 'Windows SSO' : username, serverUrl].filter(Boolean)),
    ].join(' · ');
}

export function accountIdentity(
    calendar: CalendarService,
    accounts?: CalendarAccounts,
    accountId?: string,
): string {
    const { account } = calendar.settings;
    const label = accounts?.summaries().find((entry) => entry.id === accountId)?.label;
    return mailIdentity(account, label ?? account.username);
}
