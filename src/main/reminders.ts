// Decides when to show the "meeting starts in N minutes" window. Pure scheduling logic lives in
// `dueReminders` (unit-tested); the class wires it to a timer.
import { relevantTimed, startOf } from '../shared/events';
import { type CalendarEvent } from '../shared/types';

/** Meetings starting within 10 minutes of each other are shown in one reminder. */
const CLUSTER_WINDOW_MS = 10 * 60_000;
/** A reminder missed while asleep still shows if the meeting started less than this ago. */
const LATE_GRACE_MS = 5 * 60_000;

export const reminderKey = (e: CalendarEvent) => `${e.id}|${e.start}`;

export function dueReminders(
    events: CalendarEvent[],
    now: Date,
    leadMinutes: number | ((e: CalendarEvent) => number),
    shown: Set<string>,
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
    // Fold in meetings that start soon after the first one, even if their own time has not come.
    const cluster = relevantTimed(events).filter((e) => {
        const s = startOf(e).getTime();
        return (
            s >= first &&
            s - first <= CLUSTER_WINDOW_MS &&
            !shown.has(reminderKey(e)) &&
            s > now.getTime() - LATE_GRACE_MS
        );
    });
    return cluster.toSorted((a, b) => a.start.localeCompare(b.start));
}

export class ReminderScheduler {
    private shown = new Set<string>();
    private snoozedUntil = new Map<string, number>();
    private timer?: NodeJS.Timeout;

    constructor(
        private getEvents: () => CalendarEvent[],
        private getLead: () => number | ((e: CalendarEvent) => number),
        private show: (events: CalendarEvent[]) => void,
        private missed?: (events: CalendarEvent[]) => void,
        private wasRecorded?: (event: CalendarEvent) => boolean,
    ) {}

    start() {
        this.timer = setInterval(() => this.tick(), 10_000);
        this.tick();
    }

    reset() {
        this.shown.clear();
        this.snoozedUntil.clear();
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
    }

    tick(now = new Date()) {
        for (const [key, until] of this.snoozedUntil) {
            if (now.getTime() >= until) {
                this.snoozedUntil.delete(key);
                this.shown.delete(key);
            }
        }
        const events = this.getEvents();
        const lead = this.getLead();
        const missed = relevantTimed(events).filter((e) => {
            const age = now.getTime() - startOf(e).getTime();
            return (
                age >= LATE_GRACE_MS &&
                age < 86_400_000 &&
                !this.shown.has(reminderKey(e)) &&
                !this.wasRecorded?.(e) &&
                (typeof lead === 'number' ? lead : lead(e)) >= 0
            );
        });
        if (this.missed && missed.length) {
            for (const e of missed) this.shown.add(reminderKey(e));
            this.missed(missed);
        }
        const due = dueReminders(events, now, lead, this.shown).filter(
            (e) => !this.snoozedUntil.has(reminderKey(e)),
        );
        if (!due.length) return;
        for (const e of due) this.shown.add(reminderKey(e));
        this.show(due);
    }

    /** Show these meetings again after `minutes` (but no later than their start). */
    snooze(events: CalendarEvent[], minutes: number, now = new Date()) {
        for (const e of events) {
            const until = Math.min(now.getTime() + minutes * 60_000, startOf(e).getTime());
            this.snoozedUntil.set(reminderKey(e), Math.max(until, now.getTime() + 30_000));
        }
    }
}
