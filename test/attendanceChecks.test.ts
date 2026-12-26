import { expect, it, vi } from 'vitest';

import { AttendanceChecks } from '../src/main/attendance-checks';
import { attendance } from '../src/shared/attendance';
import {
    EMPTY_MEETING,
    mergeMeetingExtras,
    parseMeetingExtras,
} from '../src/shared/meeting-extras';
import { type CalendarEvent, type EventAttendee } from '../src/shared/types';

const people: EventAttendee[] = [
    { name: 'A', kind: 'required', email: 'a@test.ru', response: 'declined' },
    { name: 'B', kind: 'optional', response: 'notResponded' },
];
it('persists opt-in independently and counts key declines among required people', () => {
    const trackReplies = ['A@test.ru'];
    const saved = mergeMeetingExtras(EMPTY_MEETING, EMPTY_MEETING, {
        ...EMPTY_MEETING,
        trackReplies,
    });
    expect(saved.trackReplies).toEqual(['a@test.ru']);
    expect(attendance(people, saved.trackReplies ?? [])).toMatchObject({
        declined: 1,
        critical: 1,
        pending: 0,
    });
    expect(() => parseMeetingExtras({ ...saved, trackReplies: ['wrong'] })).toThrow();
    expect(mergeMeetingExtras(saved, saved, EMPTY_MEETING).trackReplies).toBeUndefined();
});
it('checks only once when enabled and discards results after an account change', async () => {
    const event = {
        id: 'a',
        isOrganizer: true,
        title: 'Sync',
        start: new Date(Date.now() + 3_000_000).toISOString(),
    } as CalendarEvent;
    const monitor = new AttendanceChecks();
    let events = [event];
    const host = {
        events: () => events,
        details: vi.fn(async () => ({ attendees: people })),
        critical: () => ['a@test.ru'],
        notify: vi.fn(),
        ru: () => true,
    };
    const check = monitor.tick(host);
    events = [];
    await check;
    expect(host.notify).not.toHaveBeenCalled();
    events = [{ ...event, id: 'b' }];
    await monitor.tick(host);
    await monitor.tick(host);
    expect(host.notify).toHaveBeenCalledTimes(1);
});
