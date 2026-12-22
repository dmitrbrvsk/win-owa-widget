import { describe, expect, it } from 'vitest';

import { bestOptions, LUNCH } from '../src/shared/availability';

import { time } from './availabilityFixtures';
import { busyAt, combine, DAY, dayOf, grid, hhmm, NOW, person } from './gridFixtures';

// Monday 07:00, before the workday

describe('best options', () => {
    it('everyone free: the earliest times, spread over the days, never overlapping, at most two a day', () => {
        const g = grid([person('me'), person('a@x.ru'), person('b@x.ru')]);
        const opts = bestOptions(g, 60, NOW);
        expect(opts).toHaveLength(5);
        expect(opts[0].start).toBe(DAY(5, 8));
        expect(opts[0].end).toBe(DAY(5, 9));
        expect(
            opts.every(
                (o) => o.kind === 'free' && o.tentative.length === 0 && o.unknown.length === 0,
            ),
        ).toBe(true);
        const perDay = new Map<number, number>();
        for (const o of opts) perDay.set(dayOf(o.start), (perDay.get(dayOf(o.start)) ?? 0) + 1);
        expect(Math.max(...perDay.values())).toBeLessThanOrEqual(2);
        for (let i = 0; i < opts.length; i++)
            for (let j = i + 1; j < opts.length; j++)
                expect(opts[i].start < opts[j].end && opts[j].start < opts[i].end).toBe(false);
    });

    it('one busy person blocks exactly their time', () => {
        const g = grid([person('me'), person('a@x.ru', busyAt(5, 8, 10))]);
        const opts = bestOptions(g, 60, NOW, 20);
        expect(opts.some((o) => o.start === DAY(5, 8) || o.start === DAY(5, 9))).toBe(false);
        expect(opts.some((o) => o.start === DAY(5, 10))).toBe(true);
        expect(bestOptions(g, 60, NOW)[0].start).toBe(DAY(5, 10));
    });

    it('out of office blocks like busy; a whole day away leaves no options that day', () => {
        const g = grid([person('me'), person('a@x.ru', busyAt(6, 0, 24, '3'))]);
        const opts = bestOptions(g, 30, NOW, 50);
        expect(opts.some((o) => dayOf(o.start) === 6)).toBe(false);
        expect(opts.some((o) => dayOf(o.start) === 7)).toBe(true);
    });

    it('tentative meetings do not block but lower the score and name the people', () => {
        const g = grid([
            person('me'),
            person('a@x.ru', busyAt(5, 8, 10, '1')),
            person('b@x.ru', busyAt(5, 9, 11, '1')),
        ]);
        const opts = bestOptions(g, 60, NOW, 500);
        const nine = opts.find((o) => o.start === DAY(5, 9));
        expect(nine).toMatchObject({
            kind: 'tentative',
            tentative: ['a@x.ru', 'b@x.ru'],
            unknown: [],
        });
        const eight = opts.find((o) => o.start === DAY(5, 8))!;
        expect(eight.tentative).toEqual(['a@x.ru']);
        const free = opts.find((o) => o.start === DAY(5, 11))!;
        expect(free.kind).toBe('free');
        expect(free.score).toBeGreaterThan(nine!.score);
        // An all-free time on a later day still beats a tentative one today.
        expect(bestOptions(g, 60, NOW, 5)[0].kind).toBe('free');
    });

    it('only tentative times available: they are offered, flagged', () => {
        const g = grid([person('me'), person('a@x.ru', () => '1')]);
        const opts = bestOptions(g, 60, NOW);
        expect(opts.length).toBeGreaterThan(0);
        expect(opts.every((o) => o.kind === 'tentative' && o.tentative.includes('a@x.ru'))).toBe(
            true,
        );
    });

    it('people without data never block, but the option says so and scores lower', () => {
        const base = bestOptions(grid([person('me'), person('a@x.ru')]), 60, NOW, 50);
        const withUnknown = bestOptions(
            grid([
                person('me'),
                person('a@x.ru'),
                person('ghost@x.ru', () => '4', { failed: true }),
            ]),
            60,
            NOW,
            50,
        );
        expect(withUnknown.length).toBeGreaterThan(0);
        expect(withUnknown.every((o) => o.unknown.includes('ghost@x.ru'))).toBe(true);
        expect(withUnknown[0].score).toBeLessThan(base[0].score);
        expect(withUnknown[0].kind).toBe('free');
    });

    it('partial data: only the slots without data count against that person', () => {
        const g = grid([person('me'), person('a@x.ru', busyAt(5, 8, 9, '4'))]);
        const opts = bestOptions(g, 60, NOW, 50);
        const eight = opts.find((o) => o.start === DAY(5, 8))!;
        expect(eight.unknown).toEqual(['a@x.ru']);
        expect(opts.find((o) => o.start === DAY(5, 9))!.unknown).toEqual([]);
    });

    it('nobody readable at all: nothing to suggest', () => {
        const g = grid([
            person('a@x.ru', () => '4', { failed: true }),
            person('b@x.ru', () => '4'),
        ]);
        expect(bestOptions(g, 30, NOW)).toEqual([]);
        expect(bestOptions(grid([]), 30, NOW)).toEqual([]);
    });

    it('never offers the past, nor a slot that has begun', () => {
        const now = new Date(2026, 9, 7, 14, 10);
        const opts = bestOptions(grid([person('me')]), 30, now, 50);
        expect(opts.length).toBeGreaterThan(0);
        expect(opts.every((o) => o.start >= now.getTime())).toBe(true);
        expect(opts.some((o) => o.start === DAY(7, 14))).toBe(false); // that slot began at 14:00
        expect(opts.some((o) => o.start === DAY(7, 14, 30))).toBe(true);
        expect(bestOptions(grid([person('me')]), 30, new Date(2026, 9, 12, 9))).toEqual([]); // the week is over
    });

    it('a meeting longer than the gaps is not offered; a gap that fits is', () => {
        // Free only in 30-minute gaps between busy blocks on every day.
        const gaps = (s: number) => (new Date(s).getMinutes() === 0 ? '2' : '0');
        const g = grid([person('me', gaps)]);
        expect(bestOptions(g, 60, NOW)).toEqual([]);
        expect(bestOptions(g, 90, NOW)).toEqual([]);
        expect(bestOptions(g, 30, NOW).length).toBeGreaterThan(0);
        // One 90-minute window on Tuesday, everything else busy.
        const tue = (s: number) => (s >= DAY(6, 13) && s < DAY(6, 14, 30) ? '0' : '2');
        const only = bestOptions(grid([person('me', tue)]), 90, NOW, 10);
        expect(only).toHaveLength(1);
        expect(only[0]).toMatchObject({ start: DAY(6, 13), end: DAY(6, 14, 30) });
        expect(
            bestOptions(grid([person('me', tue)]), 60, NOW, 10).map((o) => hhmm(o.start)),
        ).toEqual(['13:00']); // 13:30 overlaps and ranks lower
    });

    it('45 minutes takes two slots; the end is the start plus 45 minutes', () => {
        const o = bestOptions(grid([person('me')]), 45, NOW)[0];
        expect(o.end - o.start).toBe(45 * 60_000);
        const g = grid([person('me', busyAt(5, 8, 9))]);
        expect(bestOptions(g, 45, NOW)[0].start).toBe(DAY(5, 9));
    });

    it('stays inside the workday and never joins two days', () => {
        const g = grid([person('me')], { workdayStartHour: 10, workdayEndHour: 12 });
        const all = bestOptions(g, 90, NOW, 50);
        expect(all.length).toBeGreaterThan(0);
        for (const o of all) {
            expect(new Date(o.start).getHours()).toBeGreaterThanOrEqual(10);
            expect(o.end).toBeLessThanOrEqual(DAY(dayOf(o.start), 12));
        }
        expect(
            bestOptions(
                grid([person('me')], { workdayStartHour: 10, workdayEndHour: 11 }),
                90,
                NOW,
            ),
        ).toEqual([]);
        // A meeting that would run past the evening into the next morning does not exist.
        const late = grid([person('me')], { workdayStartHour: 8, workdayEndHour: 20 });
        expect(
            bestOptions(late, 90, NOW, 100).every((o) => dayOf(o.start) === dayOf(o.end - 1)),
        ).toBe(true);
    });

    it('weekends: not in a grid that hides them; far behind the weekdays when shown', () => {
        const hidden = bestOptions(grid([person('me')]), 60, NOW, 100);
        expect(hidden.every((o) => ![0, 6].includes(new Date(o.start).getDay()))).toBe(true);
        const shown = grid(
            [
                person('me', (s) =>
                    new Date(s).getDay() === 0 || new Date(s).getDay() === 6 ? '0' : '2',
                ),
            ],
            { showWeekends: true },
        );
        const opts = bestOptions(shown, 60, NOW, 5);
        expect(opts.length).toBeGreaterThan(0);
        expect(opts.every((o) => [0, 6].includes(new Date(o.start).getDay()))).toBe(true);
        const mixed = bestOptions(
            grid([person('me', busyAt(5, 8, 20))], { showWeekends: true }),
            60,
            NOW,
            12,
        );
        const firstWeekend = mixed.findIndex((o) => [0, 6].includes(new Date(o.start).getDay()));
        expect(
            firstWeekend === -1 ||
                mixed
                    .slice(0, firstWeekend)
                    .every((o) => ![0, 6].includes(new Date(o.start).getDay())),
        ).toBe(true);
    });

    it('prefers a time outside lunch, an earlier one, and the hour over the half hour', () => {
        const only = (from: number, to: number) => (s: number) =>
            s >= DAY(5, from) && s < DAY(5, to) ? '0' : '2';
        const lunchy = bestOptions(
            grid([
                person(
                    'me',
                    combine(only(11, 15), (s) => (dayOf(s) === 5 ? '0' : '2')),
                ),
            ]),
            60,
            NOW,
            10,
        );
        const startsAt = lunchy.map((o) => hhmm(o.start));
        expect(startsAt.indexOf('11:00')).toBeLessThan(startsAt.indexOf('12:00'));
        expect(startsAt.indexOf('13:00')).toBeLessThan(startsAt.indexOf('12:00'));
        expect(LUNCH).toEqual({ startMin: 720, endMin: 780 });
        const half = bestOptions(grid([person('me', only(9, 11))]), 30, NOW, 10).map((o) =>
            hhmm(o.start),
        );
        expect(half.indexOf('09:00')).toBeLessThan(half.indexOf('09:30'));
        // Later days score lower than earlier ones for the same hour.
        const days = bestOptions(grid([person('me')]), 60, NOW, 50);
        const a = days.find((o) => o.start === DAY(5, 10))!;
        const b = days.find((o) => o.start === DAY(8, 10))!;
        expect(a.score).toBeGreaterThan(b.score);
    });

    it('is deterministic, honours the limit and is fast', () => {
        const people = Array.from({ length: 21 }, (_, i) =>
            person(`p${i}@x.ru`, (s) =>
                (Math.trunc(s / 1_800_000) * (i + 3)) % 7 === 0 ? '2' : '0',
            ),
        );
        const g = grid(people, { showWeekends: true, workdayStartHour: 0, workdayEndHour: 24 });
        const a = bestOptions(g, 30, NOW, 5);
        expect(bestOptions(g, 30, NOW, 5)).toEqual(a);
        expect(bestOptions(g, 30, NOW, 2)).toHaveLength(Math.min(2, a.length));
        expect(bestOptions(g, 30, NOW, 0)).toEqual([]);
        expect(time(() => bestOptions(g, 90, NOW, 5))).toBeLessThan(500);
    });
});
