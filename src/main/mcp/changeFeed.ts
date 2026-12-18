// Change feed for get_changes: diffs consecutive calendar views by event id, in memory only.
import { randomUUID } from 'node:crypto';

import { type CalendarEvent } from '../../shared/types';

export type FeedChangeKind = 'event_created' | 'event_updated' | 'event_removed';

export interface FeedChange {
    seq: number;
    at: string;
    type: FeedChangeKind;
    eventId: string;
    event?: CalendarEvent;
    was?: CalendarEvent;
    changed?: string[];
}

interface StoredChange {
    seq: number;
    at: number;
    change: FeedChange;
}

const CAPACITY = 500;
const LIFETIME_MS = 24 * 3_600_000;

function changedFields(before: CalendarEvent, after: CalendarEvent): string[] {
    const changed: string[] = [];
    if (
        before.start !== after.start ||
        before.end !== after.end ||
        before.isAllDay !== after.isAllDay
    )
        changed.push('time');
    if (before.title !== after.title) changed.push('title');
    if ((before.location ?? '') !== (after.location ?? '')) changed.push('location');
    if (before.responseType !== after.responseType) changed.push('my_response');
    if (before.isCancelled !== after.isCancelled) changed.push('cancelled');
    if (
        (before.showAs ?? '') !== (after.showAs ?? '') ||
        (before.isPrivate ?? false) !== (after.isPrivate ?? false)
    )
        changed.push('other');
    return changed;
}

/**
 * Keeps the last changes so a client can catch up by cursor. The first observation after start or
 * a reset is not reported as changes: it only seeds the baseline.
 */
export class ChangeFeed {
    private seq = 0;
    private seen = false;
    private baseline = new Map<string, CalendarEvent>();
    private changes: StoredChange[] = [];
    /** Last opaque id handed to a client per raw meeting, so a removal can name the same id. */
    private readonly knownIds = new Map<string, string>();
    /** Cursor epoch: any restart or reset makes old cursors unusable. */
    private epoch = randomUUID();

    /** Starts from scratch: old cursors will see `reset`. */
    reset(): void {
        this.epoch = randomUUID();
        this.seq = 0;
        this.seen = false;
        this.baseline.clear();
        this.changes = [];
        this.knownIds.clear();
    }

    /** Remembers the opaque id a tool gave a meeting, to repeat it in a later change. */
    rememberId(rawId: string, publicId: string): void {
        this.knownIds.delete(rawId);
        this.knownIds.set(rawId, publicId);
        if (this.knownIds.size > CAPACITY) {
            const oldest = this.knownIds.keys().next().value;
            if (oldest !== undefined) this.knownIds.delete(oldest);
        }
    }

    publicIdOf(rawId: string): string | undefined {
        return this.knownIds.get(rawId);
    }

    /** Records the difference between the previous view and `events`. */
    observe(events: readonly CalendarEvent[], now = Date.now()): void {
        if (!this.seen) {
            this.seen = true;
            this.baseline = new Map(events.map((e) => [e.id, e]));
            return;
        }
        const next = new Map(events.map((e) => [e.id, e]));
        for (const [id, event] of next) {
            const before = this.baseline.get(id);
            if (!before) {
                this.push(now, { type: 'event_created', eventId: id, event });
                continue;
            }
            const fields = changedFields(before, event);
            if (fields.length)
                this.push(now, {
                    type: 'event_updated',
                    eventId: id,
                    event,
                    was: before,
                    changed: fields,
                });
        }
        for (const [id, event] of this.baseline) {
            if (!next.has(id)) this.push(now, { type: 'event_removed', eventId: id, was: event });
        }
        this.baseline = next;
    }

    private push(at: number, change: Omit<FeedChange, 'seq' | 'at'>): void {
        this.seq += 1;
        this.changes.push({
            seq: this.seq,
            at,
            change: { seq: this.seq, at: new Date(at).toISOString(), ...change },
        });
        const cutoff = at - LIFETIME_MS;
        while (this.changes.length > CAPACITY || (this.changes[0] && this.changes[0].at < cutoff))
            this.changes.shift();
    }

    cursor(seq = this.seq): string {
        return `${this.epoch}:${seq}`;
    }

    /** Parses a cursor of this epoch; null means it is not valid here (the feed was reset). */
    parse(cursor: string): number | null {
        const [epoch, seqText] = cursor.split(':', 2);
        if (epoch !== this.epoch) return null;
        const seq = Number(seqText);
        if (!Number.isInteger(seq) || seq < 0 || seq > this.seq) return null;
        return seq;
    }

    firstSeq(): number {
        return this.changes[0]?.seq ?? this.seq + 1;
    }

    read(
        since: string | undefined,
        limit: number,
    ): {
        cursor: string;
        reset: boolean;
        resetReason?: 'restarted' | 'expired' | 'no_cursor';
        changes: FeedChange[];
        hasMore: boolean;
    } {
        if (!since) {
            return {
                cursor: this.cursor(),
                reset: true,
                resetReason: 'no_cursor',
                changes: [],
                hasMore: false,
            };
        }
        const seq = this.parse(since);
        if (seq === null) {
            return {
                cursor: this.cursor(),
                reset: true,
                resetReason: 'restarted',
                changes: [],
                hasMore: false,
            };
        }
        if (seq < this.firstSeq() - 1) {
            return {
                cursor: this.cursor(),
                reset: true,
                resetReason: 'expired',
                changes: [],
                hasMore: false,
            };
        }
        const matched = this.changes.filter((entry) => entry.seq > seq);
        const page = matched.slice(0, limit);
        const lastSeq = page.at(-1)?.seq ?? seq;
        return {
            cursor: this.cursor(lastSeq),
            reset: false,
            changes: page.map((entry) => entry.change),
            hasMore: matched.length > limit,
        };
    }
}
