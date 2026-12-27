import { describe, expect, it } from 'vitest';

import { calendarDateValue } from '../src/shared/calendar';
import {
    canSuggestFocus,
    dateIsLoaded,
    dayBriefing,
    focusPrefill,
    focusSlot,
    moveCalendar,
    overviewDays,
} from '../src/shared/productivity';
import { type CalendarEvent } from '../src/shared/types';

const day = new Date(2026, 11, 3);
const work = { startHour: 9, endHour: 18 };
const at = (h: number, m = 0) => new Date(2026, 11, 3, h, m);
function meeting(
    id: string,
    start: Date,
    end: Date,
    extra: Partial<CalendarEvent> = {},
): CalendarEvent {
    return {
        id,
        title: id,
        start: start.toISOString(),
        end: end.toISOString(),
        isAllDay: false,
        isCancelled: false,
        isOrganizer: false,
        responseType: 'accepted',
        platform: 'generic',
        categories: [],
        isRecurring: false,
        ...extra,
    };
}

describe('calendar overview', () => {
    it('builds Monday-first weeks across month/year boundaries', () => {
        expect(overviewDays(day, 'week').map(calendarDateValue)).toEqual([
            '2026-11-30',
            '2026-12-01',
            '2026-12-02',
            '2026-12-03',
            '2026-12-04',
            '2026-12-05',
            '2026-12-06',
        ]);
        const january = moveCalendar(day, 'month', 1);
        expect(calendarDateValue(january)).toBe('2027-01-01');
        const grid = overviewDays(january, 'month');
        expect(grid).toHaveLength(35);
        expect(calendarDateValue(grid[0])).toBe('2026-12-28');
        expect(calendarDateValue(grid.at(-1)!)).toBe('2027-01-31');
    });
    it('does not represent unloaded dates as free', () => {
        const sync = { phase: 'ok' as const, lastSuccess: at(9).toISOString() };
        expect(dateIsLoaded(new Date(2026, 10, 26), sync, false)).toBe(true);
        expect(dateIsLoaded(new Date(2027, 0, 2), sync, false)).toBe(true);
        expect(dateIsLoaded(new Date(2027, 0, 3), sync, false)).toBe(false);
        expect(dateIsLoaded(day, { phase: 'idle' }, false)).toBe(false);
    });
});
describe('daily briefing and focus', () => {
    const a = meeting('a', at(9), at(10, 30));
    const b = meeting('b', at(10), at(11));
    const cancelled = meeting('cancelled', at(11), at(12), { isCancelled: true });
    const invite = meeting('invite', at(14), at(15), {
        responseType: 'notResponded',
        changeKey: 'key',
    });
    it('counts leave as unavailable working hours without adding timed meetings', () => {
        const leave = meeting('Vacation', day, new Date(2026, 11, 6), {
            isAllDay: true,
            showAs: 'oof',
        });
        expect(dayBriefing([leave], day, work, at(8))).toMatchObject({
            count: 0,
            busyMinutes: 540,
            freeMinutes: 0,
            nextFree: undefined,
        });
        expect(dayBriefing([{ ...leave, showAs: 'free' }], day, work, at(8))).toMatchObject({
            busyMinutes: 0,
            freeMinutes: 540,
        });
    });
    it('counts busy time once despite overlaps and clips to working hours', () => {
        const summary = dayBriefing([a, b, cancelled, invite], day, work, at(8));
        expect(summary).toMatchObject({
            count: 3,
            busyMinutes: 180,
            freeMinutes: 360,
            overlaps: 1,
            pending: 1,
            first: a,
        });
    });
    it('counts the shown meetings but keeps the time of hidden calendars busy', () => {
        expect(dayBriefing([a], day, work, at(8), [a, b])).toMatchObject({
            count: 1,
            busyMinutes: 90,
            freeMinutes: 420,
            overlaps: 0,
        });
    });
    it('finds an exact focus-sized gap after now, ignoring cancelled meetings but not invitations', () => {
        const slot = focusSlot([a, b, cancelled, invite], day, work, at(9), 90);
        expect(slot).toEqual({ start: at(11).getTime(), end: at(12, 30).getTime() });
        expect(focusPrefill(slot!, 'Focus Time')).toEqual({
            title: 'Focus Time',
            start: at(11).toISOString(),
            end: at(12, 30).toISOString(),
            attendees: [],
            optional: [],
        });
    });
    it('does not propose a gap on a day containing an all-day entry or when no window fits', () => {
        const allDay = meeting('OOF', day, new Date(2026, 11, 4), { isAllDay: true });
        expect(focusSlot([allDay], day, work, at(9), 90)).toBeUndefined();
        expect(focusSlot([], day, work, at(17, 45), 30)).toBeUndefined();
        expect(focusSlot([], day, work, at(9), -1)).toBeUndefined();
    });
    it('requires a recent successful sync for focus suggestions', () => {
        const sync = { phase: 'ok' as const, lastSuccess: at(10).toISOString() };
        expect(canSuggestFocus(day, at(10, 5), sync, false, 5)).toBe(true);
        expect(canSuggestFocus(day, at(10, 15), sync, false, 5)).toBe(false);
        expect(canSuggestFocus(day, at(10, 5), { ...sync, phase: 'error' }, false, 5)).toBe(false);
    });
});
