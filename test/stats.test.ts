import { describe, expect, it } from 'vitest';

import { MAX_STATS_DAYS, STATS_PERIODS, statsPeriod } from '../src/shared/stats';

import { at, dayOf, ev, NOW, stats, WEEK, WEEK_WORK_HOURS } from './statsFixtures';
// the week starts on the 5th

describe('the periods the window offers', () => {
    it('are whole weeks, from Monday, and say which dates they are', () => {
        expect(new Date(WEEK.start).getDate()).toBe(5);
        expect(new Date(WEEK.end).getDate()).toBe(12);
        const last = statsPeriod('lastWeek', NOW);
        expect([new Date(last.start).getDate(), new Date(last.end).getDate()]).toEqual([28, 5]);
        const four = statsPeriod('last4Weeks', NOW);
        expect(new Date(four.start).getDate()).toBe(14); // 14 September: this week and the three before it
        expect(new Date(four.end).getDate()).toBe(12);
        expect(Math.round((four.end - four.start) / 86_400_000)).toBe(28);
        for (const kind of STATS_PERIODS) {
            const p = statsPeriod(kind, NOW);
            expect(p.kind).toBe(kind);
            expect((p.end - p.start) / 86_400_000).toBeLessThanOrEqual(MAX_STATS_DAYS);
        }
    });

    it('builds one day per calendar day, with the working hours from the settings', () => {
        const week = stats([]);
        expect(week.days).toHaveLength(7);
        expect(week.days.filter((d) => d.weekend).map((d) => new Date(d.date).getDate())).toEqual([
            10, 11,
        ]);
        expect(week.workHours).toBe(WEEK_WORK_HOURS);
        expect(stats([], statsPeriod('last4Weeks', NOW)).days).toHaveLength(28);
        // A shorter workday is fewer working hours, and so a bigger share for the same meetings.
        expect(stats([], WEEK, { workdayStartHour: 9, workdayEndHour: 18 }).workHours).toBe(45);
    });
});

describe('hours and counts for a simple week', () => {
    const week = [
        ev(at(5, 10), at(5, 11)),
        ev(at(5, 14), at(5, 15, 30)),
        ev(at(6, 9), at(6, 10)),
        ev(at(7, 11), at(7, 12)),
    ];

    it('sums the hours, counts the meetings and averages their length', () => {
        const s = stats(week);
        expect(s.hours).toBeCloseTo(4.5);
        expect(s.busyHours).toBeCloseTo(4.5);
        expect(s.meetings).toBe(4);
        expect(s.avgMinutes).toBeCloseTo(67.5);
    });

    it('splits the hours over the days and names the busiest one', () => {
        const s = stats(week);
        expect(dayOf(s, 5).hours).toBeCloseTo(2.5);
        expect(dayOf(s, 5).meetings).toBe(2);
        expect(dayOf(s, 6).hours).toBeCloseTo(1);
        expect(dayOf(s, 8).hours).toBe(0);
        expect(s.longestDay?.date).toBe(new Date(2026, 9, 5).getTime());
        expect(s.longestDay?.hours).toBeCloseTo(2.5);
    });

    it('reports the share of working time and what is left free', () => {
        const s = stats(week);
        expect(s.busyWorkHours).toBeCloseTo(4.5);
        expect(s.shareOfWork).toBeCloseTo(4.5 / WEEK_WORK_HOURS);
        expect(s.freeWorkHours).toBeCloseTo(WEEK_WORK_HOURS - 4.5);
    });

    it('counts meetings outside working hours as hours, but not against the working day', () => {
        const s = stats([ev(at(5, 21), at(5, 22)), ev(at(10, 12), at(10, 13))]); // late evening and a Saturday
        expect(s.hours).toBeCloseTo(2);
        expect(s.busyWorkHours).toBe(0);
        expect(s.shareOfWork).toBe(0);
        expect(s.freeWorkHours).toBe(WEEK_WORK_HOURS);
    });

    it('counts time once when two meetings run at the same time, and the share with it', () => {
        const s = stats([ev(at(5, 10), at(5, 12)), ev(at(5, 11), at(5, 13))]);
        expect(s.hours).toBeCloseTo(4); // what the meetings add up to, as the day bar shows
        expect(s.busyHours).toBeCloseTo(3); // what they actually occupied
        expect(s.shareOfWork).toBeCloseTo(3 / WEEK_WORK_HOURS);
        expect(s.freeWorkHours).toBeCloseTo(WEEK_WORK_HOURS - 3);
    });
});

