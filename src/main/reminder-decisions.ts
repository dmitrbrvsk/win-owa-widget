import { type ExtraHistory, reminderLead } from '../shared/meeting-extras';
import { type CalendarEvent } from '../shared/types';

import { MIGRATED_ACCOUNT_ID } from './account-profiles';
import { runtime } from './app-runtime';
import { calendarEvents, eventOwner, extrasOwner, groupEvents } from './calendar-context';
import { loadReminderState } from './reminder-storage';
import { decisionKey, reminderKey } from './reminders';

export function recordReminders(
    events: CalendarEvent[],
    status: ExtraHistory['status'],
    displayConfirmed?: true,
) {
    const { privacyMode } = runtime.service.settings;
    for (const [owner, group] of groupEvents(events, eventOwner)) {
        runtime.extras.record(
            owner,
            group.map((e) => ({
                key: `reminder|${reminderKey(e)}`,
                title: privacyMode ? '' : e.title.slice(0, 500),
                at: new Date().toISOString(),
                kind: 'reminder',
                status,
                displayConfirmed,
            })),
        );
    }
}

export const reminderStorageOwner = () =>
    runtime.accounts ? 'calendar-accounts-v1' : extrasOwner();

export function previousReminderDecisions() {
    const registry = runtime.accounts;
    if (!registry?.has(MIGRATED_ACCOUNT_ID)) return;
    const owner = extrasOwner(registry.calendar(MIGRATED_ACCOUNT_ID));
    const legacy = loadReminderState(owner);
    return (event: CalendarEvent) => {
        if (event.accountId !== MIGRATED_ACCOUNT_ID || eventOwner(event) !== owner) return;
        const raw = registry.sourceId(event.id);
        return raw ? legacy.get(decisionKey(`${raw}|${event.start}`)) : undefined;
    };
}

export function recordedReminders() {
    if (!runtime.accounts) return runtime.extras.reminderKeys(extrasOwner());
    const recorded = new Set<string>();
    for (const [owner, events] of groupEvents(calendarEvents(), eventOwner)) {
        const history = runtime.extras.reminderKeys(owner);
        for (const key of history) recorded.add(key);
        for (const event of events) {
            const raw = runtime.accounts.sourceId(event.id);
            if (raw && history.has(`${raw}|${event.start}`)) recorded.add(reminderKey(event));
        }
    }
    return recorded;
}

export function reminderMinutesForEvents() {
    const { reminderMinutes } = runtime.service.settings;
    const registry = runtime.accounts;
    const owners = registry
        ? registry.summaries().map(({ id }) => extrasOwner(registry.calendar(id)))
        : [extrasOwner()];
    if (owners.every((owner) => !runtime.extras.preferences(owner).smart)) return reminderMinutes;
    return (event: CalendarEvent) => {
        const preferences = runtime.extras.preferences(eventOwner(event));
        return preferences.smart
            ? reminderLead(event, preferences, reminderMinutes)
            : reminderMinutes;
    };
}
