import { describe, expect, it } from 'vitest';

import { demoStatsEvents } from '../src/main/demo';
import { meetingStats, statsPeriod } from '../src/shared/stats';
import { parseStatsRequest } from '../src/shared/validate';

import { NOW, WEEK, WORKDAY } from './statsFixtures';

describe('statistics request from the renderer', () => {
    const good = {
        start: new Date(2026, 9, 5).toISOString(),
        end: new Date(2026, 9, 12).toISOString(),
    };

    it('accepts a normal period and normalizes the dates', () => {
        const r = parseStatsRequest(good, NOW);
        expect(r).toEqual(good);
        expect(
            parseStatsRequest({ start: '2026-10-05T00:00:00+03:00', end: good.end }, NOW).start,
        ).toBe('2026-10-04T21:00:00.000Z');
        // The longest period the window offers, and the longest one allowed.
        const four = statsPeriod('last4Weeks', NOW);
        expect(() =>
            parseStatsRequest(
                {
                    start: new Date(four.start).toISOString(),
                    end: new Date(four.end).toISOString(),
                },
                NOW,
            ),
        ).not.toThrow();
        expect(() =>
            parseStatsRequest({ start: good.start, end: new Date(2026, 11, 4).toISOString() }, NOW),
        ).not.toThrow(); // 60 days exactly
    });

    it('refuses a period that is reversed, empty, too long or too far from today', () => {
        const bad: unknown[] = [
            null,
            undefined,
            42,
            'this week',
            [],
            { start: good.start },
            { end: good.end },
            { start: good.end, end: good.start },
            { start: good.start, end: good.start },
            { start: good.start, end: new Date(2026, 11, 5).toISOString() }, // 61 days
            { start: WEEK.start, end: WEEK.end }, // epoch milliseconds are not instants
            { start: '2026-10-05', end: '2026-10-12' },
            { start: '2026-10-05T00:00:00', end: good.end }, // no zone: the main process does not guess
            { start: '2026-13-45T00:00:00Z', end: good.end },
            { start: new Date(2029, 0, 1).toISOString(), end: new Date(2029, 0, 8).toISOString() },
            { start: new Date(2020, 0, 1).toISOString(), end: new Date(2020, 0, 8).toISOString() },
        ];
        for (const v of bad)
            expect(() => parseStatsRequest(v, NOW), JSON.stringify(v)?.slice(0, 50)).toThrow();
    });
});

describe('demo statistics', () => {
    it('fills the period with fictional meetings a statistics window can show', () => {
        const period = statsPeriod('thisWeek', NOW);
        const req = {
            start: new Date(period.start).toISOString(),
            end: new Date(period.end).toISOString(),
        };
        const events = demoStatsEvents(req);
        const s = meetingStats(events, period, WORKDAY);
        expect(s.meetings).toBeGreaterThan(10);
        expect(s.hours).toBeGreaterThan(5);
        expect(s.shareOfWork).toBeGreaterThan(0);
        expect(s.shareOfWork).toBeLessThanOrEqual(1);
        expect(s.people.length).toBeGreaterThan(1);
        expect(s.backToBack).toBeGreaterThan(0);
        expect(s.ownMeetings).toBeGreaterThan(0);
        // Every meeting lies inside the period, and the same period always gives the same numbers.
        for (const e of events)
            expect(Date.parse(e.end) > period.start && Date.parse(e.start) < period.end).toBe(true);
        expect(demoStatsEvents(req)).toEqual(events);
        expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
        // The demo cast is fictional; no real colleague's name is in it.
        for (const e of events) expect(e.organizer ?? '').not.toMatch(/Ирина|Ковал/);
    });

    it('answers nothing for a period that is not one', () => {
        expect(demoStatsEvents({ start: 'x', end: 'y' })).toEqual([]);
        expect(
            demoStatsEvents({
                start: new Date(2026, 9, 12).toISOString(),
                end: new Date(2026, 9, 5).toISOString(),
            }),
        ).toEqual([]);
    });
});
