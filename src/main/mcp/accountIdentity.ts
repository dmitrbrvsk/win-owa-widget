import { type CalendarAccounts } from '../calendarAccounts';
import { type CalendarService } from '../calendarService';

/** Which mailbox acts, for a native dialog: label, login and server. */
export function accountIdentity(
    calendar: CalendarService,
    accounts?: CalendarAccounts,
    accountId?: string,
): string {
    const { username, serverUrl, useWindowsAuth } = calendar.settings.account;
    const label = accounts?.summaries().find((entry) => entry.id === accountId)?.label ?? username;
    return [
        ...new Set([label, useWindowsAuth ? 'Windows SSO' : username, serverUrl].filter(Boolean)),
    ].join(' · ');
}
