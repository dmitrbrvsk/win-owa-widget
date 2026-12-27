import { type AvailabilityStatus } from './types';

export const SLOT_MINUTES = 30;

export const SLOT_MS = SLOT_MINUTES * 60_000;

export const MAX_PEOPLE = 20;

/** A week at 30 minutes is 336 characters; this is the most a server answer may carry per person. */
export const MAX_DIGITS = 20_000;

export const MAX_RANGE_DAYS = 14;

export const MAX_EVENTS_PER_PERSON = 500;

export const MAX_SUBJECT = 120;

export const DURATIONS = [15, 30, 45, 60, 75, 90, 120, 180] as const;

const LOCAL_DAYS_BACK = 7;

const LOCAL_DAYS_AHEAD = 30;

/** Calendar dates at the start and exclusive end of the window requested from Exchange. */
export function localCalendarRange(day: Date) {
    const year = day.getFullYear();
    const month = day.getMonth();
    const date = day.getDate();
    return {
        start: new Date(year, month, date - LOCAL_DAYS_BACK),
        end: new Date(year, month, date + LOCAL_DAYS_AHEAD + 1),
    };
}

/** Lunch is avoided, slightly: the hour in which most people eat. */
export const LUNCH = { startMin: 12 * 60, endMin: 13 * 60 };

// ---------- Digits ----------

const STATUSES: readonly AvailabilityStatus[] = ['free', 'tentative', 'busy', 'oof', 'nodata'];

/** Exchange's MergedFreeBusy digits: 0 free, 1 tentative, 2 busy, 3 out of office, 4 no data. Anything else is no data. */
export function statusOfDigit(c: string | undefined): AvailabilityStatus {
    if (c?.length !== 1) return 'nodata';
    const i = c.codePointAt(0)! - 48;
    return i >= 0 && i < STATUSES.length ? STATUSES[i] : 'nodata';
}

export function digitOfStatus(s: AvailabilityStatus): string {
    return String(STATUSES.indexOf(s));
}

// ---------- Weeks ----------

/** Monday 00:00 (local) of the week that contains `d`. */
export function weekStart(d: Date): Date {
    const back = (d.getDay() + 6) % 7;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
}

/**
 * The week a search opens on: the current one while its working days still have hours ahead, otherwise
 * the next, so that a Friday evening does not report that nobody has time.
 */
export function firstOpenWeek(now: Date, workdayEndHour: number): Date {
    const monday = weekStart(now);
    const [year, month, date] = [monday.getFullYear(), monday.getMonth(), monday.getDate()];
    return now < new Date(year, month, date + 4, workdayEndHour)
        ? monday
        : new Date(year, month, date + 7);
}

/** The week as a request window: Monday 00:00 up to the next Monday 00:00 (a DST week is 167 or 169 hours long). */
export function weekWindow(d: Date): { start: Date; end: Date } {
    const start = weekStart(d);
    return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7) };
}

/** Number of characters a window carries at the slot length. */
export function slotCount(
    windowStart: number,
    windowEnd: number,
    slotMinutes = SLOT_MINUTES,
): number {
    const n = Math.ceil((windowEnd - windowStart) / (slotMinutes * 60_000));
    const most = Math.ceil((MAX_RANGE_DAYS * 24 * 60) / slotMinutes) + 2; // two extra for the hour a DST switch adds
    return Number.isFinite(n) ? Math.max(0, Math.min(n, most)) : 0;
}
