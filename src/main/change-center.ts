import { type ChangeEntry, currentChanges } from '../shared/change-center';
import { type EventChange } from '../shared/changes';
import { type CalendarEvent } from '../shared/types';

const CHANGE_LIMIT = 200;

class ChangeCenter {
    private serial = 0;
    private entries: ChangeEntry[] = [];
    overflowExpiry = Infinity;

    add(changes: EventChange[]) {
        const first = this.serial + 1;
        const latest = new Map(this.entries.map((e) => [e.id, e]));
        for (const { kind, event, was, venue } of changes) {
            const { id } = event;
            const before = was && { start: was.start, end: was.end, isAllDay: was.isAllDay };
            const previous = latest.get(id);
            this.serial += 1;
            const entry: ChangeEntry = {
                id,
                accountId: event.accountId,
                token: this.serial,
                kind,
                before,
                venue,
            };
            // Merge only unread time and venue edits. Cancellation and a new invitation start fresh.
            if (
                (kind === 'moved' || kind === 'venue') &&
                (previous?.kind === 'moved' || previous?.kind === 'venue')
            ) {
                const original = previous.before;
                if (
                    previous.kind === 'moved' &&
                    original &&
                    (original.start !== event.start ||
                        original.end !== event.end ||
                        original.isAllDay !== event.isAllDay)
                ) {
                    entry.kind = 'moved';
                    entry.before = original;
                }
                if (previous.venue)
                    entry.venue = venue && previous.venue !== venue ? 'both' : previous.venue;
            }
            latest.set(id, entry);
        }
        this.entries = [...latest.values()];
        // A late toast failure must never restore a dismissed or superseded change.
        const last = this.serial;
        return (events: CalendarEvent[], id?: string) => {
            const pending = this.entries.filter(
                (entry) =>
                    entry.token >= first &&
                    entry.token <= last &&
                    (id === undefined || entry.id === id),
            );
            return currentChanges(pending, events, new Date()).length > 0;
        };
    }

    list(events: CalendarEvent[], now: Date) {
        // Keep at most one entry per live calendar item. Only the nearest page crosses IPC.
        const live = currentChanges(this.entries, events, now);
        this.entries = live.map((c) => c.entry);
        // Expiring a visible row frees a slot, expiring a hidden one changes the count.
        this.overflowExpiry =
            live.length > CHANGE_LIMIT
                ? live.reduce((end, row) => Math.min(end, Date.parse(row.event.end)), Infinity)
                : Infinity;
        const ordered = live.toSorted(
            (a, b) =>
                Date.parse(a.event.start) - Date.parse(b.event.start) ||
                b.entry.token - a.entry.token,
        );
        return {
            calendarChanges: ordered.slice(0, CHANGE_LIMIT).map((row) => row.entry),
            hiddenCalendarChanges: Math.max(0, live.length - CHANGE_LIMIT),
        };
    }

    /** A stale window cannot clear a newer change for the same meeting. */
    dismiss(tokens: unknown) {
        if (
            !Array.isArray(tokens) ||
            tokens.length > CHANGE_LIMIT ||
            !tokens.every(Number.isSafeInteger)
        )
            throw new Error('Invalid selection');
        const seen = new Set(tokens);
        this.entries = this.entries.filter((e) => !seen.has(e.token));
    }

    clear(accountId?: string) {
        this.entries = accountId
            ? this.entries.filter((entry) => entry.accountId !== accountId)
            : [];
        return this.entries.length;
    }
}

export const changeCenter = new ChangeCenter();
