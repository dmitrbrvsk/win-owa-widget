import { type ChangeEntry, currentChanges } from '../shared/changeCenter';
import { type EventChange } from '../shared/changes';
import { type CalendarEvent } from '../shared/types';

class ChangeCenter {
    private serial = 0;
    private entries: ChangeEntry[] = [];

    add(changes: EventChange[]) {
        const latest = new Map(this.entries.map((e) => [e.id, e]));
        for (const { kind, event, was, venue } of changes) {
            const { id } = event;
            const before = was && { start: was.start, end: was.end, isAllDay: was.isAllDay };
            latest.delete(id);
            this.serial += 1;
            latest.set(id, {
                id,
                accountId: event.accountId,
                token: this.serial,
                kind,
                before,
                venue,
            });
        }
        this.entries = [...latest.values()].slice(-200);
    }

    list(events: CalendarEvent[], now: Date) {
        this.entries = currentChanges(this.entries, events, now).map((c) => c.entry);
        return this.entries.toReversed();
    }

    /** A stale window cannot clear a newer change for the same meeting. */
    dismiss(tokens: unknown) {
        if (!Array.isArray(tokens) || tokens.length > 200 || !tokens.every(Number.isSafeInteger))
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
