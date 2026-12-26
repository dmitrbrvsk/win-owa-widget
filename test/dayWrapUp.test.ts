import { expect, it, vi } from 'vitest';

import { dayWrapUp, eventsOnDay } from '../src/shared/events';
import { shareRequest } from '../src/shared/share-time';
import { type CalendarEvent } from '../src/shared/types';

const now = new Date(2027, 0, 11, 11);
const done: CalendarEvent = {
    id: 'today',
    title: 'Review',
    isAllDay: false,
    isCancelled: false,
    isOrganizer: false,
    isRecurring: false,
    categories: [],
    responseType: 'accepted',
    platform: 'generic',
    start: '2027-01-11T09:00:00',
    end: '2027-01-11T11:00:00',
};
const next = { ...done, id: 'later', start: '2027-01-14T09:00:00', end: '2027-01-14T10:00:00' };

it('finishes at the end of the last timed meeting and skips non-attendance days', () => {
    const later = { ...done, start: '2027-01-11T12:00:00', end: '2027-01-11T13:00:00' };
    expect(
        dayWrapUp(
            [
                next,
                done,
                { ...later, isCancelled: true },
                { ...later, responseType: 'declined' },
                { ...later, isAllDay: true },
                { ...next, title: 'Canceled: meeting', start: '2027-01-12T10:00:00' },
            ],
            now,
        ),
    ).toEqual({ next });
    expect(dayWrapUp([done], now)).toEqual({ next: undefined });
    expect(dayWrapUp([done, later], now)).toBeUndefined();
    expect(dayWrapUp([next], now)).toBeUndefined();
    expect(dayWrapUp([done, { ...done, end: '2027-01-12T00:15:00' }], now)).toBeUndefined();
});

it('keeps a 00:30 meeting on the next day after clocks skipped local midnight', () => {
    vi.stubEnv('TZ', 'America/Santiago');
    try {
        const evening = new Date(2026, 8, 6, 20);
        const ended = { ...done, start: '2026-09-06T09:00:00', end: '2026-09-06T10:00:00' };
        const soon = { ...next, start: '2026-09-07T00:30:00', end: '2026-09-07T01:00:00' };
        expect(new Date(2026, 8, 6).getHours()).toBe(1);
        expect.soft(dayWrapUp([ended, soon], evening)).toEqual({ next: soon });
        expect.soft(eventsOnDay([ended, soon], evening)).toEqual([ended]);
        expect(shareRequest(evening, 7).end).toBe(new Date(2026, 8, 13).toISOString());
    } finally {
        vi.unstubAllEnvs();
    }
});
