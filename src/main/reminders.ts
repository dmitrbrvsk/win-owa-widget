// Decides when to show the "meeting starts in N minutes" window. Pure scheduling logic lives in
// `dueReminders` (unit-tested); the class wires it to a timer.
import { createHash } from 'node:crypto';

import { relevantTimed, startOf } from '../shared/events';
import { MAX_CALENDAR_EVENTS } from '../shared/limits';
import { type CalendarEvent } from '../shared/types';

/** Meetings starting at most this far apart may share one reminder. */
const CLUSTER_WINDOW_MS = 10 * 60_000;
/** A reminder missed while asleep still shows if the meeting started less than this ago. */
const LATE_GRACE_MS = 5 * 60_000;
const RETENTION_MS = 86_400_000;

const reminderIdentity = Symbol('reminderIdentity');
type ReminderEvent = CalendarEvent & { [reminderIdentity]?: string };

export function withReminderIdentity(event: CalendarEvent, identity: string): CalendarEvent {
    const tagged: ReminderEvent = { ...event, [reminderIdentity]: identity };
    return tagged;
}

export const reminderKey = (e: ReminderEvent) => `${e[reminderIdentity] ?? e.id}|${e.start}`;

export function dueReminders(
    events: CalendarEvent[],
    now: Date,
    leadMinutes: number | ((e: CalendarEvent) => number),
    shown: Pick<ReadonlySet<string>, 'has'>,
): CalendarEvent[] {
    if (typeof leadMinutes === 'number' && leadMinutes < 0) return [];
    const due = relevantTimed(events)
        .filter((e) => !shown.has(reminderKey(e)))
        .filter((e) => {
            const start = startOf(e).getTime();
            const minutes = typeof leadMinutes === 'number' ? leadMinutes : leadMinutes(e);
            const lead = minutes * 60_000;
            return (
                minutes >= 0 &&
                now.getTime() >= start - lead &&
                now.getTime() < start + LATE_GRACE_MS
            );
        })
        .toSorted((a, b) => a.start.localeCompare(b.start));
    if (!due.length || typeof leadMinutes === 'function') return due;
    const first = startOf(due[0]).getTime();
    // Fold in meetings that start soon after the first one, even if their own time has not come. A folded
    // meeting is not announced again, so one that starts later than the lead time keeps its own reminder:
    // with "1 minute before", 10:00 must not swallow the reminder of 10:10.
    const window = Math.min(CLUSTER_WINDOW_MS, leadMinutes * 60_000);
    const cluster = relevantTimed(events).filter((e) => {
        const s = startOf(e).getTime();
        return (
            s >= first &&
            s - first <= window &&
            !shown.has(reminderKey(e)) &&
            s > now.getTime() - LATE_GRACE_MS
        );
    });
    return cluster.toSorted((a, b) => a.start.localeCompare(b.start));
}

export interface ReminderDecision {
    expiresAt: number;
    snoozedUntil?: number;
}

export type ReminderState = Map<string, ReminderDecision>;

interface ReminderPersistence {
    load: () => ReminderState;
    save: (state: ReminderState) => void;
}

export function decisionKey(key: string): string {
    return createHash('sha256').update(key).digest('hex');
}

interface ReminderOptions {
    missed?: (events: CalendarEvent[]) => void;
    recorded?: () => ReadonlySet<string>;
    previousDecision?: (event: CalendarEvent) => ReminderDecision | undefined;
    persistence?: ReminderPersistence;
}

export class ReminderScheduler {
    private state?: ReminderState;
    private readonly pending = new Map<string, number>();
    private timer?: NodeJS.Timeout;

    constructor(
        private getEvents: () => CalendarEvent[],
        private getLead: () => number | ((e: CalendarEvent) => number),
        private show: (
            events: CalendarEvent[],
            acknowledge: (events: CalendarEvent[]) => void,
        ) => void,
        private options: ReminderOptions = {},
    ) {}

    start() {
        if (this.timer) return;
        this.timer = setInterval(() => this.tick(), 10_000);
        this.tick();
    }

    reset() {
        this.state = undefined;
        this.pending.clear();
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = undefined;
    }

