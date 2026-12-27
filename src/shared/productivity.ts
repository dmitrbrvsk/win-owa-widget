import { localCalendarRange, weekStart } from './availability';
import {
    addDays,
    eventsOnDay,
    isEffectivelyCancelled,
    pendingInvitations,
    relevantTimed,
} from './events';
import { busySpans, freeWindows, type Span, workdaySpan } from './free-time';
import { type Workday } from './timeline';
import {
    type CalendarEvent,
    type CreateMeetingPrefill,
    type Snapshot,
    type SyncState,
} from './types';

export type CalendarMode = 'day' | 'week' | 'month';

export function overviewDays(day: Date, mode: Exclude<CalendarMode, 'day'>): Date[] {
    const first = weekStart(mode === 'week' ? day : new Date(day.getFullYear(), day.getMonth(), 1));
    const end = new Date(day.getFullYear(), day.getMonth() + 1, 1);
    const count = mode === 'week' ? 7 : Math.ceil(calendarDaysBetween(first, end) / 7) * 7;
    return Array.from({ length: count }, (_, i) => addDays(first, i));
}

function calendarDaysBetween(a: Date, b: Date): number {
    return (
        (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
            Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
        86_400_000
    );
}

export function moveCalendar(day: Date, mode: CalendarMode, direction: number): Date {
    return mode === 'month'
        ? new Date(day.getFullYear(), day.getMonth() + direction, 1)
        : addDays(day, direction * (mode === 'week' ? 7 : 1));
}

/** The synchronized calendar is bounded; a blank date outside it is not evidence of availability. */
export function dateIsLoaded(day: Date, sync: SyncState, demo: boolean): boolean {
    if (!demo && !sync.lastSuccess) return false;
    const { start, end } = localCalendarRange(new Date(sync.lastSuccess ?? Date.now()));
    return day >= start && day < end;
}

// Free time includes every account. During refresh the aggregate status omits lastSuccess,
// but each account retains the range of its last successful sync.
export function calendarDayLoaded(day: Date, { accounts, sync, demo }: Snapshot): boolean {
    return accounts?.length
        ? accounts.every((account) => dateIsLoaded(day, account, demo))
        : dateIsLoaded(day, sync, demo);
}

/** Meetings are counted among the `shown` ones; time is free only if it is free in `all`. */
export function dayBriefing(
    shown: CalendarEvent[],
    day: Date,
    workday: Workday,
    now: Date,
    all = shown,
) {
    const timed = relevantTimed(eventsOnDay(shown, day)).toSorted(
        (a, b) => Date.parse(a.start) - Date.parse(b.start),
    );
    const work = workdaySpan(day, workday);
    const busyWithinWork = (events: CalendarEvent[]) =>
        busySpans(eventsOnDay(events, day), day).reduce(
            (sum, span) =>
                sum + Math.max(0, Math.min(span.end, work.end) - Math.max(span.start, work.start)),
            0,
        );
    let overlaps = 0;
    let previousEnd = -Infinity;
    for (const event of timed) {
        if (Date.parse(event.start) < previousEnd) overlaps += 1;
        previousEnd = Math.max(previousEnd, Date.parse(event.end));
    }
    return {
        count: timed.length,
        busyMinutes: Math.round(busyWithinWork(shown) / 60_000),
        freeMinutes: Math.max(
            0,
            Math.round((work.end - work.start - busyWithinWork(all)) / 60_000),
        ),
        first: timed[0],
        overlaps,
        pending: pendingInvitations(shown, now).length,
        nextFree: freeWindows(all, day, workday, now)[0],
    };
}

/** Conservative local suggestion: all-day entries may be OOF, so don't propose booking over them. */
export function hasBlockingAllDay(events: CalendarEvent[], day: Date) {
    return eventsOnDay(events, day).some(
        (e) =>
            e.isAllDay &&
            e.showAs !== 'free' &&
            !isEffectivelyCancelled(e) &&
            e.responseType !== 'declined',
    );
}

export function focusSlot(
    events: CalendarEvent[],
    day: Date,
    workday: Workday,
    now: Date,
    minutes: number,
): Span | undefined {
    if (![30, 60, 90, 120].includes(minutes)) return undefined;
    if (hasBlockingAllDay(events, day)) return undefined;
    const first = freeWindows(events, day, workday, now, minutes)[0];
    return first && { start: first.start, end: first.start + minutes * 60_000 };
}

export function focusPrefill(slot: Span, title: string): CreateMeetingPrefill {
    return {
        title,
        start: new Date(slot.start).toISOString(),
        end: new Date(slot.end).toISOString(),
        attendees: [],
        optional: [],
    };
}

export function canSuggestFocus(
    day: Date,
    now: Date,
    sync: SyncState,
    demo: boolean,
    syncMinutes: number,
): boolean {
    return (
        dateIsLoaded(day, sync, demo) &&
        (demo ||
            (sync.phase === 'ok' &&
                !!sync.lastSuccess &&
                now.getTime() - Date.parse(sync.lastSuccess) <=
                    Math.max(5, syncMinutes * 2) * 60_000))
    );
}

/** The configured working hours, in the shape the day calculations take. */
export const workdayOf = (snap: Snapshot): Workday => ({
    startHour: snap.settings.workdayStartHour,
    endHour: snap.settings.workdayEndHour,
});

export const isoTime = (ms: number) => new Date(ms).toISOString();
