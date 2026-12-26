import { weekStart } from './availability';

export const HOUR_MS = 3_600_000;

const DAY_MS = 86_400_000;

export const STATS_PERIODS = [
    'thisWeek',
    'lastWeek',
    'last4Weeks',
    'thisMonth',
    'lastMonth',
] as const;

export type StatsPeriodKind = (typeof STATS_PERIODS)[number];

/** One request covers the whole period, so the period is kept to what a single calendar view may carry. */
export const MAX_STATS_DAYS = 60;

export interface StatsPeriod {
    kind: StatsPeriodKind;
    /** Local instants as ms since the epoch; the period is half-open, [start, end). */
    start: number;
    end: number;
}

const shiftDays = (d: Date, days: number) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

/**
 * The three periods the window offers, as local midnights (built with the Date constructor, so a
 * week with a daylight-saving switch in it is 167 or 169 hours long, not "7 × 24").
 * "Last 4 weeks" is this week and the three before it.
 */
export function statsPeriod(kind: StatsPeriodKind, now: Date): StatsPeriod {
    if (kind === 'thisMonth' || kind === 'lastMonth') {
        const offset = kind === 'lastMonth' ? -1 : 0;
        return {
            kind,
            start: new Date(now.getFullYear(), now.getMonth() + offset, 1).getTime(),
            end: new Date(now.getFullYear(), now.getMonth() + offset + 1, 1).getTime(),
        };
    }
    const monday = weekStart(now);
    const nextMonday = shiftDays(monday, 7);
    if (kind === 'lastWeek')
        return { kind, start: shiftDays(monday, -7).getTime(), end: monday.getTime() };
    if (kind === 'last4Weeks')
        return { kind, start: shiftDays(monday, -21).getTime(), end: nextMonday.getTime() };
    return { kind, start: monday.getTime(), end: nextMonday.getTime() };
}

export interface StatsDay {
    /** Local midnight of the day. */
    date: number;
    weekend: boolean;
    /** Hours of timed meetings on this day: only the part inside both the day and the period. */
    hours: number;
    /** Timed meetings that touch this day. */
    meetings: number;
    /** All-day entries covering this day; they never add to `hours`. */
    allDay: number;
    /** Working hours this day contributes, from the settings; 0 on a weekend. */
    workHours: number;
}

export interface StatsWorkday {
    workdayStartHour: number;
    workdayEndHour: number;
}

/** The part of [aStart, aEnd) that also lies in [bStart, bEnd), in milliseconds. */
export const overlapMs = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
    Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));

/** The slice of one day that belongs to the period, and the working hours inside that slice. */
interface DayBounds {
    start: number;
    end: number;
    workStart: number;
    workEnd: number;
}

export function buildDays(
    period: StatsPeriod,
    workday: StatsWorkday,
): { days: StatsDay[]; bounds: DayBounds[] } {
    const fromHour = Math.max(0, Math.min(23, Math.round(workday.workdayStartHour)));
    const toHour = Math.max(fromHour + 1, Math.min(24, Math.round(workday.workdayEndHour)));
    const days: StatsDay[] = [];
    const bounds: DayBounds[] = [];
    const first = new Date(period.start);
    let day = new Date(first.getFullYear(), first.getMonth(), first.getDate());
    // The period is capped before it gets here; the day count guards a broken one from looping on.
    while (day.getTime() < period.end && days.length < MAX_STATS_DAYS) {
        const next = shiftDays(day, 1);
        const weekday = day.getDay();
        const weekend = weekday === 0 || weekday === 6;
        const start = Math.max(day.getTime(), period.start);
        const end = Math.min(next.getTime(), period.end);
        const workStart = Math.max(
            start,
            new Date(day.getFullYear(), day.getMonth(), day.getDate(), fromHour).getTime(),
        );
        // A weekend is not working time: its window is empty, so meetings on it count as hours but not as "busy at work".
        const workEnd = weekend
            ? workStart
            : Math.max(
                  workStart,
                  Math.min(
                      end,
                      new Date(day.getFullYear(), day.getMonth(), day.getDate(), toHour).getTime(),
                  ),
              );
        days.push({
            date: day.getTime(),
            weekend,
            hours: 0,
            meetings: 0,
            allDay: 0,
            workHours: (workEnd - workStart) / HOUR_MS,
        });
        bounds.push({ start, end, workStart, workEnd });
        day = next;
    }
    return { days, bounds };
}

/** Index of the day whose slice holds `at`; the days are consecutive, so the guess is off by at most one. */
export function dayAt(bounds: readonly DayBounds[], at: number): number {
    if (!bounds.length) return 0;
    let i = Math.floor((at - bounds[0].start) / DAY_MS);
    i = Math.max(0, Math.min(bounds.length - 1, i));
    while (i > 0 && bounds[i].start > at) i -= 1;
    while (i + 1 < bounds.length && bounds[i].end <= at) i += 1;
    return i;
}
