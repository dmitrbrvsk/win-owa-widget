import {
    type Delivery,
    dueTime,
    type Letter,
    type OutboxItem,
    parseLetter,
} from '../shared/outbox';

import { NotSent } from './notSent';

export interface Entry {
    id: string;
    letter: Letter;
    due: number;
    status: OutboxItem['status'];
}

export function parseEntries(raw: unknown): Entry[] {
    if (!Array.isArray(raw) || raw.length > 50) throw new Error('Invalid outbox');
    const ids = new Set<string>();
    return raw.map((entry: Entry) => {
        if (
            !entry ||
            typeof entry.id !== 'string' ||
            !entry.id ||
            ids.has(entry.id) ||
            !Number.isSafeInteger(entry.due) ||
            !['waiting', 'sending', 'unknown', 'failed'].includes(entry.status)
        )
            throw new Error('Invalid outbox entry');
        ids.add(entry.id);
        return {
            id: entry.id,
            due: entry.due,
            status: entry.status,
            letter: parseLetter(entry.letter),
        };
    });
}

const summary = ({ letter, id, due, status }: Entry): OutboxItem => ({
    id,
    due,
    status,
    to: letter.to,
    ...(letter.cc.length ? { cc: letter.cc } : {}),
    subject: letter.subject,
});

const RETRY_MIN = 30_000;
const RETRY_MAX = 300_000;

export class Outbox {
    private active?: string;
    /** Kept in memory only: after a restart the first attempt does not have to wait. */
    private readonly retries = new Map<string, { at: number; delay: number }>();
    private entries: Entry[];

    constructor(
        initial: Entry[],
        private readonly save: (entries: Entry[]) => void,
    ) {
        // A crash between submission and receipt must never cause a duplicate.
        this.entries = initial.map((e) =>
            e.status === 'sending' ? { ...e, status: 'unknown' } : e,
        );
    }

    private commit(next: Entry[]) {
        this.save(next);
        this.entries = next;
    }
    list() {
        return this.entries.map(summary);
    }

    enqueue(input: Delivery, now = Date.now()) {
        const letter = parseLetter(input);
        const due = dueTime(input, now);
        if (this.entries.length >= 50) throw new Error('Outbox full / Очередь заполнена');
        const entry: Entry = { id: crypto.randomUUID(), letter, due, status: 'waiting' };
        this.commit([...this.entries, entry].toSorted((a, b) => a.due - b.due));
        return summary(entry);
    }

    cancel(id: string) {
        const item = this.entries.find((e) => e.id === id);
        if (!item || item.status === 'sending' || id === this.active)
            throw new Error('Too late to cancel / Отмена уже невозможна');
        this.commit(this.entries.filter((e) => e !== item));
        this.retries.delete(id);
        return item.letter;
    }

    private nextDue(now: number) {
        return this.entries.find(
            (e) =>
                e.status === 'waiting' &&
                e.due <= now &&
                !((this.retries.get(e.id)?.at ?? 0) > now),
        );
    }

    hasDue(now = Date.now()) {
        return !this.active && !!this.nextDue(now);
    }

    async dispatch(send: (mail: Letter) => Promise<void>, now = Date.now()) {
        if (this.active) return;
        const entry = this.nextDue(now);
        if (!entry) return;
        const withStatus = (status: Entry['status']) =>
            this.entries.map((e) => (e.id === entry.id ? { ...e, status } : e));
        // Persist the claim before starting any I/O. Cancellation wins until this point.
        this.commit(withStatus('sending'));
        this.active = entry.id;
        try {
            await send(entry.letter);
            this.commit(this.entries.filter((e) => e.id !== entry.id));
            this.retries.delete(entry.id);
            return 'sent';
        } catch (error) {
            const reason = error instanceof NotSent ? error.reason : undefined;
            if (reason === 'offline') {
                const previous = this.retries.get(entry.id)?.delay ?? RETRY_MIN / 2;
                const delay = Math.min(previous * 2, RETRY_MAX);
                this.retries.set(entry.id, { at: now + delay, delay });
            }
            const status = error instanceof NotSent ? 'failed' : 'unknown';
            try {
                this.commit(withStatus(reason ? 'waiting' : status));
            } catch {
                // The durable claim already prevents a retry after restart. Don't leave
                // the UI stuck on "sending" if the final write failed.
                this.entries = withStatus('unknown');
                return 'unknown';
            }
            return reason ? undefined : status;
        } finally {
            this.active = undefined;
        }
    }
}