    private load(): ReminderState {
        this.state ??= this.options.persistence?.load() ?? new Map();
        return this.state;
    }

    private persist(state: ReminderState) {
        if (state.size > MAX_CALENDAR_EVENTS) {
            const oldest = [...state].toSorted(([, a], [, b]) => a.expiresAt - b.expiresAt);
            for (const [key] of oldest.slice(0, state.size - MAX_CALENDAR_EVENTS))
                state.delete(key);
        }
        this.options.persistence?.save(state);
    }

    private finish(state: ReminderState, events: CalendarEvent[]) {
        for (const event of events) {
            const key = decisionKey(reminderKey(event));
            this.pending.delete(key);
            state.set(key, { expiresAt: startOf(event).getTime() + RETENTION_MS });
        }
        this.persist(state);
    }

    private previousDecision(event: CalendarEvent, time: number) {
        const previous = this.options.previousDecision?.(event);
        return previous && previous.expiresAt > time ? previous : undefined;
    }

    private history(
        events: CalendarEvent[],
        state: ReminderState,
        time: number,
        lead: number | ((event: CalendarEvent) => number),
    ) {
        const recorded = this.options.recorded?.();
        const shown = new Set<string>();
        const repeats: CalendarEvent[] = [];
        for (const event of events) {
            const start = startOf(event).getTime();
            if (start <= time - RETENTION_MS || start > time + 60 * 60_000 + CLUSTER_WINDOW_MS)
                continue;
            const key = reminderKey(event);
            const digest = decisionKey(key);
            const decision = state.get(digest) ?? this.previousDecision(event, time);
            if (this.pending.has(digest) || decision || recorded?.has(key)) shown.add(key);
            // An explicit snooze has its own deadline, even when the meeting has started.
            const until = decision?.snoozedUntil;
            if (
                until !== undefined &&
                time >= until &&
                time < until + LATE_GRACE_MS &&
                time < Date.parse(event.end) &&
                !this.pending.has(digest) &&
                (typeof lead === 'number' ? lead : lead(event)) >= 0
            )
                repeats.push(event);
        }
        return { shown, repeats };
    }

    tick(now = new Date()) {
        const state = this.load();
        const time = now.getTime();
        const before = state.size;
        for (const [key, until] of this.pending) if (time >= until) this.pending.delete(key);
        for (const [key, entry] of state) if (time >= entry.expiresAt) state.delete(key);
        if (before !== state.size) this.persist(state);

        const events = this.getEvents();
        const lead = this.getLead();
        const { shown, repeats } = this.history(events, state, time, lead);
        const missed = relevantTimed(events).filter((e) => {
            const age = time - startOf(e).getTime();
            return (
                age >= LATE_GRACE_MS &&
                age < RETENTION_MS &&
                !shown.has(reminderKey(e)) &&
                (typeof lead === 'number' ? lead : lead(e)) >= 0
            );
        });
        if (this.options.missed && missed.length) {
            this.finish(state, missed);
            this.options.missed(missed);
        }
        const due = dueReminders(events, now, lead, shown);
        if (repeats.length) {
            due.push(...relevantTimed(repeats));
            due.sort((a, b) => a.start.localeCompare(b.start));
        }
        if (!due.length) return;
        for (const e of due)
            this.pending.set(
                decisionKey(reminderKey(e)),
                Math.max(time, startOf(e).getTime()) + LATE_GRACE_MS,
            );
        this.show(due, (delivered) => {
            if (state !== this.state) return;
            const fresh = delivered.filter((e) => this.pending.has(decisionKey(reminderKey(e))));
            if (fresh.length) this.finish(state, fresh);
        });
    }

    /** Show these meetings again after `minutes`, while they are still active. */
    snooze(events: CalendarEvent[], minutes: number, now = new Date()) {
        const state = this.load();
        for (const e of events) {
            const start = startOf(e).getTime();
            const until = now.getTime() + minutes * 60_000;
            const key = decisionKey(reminderKey(e));
            this.pending.delete(key);
            state.set(key, {
                expiresAt: start + RETENTION_MS,
                snoozedUntil: until < Date.parse(e.end) ? until : undefined,
            });
        }
        this.persist(state);
    }
}
