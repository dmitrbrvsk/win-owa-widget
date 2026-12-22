import { describe, expect, it } from 'vitest';

import { buildGrid, slotCount, weekStart, weekWindow } from '../src/shared/availability';

import { time } from './availabilityFixtures';
import { combine, DAY, grid, hhmm, OPTS, person, WEEK } from './gridFixtures';

describe('weeks', () => {
    it('start on Monday, whatever day is asked', () => {
        for (const d of [5, 6, 7, 8, 9, 10, 11])
            expect(weekStart(new Date(2026, 9, d)).getTime()).toBe(DAY(5));
        expect(weekStart(new Date(2026, 9, 12)).getTime()).toBe(DAY(12));
        expect(weekWindow(new Date(2026, 9, 7))).toEqual({
            start: new Date(2026, 9, 5),
            end: new Date(2026, 9, 12),
        });
    });

    it('a week across a daylight saving switch is an hour longer or shorter, and still ends on Monday midnight', () => {
        process.env.TZ = 'Europe/Berlin';
        try {
            const fall = weekWindow(new Date(2026, 9, 21)); // 25 October: the clocks go back
            expect((fall.end.getTime() - fall.start.getTime()) / 3_600_000).toBe(169);
            expect(slotCount(fall.start.getTime(), fall.end.getTime())).toBe(338);
            const spring = weekWindow(new Date(2026, 2, 25)); // 29 March: forward
            expect((spring.end.getTime() - spring.start.getTime()) / 3_600_000).toBe(167);
            expect(spring.end.getDay()).toBe(1);
            // The grid keeps real time: a 25-hour Sunday has the repeated hour twice.
            const g = buildGrid(
                fall.start.getTime(),
                fall.end.getTime(),
                [{ email: 'a@x.ru', digits: '0'.repeat(338) }],
                { workdayStartHour: 0, workdayEndHour: 24, showWeekends: true },
            );
            expect(g.days).toHaveLength(7);
            expect(g.days[6].count).toBe(50);
            expect(g.days[0].count).toBe(48);
        } finally {
            process.env.TZ = 'Europe/Moscow';
        }
    });
});

describe('the grid', () => {
    it('shows the workday only: 08:00-20:00 is 24 slots a day, five days when weekends are hidden', () => {
        const g = grid([person('a@x.ru')]);
        expect(g.days).toHaveLength(5);
        expect(g.days.every((d) => d.count === 24 && !d.weekend)).toBe(true);
        expect(g.slots).toHaveLength(120);
        expect(hhmm(g.slots[0].start)).toBe('08:00');
        expect(hhmm(g.slots[23].end)).toBe('20:00');
        expect(g.slots[0].digit).toBe(16); // 08:00 is the 17th half hour of Monday
        expect(g.people[0].cells).toHaveLength(120);
    });

    it('can show the weekend, marked, and follows the workday hours of the settings', () => {
        const g = grid([person('a@x.ru')], {
            showWeekends: true,
            workdayStartHour: 9,
            workdayEndHour: 18,
        });
        expect(g.days.map((d) => d.weekend)).toEqual([
            false,
            false,
            false,
            false,
            false,
            true,
            true,
        ]);
        expect(g.days.every((d) => d.count === 18)).toBe(true);
        expect(hhmm(g.slots[0].start)).toBe('09:00');
        expect(hhmm(g.slots[17].end)).toBe('18:00');
    });

    it('maps the digits to statuses and keeps the slot order', () => {
        const statusAt = new Map([
            [DAY(5, 8), '1'],
            [DAY(5, 8, 30), '2'],
            [DAY(5, 9), '3'],
            [DAY(5, 9, 30), '4'],
            [DAY(5, 10), '7'],
        ]);
        const g = grid([person('a@x.ru', (s) => statusAt.get(s) ?? '0')]);
        expect(g.people[0].cells.slice(0, 6)).toEqual([
            'tentative',
            'busy',
            'oof',
            'nodata',
            'nodata',
            'free',
        ]);
    });

    it('a person the server could not answer for is no data everywhere; missing digits are no data too', () => {
        const g = grid([
            person('a@x.ru', () => '0', { failed: true }),
            { email: 'b@x.ru', digits: '00' },
        ]);
        expect(g.people[0].failed).toBe(true);
        expect(g.people[0].cells.every((c) => c === 'nodata')).toBe(true);
        expect(g.people[1].cells.slice(0, 2)).toEqual(['nodata', 'nodata']);
    });

    it('carries the subject of the meeting that decides a busy slot, and none for free time', () => {
        const events = [
            {
                start: new Date(DAY(5, 10)).toISOString(),
                end: new Date(DAY(5, 11)).toISOString(),
                status: 'tentative' as const,
                subject: 'Maybe',
            },
            {
                start: new Date(DAY(5, 10, 30)).toISOString(),
                end: new Date(DAY(5, 11, 30)).toISOString(),
                status: 'busy' as const,
                subject: 'Plan',
            },
            {
                start: new Date(DAY(5, 14)).toISOString(),
                end: new Date(DAY(5, 15)).toISOString(),
                status: 'busy' as const,
            },
        ];
        const span = (from: number, to: number, digit: string) => (s: number) =>
            s >= from && s < to ? digit : '0';
        const g = grid([
            person(
                'a@x.ru',
                combine(
                    span(DAY(5, 10), DAY(5, 11), '1'),
                    span(DAY(5, 10, 30), DAY(5, 11, 30), '2'),
                    span(DAY(5, 14), DAY(5, 15), '2'),
                ),
                { events },
            ),
        ]);
        const at = (h: number, m = 0) => g.slots.findIndex((s) => s.start === DAY(5, h, m));
        expect(g.people[0].notes[at(10)]).toBe('Maybe');
        expect(g.people[0].notes[at(10, 30)]).toBe('Plan'); // busy outranks tentative
        expect(g.people[0].notes[at(11)]).toBe('Plan');
        expect(g.people[0].notes[at(11, 30)]).toBeUndefined();
        expect(g.people[0].notes[at(14)]).toBeUndefined(); // the server sent no subject
    });

    it('survives an empty window, odd hours and hostile events', () => {
        expect(buildGrid(10, 10, [], OPTS).slots).toEqual([]);
        expect(
            buildGrid(WEEK.start.getTime(), WEEK.end.getTime(), [], {
                workdayStartHour: 20,
                workdayEndHour: 8,
                showWeekends: false,
            }).slots.length,
        ).toBeGreaterThan(0);
        const g = grid([
            person('a@x.ru', () => '0', {
                events: [
                    { start: 'x', end: 'y', status: 'busy', subject: 's' },
                    {
                        start: new Date(0).toISOString(),
                        end: new Date(1e15).toISOString(),
                        status: 'busy',
                        subject: 'all',
                    },
                ],
            }),
        ]);
        expect(g.people[0].notes.every((x) => x === 'all' || x === undefined)).toBe(true);
        expect(
            time(() =>
                buildGrid(
                    WEEK.start.getTime(),
                    WEEK.start.getTime() + 1e13,
                    [person('a@x.ru')],
                    OPTS,
                ),
            ),
        ).toBeLessThan(1000); // the window is capped
    });
});
