import { describe, expect, it } from 'vitest';

import { availabilityFromEvents, weekWindow } from '../src/shared/availability';
import { type CalendarEvent } from '../src/shared/types';

import { DAY, NOW, WEEK } from './gridFixtures';

describe('own availability from the synced calendar', () => {
    const ev = (over: Partial<CalendarEvent>): CalendarEvent => ({
        id: Math.random().toString(),
        title: 'Планёрка',
        start: new Date(DAY(5, 10)).toISOString(),
        end: new Date(DAY(5, 11)).toISOString(),
        isAllDay: false,
        platform: 'generic',
        isCancelled: false,
        isOrganizer: false,
        responseType: 'accepted',
        categories: [],
        isRecurring: false,
        ...over,
    });
    const at = (p: { digits: string }, day: number, h: number, m = 0) =>
        p.digits[Math.round((DAY(day, h, m) - WEEK.start.getTime()) / 1_800_000)];

    it('accepted and own meetings are busy, tentative and unanswered ones tentative', () => {
        const p = availabilityFromEvents(
            [
                ev({}),
                ev({
                    start: new Date(DAY(5, 12)).toISOString(),
                    end: new Date(DAY(5, 12, 30)).toISOString(),
                    responseType: 'tentative',
                }),
                ev({
                    start: new Date(DAY(5, 13)).toISOString(),
                    end: new Date(DAY(5, 14)).toISOString(),
                    responseType: 'notResponded',
                }),
                ev({
                    start: new Date(DAY(5, 15)).toISOString(),
                    end: new Date(DAY(5, 16)).toISOString(),
                    responseType: 'organizer',
                }),
            ],
            WEEK.start.getTime(),
            WEEK.end.getTime(),
            NOW,
            'me',
        );
        expect(at(p, 5, 10)).toBe('2');
        expect(at(p, 5, 10, 30)).toBe('2');
        expect(at(p, 5, 11)).toBe('0');
        expect(at(p, 5, 12)).toBe('1');
        expect(at(p, 5, 12, 30)).toBe('0');
        expect(at(p, 5, 13)).toBe('1');
        expect(at(p, 5, 15)).toBe('2');
        expect(p.events![0]).toMatchObject({ status: 'busy', subject: 'Планёрка' });
    });

    it('declined, cancelled and all-day meetings do not block', () => {
        const p = availabilityFromEvents(
            [
                ev({ responseType: 'declined' }),
                ev({ isCancelled: true }),
                ev({ title: 'Отменено: X' }),
                ev({
                    isAllDay: true,
                    start: new Date(DAY(5)).toISOString(),
                    end: new Date(DAY(6)).toISOString(),
                }),
            ],
            WEEK.start.getTime(),
            WEEK.end.getTime(),
            NOW,
            'me',
        );
        expect(p.digits).toBe('0'.repeat(336));
        expect(p.events).toEqual([]);
    });

    it('a meeting across the edges of the window is clipped, and one outside it is ignored', () => {
        const p = availabilityFromEvents(
            [
                ev({
                    start: new Date(DAY(4, 23)).toISOString(),
                    end: new Date(DAY(5, 1)).toISOString(),
                }),
                ev({
                    start: new Date(DAY(11, 23)).toISOString(),
                    end: new Date(DAY(12, 2)).toISOString(),
                }),
                ev({
                    start: new Date(DAY(20, 10)).toISOString(),
                    end: new Date(DAY(20, 11)).toISOString(),
                }),
            ],
            WEEK.start.getTime(),
            WEEK.end.getTime(),
            NOW,
            'me',
        );
        expect(p.digits.slice(0, 3)).toBe('220');
        expect(p.digits.slice(-3)).toBe('022');
        expect(p.events).toHaveLength(2);
    });

    it('what lies outside the synced range (a week back, a month ahead) is unknown, not free', () => {
        const far = weekWindow(new Date(2026, 11, 7)); // two months ahead
        const p = availabilityFromEvents([], far.start.getTime(), far.end.getTime(), NOW, 'me');
        expect(/^4+$/.test(p.digits)).toBe(true);
        const near = availabilityFromEvents(
            [],
            WEEK.start.getTime(),
            WEEK.end.getTime(),
            NOW,
            'me',
        );
        expect(/^0+$/.test(near.digits)).toBe(true);
        const edge = weekWindow(new Date(2026, 10, 2)); // 5 Nov: the week of the 30-day horizon (4 Nov)
        const e = availabilityFromEvents([], edge.start.getTime(), edge.end.getTime(), NOW, 'me');
        expect(e.digits).toMatch(/^0+4+$/);
    });
});
