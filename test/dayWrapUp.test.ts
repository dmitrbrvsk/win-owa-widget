import { expect, it } from 'vitest';

import { dayWrapUp } from '../src/shared/events';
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
