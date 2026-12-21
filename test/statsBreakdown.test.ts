import { describe, expect, it } from 'vitest';

import { meetingStats, type StatsPeriod, statsPeriod } from '../src/shared/stats';
import { type CalendarEvent } from '../src/shared/types';

import { at, ev, NOW, stats, time, WEEK, WEEK_WORK_HOURS, WORKDAY } from './statsFixtures';

describe('most often with', () => {
    const org = (name: string, email?: string) => ({ organizer: name, organizerEmail: email });

    it('ranks the organizers by hours, then by meetings, then by name', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11), org('Мария Соколова', 'm.sokolova@example.com')),
            ev(at(6, 10), at(6, 11), org('Мария Соколова', 'm.sokolova@example.com')),
            ev(at(7, 10), at(7, 12), org('Алексей Петров', 'a.petrov@example.com')),
            ev(at(8, 10), at(8, 11), org('Ольга Васильева', 'o.vasilieva@example.com')),
            ev(at(9, 10), at(9, 11), org('Борис Жуков', 'b.zhukov@example.com')),
        ]);
        // Мария and Алексей both have two hours: more meetings wins. Ольга and Борис tie on both, so the name decides.
        expect(s.people.map((p) => [p.name, p.hours, p.meetings])).toEqual([
            ['Мария Соколова', 2, 2],
            ['Алексей Петров', 2, 1],
            ['Борис Жуков', 1, 1],
            ['Ольга Васильева', 1, 1],
        ]);
    });

    it('is one person even when the server spells the name differently, and falls back to the name with no address', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11), org('Мария Соколова', 'M.Sokolova@example.com')),
            ev(at(5, 12), at(5, 13), org('Соколова Мария', 'm.sokolova@example.com')),
            ev(at(6, 10), at(6, 11), org('Павел Никитин')),
            ev(at(6, 12), at(6, 13), org('павел никитин')),
        ]);
        expect(s.people.map((p) => [p.key, p.meetings])).toEqual([
            ['m.sokolova@example.com', 2],
            ['павел никитин', 2],
        ]);
    });

    it('keeps the person’s own meetings apart: there is nobody else on them to count', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11), { isOrganizer: true, responseType: 'organizer' }),
            ev(at(5, 14), at(5, 15, 30), { responseType: 'organizer' }),
            ev(at(6, 10), at(6, 11), org('Мария Соколова', 'm.sokolova@example.com')),
        ]);
        expect(s.ownMeetings).toBe(2);
        expect(s.ownHours).toBeCloseTo(2.5);
        expect(s.people.map((p) => p.name)).toEqual(['Мария Соколова']);
        expect(s.meetings).toBe(3); // they are still meetings, and still hours
    });

    it('skips a meeting whose organizer the server did not name', () => {
        const s = stats([ev(at(5, 10), at(5, 11)), ev(at(5, 12), at(5, 13), org(' '.repeat(3)))]);
        expect(s.meetings).toBe(2);
        expect(s.people).toEqual([]);
    });
});

describe('where the meetings happen and what was answered', () => {
    it('groups by platform, with "no link" for a meeting that has none', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11), {
                joinUrl: 'https://teams.microsoft.com/l/meetup-join/x',
                platform: 'teams',
            }),
            ev(at(5, 12), at(5, 14), { joinUrl: 'https://a.zoom.us/j/1', platform: 'zoom' }),
            ev(at(6, 10), at(6, 11), {
                joinUrl: 'https://teams.microsoft.com/l/meetup-join/y',
                platform: 'teams',
            }),
            ev(at(6, 12), at(6, 13), { location: 'Переговорная «Байкал»' }),
        ]);
        expect(s.platforms.map((p) => [p.platform, p.hours, p.meetings])).toEqual([
            ['teams', 2, 2],
            ['zoom', 2, 1],
            ['none', 1, 1],
        ]);
    });

    it('groups by the response, counting a meeting of your own as "organizer"', () => {
        const s = stats([
            ev(at(5, 10), at(5, 11)),
            ev(at(5, 12), at(5, 13), { responseType: 'tentative' }),
            ev(at(6, 10), at(6, 11), { isOrganizer: true, responseType: 'notResponded' }),
            ev(at(6, 12), at(6, 13), { responseType: 'notResponded' }),
        ]);
        const pairs = s.responses.map((r): [string, number] => [r.response, r.meetings]);
        expect(pairs.toSorted((a, b) => a[0].localeCompare(b[0]))).toEqual([
            ['accepted', 1],
            ['notResponded', 1],
            ['organizer', 1],
            ['tentative', 1],
        ]);
    });
});

describe('a period with nothing in it', () => {
    it('answers zeros instead of dividing by zero', () => {
        const s = stats([]);
        expect([
            s.meetings,
            s.hours,
            s.busyHours,
            s.avgMinutes,
            s.backToBack,
            s.allDayDays,
            s.ownMeetings,
        ]).toEqual([0, 0, 0, 0, 0, 0, 0]);
        expect(s.shareOfWork).toBe(0);
        expect(s.freeWorkHours).toBe(WEEK_WORK_HOURS);
        expect(s.longestDay).toBeNull();
        expect(s.people).toEqual([]);
        expect(s.platforms).toEqual([]);
        expect(s.responses).toEqual([]);
        for (const n of [s.hours, s.shareOfWork, s.avgMinutes, s.freeWorkHours])
            expect(Number.isFinite(n)).toBe(true);
    });

    it('answers zeros for a period with no working hours at all, and for an empty period', () => {
        const weekend: StatsPeriod = {
            kind: 'thisWeek',
            start: new Date(2026, 9, 10).getTime(),
            end: new Date(2026, 9, 12).getTime(),
        };
        const s = stats([ev(at(10, 12), at(10, 13))], weekend);
        expect(s.workHours).toBe(0);
        expect(s.shareOfWork).toBe(0); // no division by zero
        expect(s.freeWorkHours).toBe(0);
        expect(s.hours).toBeCloseTo(1);
        const empty = stats([ev(at(5, 10), at(5, 11))], {
            kind: 'thisWeek',
            start: WEEK.start,
            end: WEEK.start,
        });
        expect(empty.days).toEqual([]);
        expect(empty.meetings).toBe(0);
        expect(empty.shareOfWork).toBe(0);
    });
});

describe('a period packed with meetings', () => {
    it('stays fast on a few thousand of them', () => {
        const period = statsPeriod('last4Weeks', NOW);
        const day0 = new Date(period.start);
        const many: CalendarEvent[] = [];
        for (let i = 0; i < 4000; i++) {
            const start = new Date(
                day0.getFullYear(),
                day0.getMonth(),
                day0.getDate() + (i % 28),
                8 + (i % 10),
                (i % 2) * 30,
            );
            many.push(
                ev(start.toISOString(), new Date(start.getTime() + 45 * 60_000).toISOString(), {
                    organizer: `Человек ${i % 50}`,
                    organizerEmail: `p${i % 50}@example.com`,
                }),
            );
        }
        // Repeats and meetings that cross midnight are the expensive shapes: they are in here too.
        for (let i = 0; i < 1000; i++)
            many.push(many[i], ev(at(5 + (i % 5), 23), at(6 + (i % 5), 1)));
        expect(time(() => meetingStats(many, period, WORKDAY))).toBeLessThan(500);
        const s = meetingStats(many, period, WORKDAY);
        expect(s.meetings).toBe(5000);
        expect(s.people).toHaveLength(50);
    });
});
