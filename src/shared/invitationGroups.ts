import { type CalendarEvent } from './types';

/** Preserve first-seen order. Unrelated mailboxes and unknown series are always independent. */
export function invitationGroups<T>(
    items: T[],
    invitation: (item: T) => CalendarEvent | undefined,
) {
    const groups: T[][] = [];
    const series = new Map<string, T[]>();
    for (const item of items) {
        const event = invitation(item);
        if (!event?.isRecurring || !event.seriesId?.trim()) {
            groups.push([item]);
            continue;
        }
        const key = JSON.stringify([event.accountId, event.seriesId]);
        const group = series.get(key);
        if (group) group.push(item);
        else {
            const first = [item];
            groups.push(first);
            series.set(key, first);
        }
    }
    return groups;
}
