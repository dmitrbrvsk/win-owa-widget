import { afterAll, beforeAll } from 'vitest';

import {
    meetingStats,
    type StatsPeriod,
    statsPeriod,
    type StatsWorkday,
} from '../src/shared/stats';
import { type CalendarEvent } from '../src/shared/types';

// Local times are made with the Date constructor, so the tests run in a fixed zone: the same
// answers on a developer machine and on CI. (Moscow has no daylight saving.)
const realTZ = process.env.TZ;

beforeAll(() => {
    process.env.TZ = 'Europe/Moscow';
});

afterAll(() => {
    if (realTZ === undefined) delete process.env.TZ;
    else process.env.TZ = realTZ;
});

export const time = (fn: () => unknown) => {
    const t = performance.now();
    fn();
    return performance.now() - t;
};

/** Wednesday 7 October 2026, 12:00; the week of the 5th (a Monday) is "this week". */
export const NOW = new Date(2026, 9, 7, 12);

export const WEEK = statsPeriod('thisWeek', NOW);

export const WORKDAY: StatsWorkday = { workdayStartHour: 8, workdayEndHour: 20 };

/** 8:00–20:00 on five weekdays. */
export const WEEK_WORK_HOURS = 60;

let seq = 0;

/** October 2026 as a local instant: `at(5, 10)` is Monday the 5th at 10:00. */
export const at = (day: number, hour: number, minute = 0) =>
    new Date(2026, 9, day, hour, minute).toISOString();

export function ev(start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent {
    seq += 1;
    return {
        id: `e${seq}`,
        title: 'Встреча',
        start,
        end,
        isAllDay: false,
        platform: 'generic',
        isCancelled: false,
        isOrganizer: false,
        responseType: 'accepted',
        categories: [],
        isRecurring: false,
        ...extra,
    };
}

export const stats = (
    events: CalendarEvent[],
    period: StatsPeriod = WEEK,
    workday: StatsWorkday = WORKDAY,
) => meetingStats(events, period, workday);

export const dayOf = (s: ReturnType<typeof stats>, day: number) => s.days[day - 5];