describe('meetings at the edges of the period', () => {
    it('splits a meeting that crosses midnight between the two days', () => {
        const s = stats([ev(at(5, 23), at(6, 1))]);
        expect(s.hours).toBeCloseTo(2);
        expect(s.meetings).toBe(1);
        expect(dayOf(s, 5).hours).toBeCloseTo(1);
        expect(dayOf(s, 6).hours).toBeCloseTo(1);
        // Both days show it, so a day's meeting count is "meetings that touch this day".
        expect([dayOf(s, 5).meetings, dayOf(s, 6).meetings]).toEqual([1, 1]);
        expect(s.busyWorkHours).toBe(0); // 23:00–01:00 is nobody's working time
    });

    it('counts only the part of a meeting that lies inside the period', () => {
        const before = ev(at(4, 22), at(5, 2)); // starts on Sunday, before the week
        const after = ev(at(11, 23), at(12, 1)); // ends on Monday, after the week
        const outside = ev(at(1, 10), at(1, 11));
        const s = stats([before, after, outside]);
        expect(s.meetings).toBe(2);
        expect(s.hours).toBeCloseTo(3); // 2 hours of the first, 1 of the second
        expect(dayOf(s, 5).hours).toBeCloseTo(2);
        expect(dayOf(s, 11).hours).toBeCloseTo(1);
        expect(s.days.reduce((a, d) => a + d.hours, 0)).toBeCloseTo(s.hours);
    });

    it('ignores a meeting that ends when the period starts, and one with no length', () => {
        expect(stats([ev(at(4, 20), at(5, 0))]).meetings).toBe(0);
        expect(stats([ev(at(5, 10), at(5, 10))]).meetings).toBe(0);
        expect(stats([ev(at(5, 11), at(5, 10))]).meetings).toBe(0);
        expect(stats([ev('not a date', at(5, 10))]).meetings).toBe(0);
    });
});

describe('all-day meetings', () => {
    const duty = ev(at(5, 0), at(7, 0), { isAllDay: true, title: 'Дежурство по релизу' });

    it('are counted as days, never as hours', () => {
        const s = stats([duty]);
        expect(s.hours).toBe(0);
        expect(s.meetings).toBe(0);
        expect(s.allDayMeetings).toBe(1);
        expect(s.allDayDays).toBe(2);
        expect(dayOf(s, 5).allDay).toBe(1);
        expect(dayOf(s, 6).allDay).toBe(1);
        expect(dayOf(s, 7).allDay).toBe(0);
        expect(s.longestDay).toBeNull();
        expect(s.shareOfWork).toBe(0);
    });

    it('do not inflate the hours of the timed meetings beside them', () => {
        const s = stats([duty, ev(at(5, 10), at(5, 11))]);
        expect(s.hours).toBeCloseTo(1);
        expect(s.meetings).toBe(1);
        expect(s.allDayDays).toBe(2);
        // An all-day entry has no organizer to credit and no platform to count.
        expect(s.platforms.reduce((a, p) => a + p.meetings, 0)).toBe(1);
    });

    it('count only the days of theirs that fall in the period', () => {
        const s = stats([ev(at(3, 0), at(6, 0), { isAllDay: true })]);
        expect(s.allDayDays).toBe(1);
    });
});

describe('what does not count', () => {
    it('leaves out cancelled meetings, by the flag and by the subject', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11), { isCancelled: true }),
            ev(at(5, 12), at(5, 13), { title: 'Отменено: Ретро' }),
            ev(at(5, 14), at(5, 15), { title: 'Canceled: Sync' }),
        ]);
        expect(s.meetings).toBe(0);
        expect(s.hours).toBe(0);
        expect(s.people).toEqual([]);
    });

    it('leaves out meetings the person declined', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11), { responseType: 'declined' }),
            ev(at(5, 12), at(5, 13)),
        ]);
        expect(s.meetings).toBe(1);
        expect(s.hours).toBeCloseTo(1);
        expect(s.responses.map((r) => r.response)).toEqual(['accepted']);
    });

    it('counts a repeated id once (a cached list and a fresh answer may both hold it)', () => {
        const one = ev(at(5, 10), at(5, 11));
        const same = { ...one, title: 'Та же встреча' };
        const s = stats([one, same, { ...one, start: at(5, 15), end: at(5, 17) }]);
        expect(s.meetings).toBe(1);
        expect(s.hours).toBeCloseTo(1);
        expect(dayOf(s, 5).meetings).toBe(1);
    });
});

describe('meetings back to back', () => {
    it('counts the ones that begin the moment another ends', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11)),
            ev(at(5, 11), at(5, 12)),
            ev(at(5, 14), at(5, 15)),
        ]);
        expect(s.backToBack).toBe(1);
        expect(s.meetings).toBe(3);
    });

    it('counts a chain of three as two, whatever order the list comes in', () => {
        const chain = [
            ev(at(6, 11), at(6, 12)),
            ev(at(6, 12), at(6, 12, 30)),
            ev(at(6, 10), at(6, 11)),
        ];
        expect(stats(chain).backToBack).toBe(2);
        expect(stats([...chain].toReversed()).backToBack).toBe(2);
    });

    it('is not fooled by a gap, by an overlap, or by a meeting on another day', () => {
        expect(stats([ev(at(5, 10), at(5, 11)), ev(at(5, 11, 15), at(5, 12))]).backToBack).toBe(0);
        expect(stats([ev(at(5, 10), at(5, 12)), ev(at(5, 11), at(5, 13))]).backToBack).toBe(0);
        expect(stats([ev(at(5, 10), at(5, 11)), ev(at(6, 11), at(6, 12))]).backToBack).toBe(0);
        // Three at once, two of which pick up exactly where a longer one ends.
        expect(
            stats([
                ev(at(5, 10), at(5, 12)),
                ev(at(5, 11), at(5, 12)),
                ev(at(5, 12), at(5, 13)),
                ev(at(5, 12), at(5, 12, 30)),
            ]).backToBack,
        ).toBe(2);
    });
});
