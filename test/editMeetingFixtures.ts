import { type EditMeetingInput, type MeetingBefore } from '../src/shared/types';

export const NOW = new Date('2026-10-07T08:00:00Z');

export const before = (over: Partial<MeetingBefore> = {}): MeetingBefore => ({
    id: 'AAMk1',
    changeKey: 'CK1',
    title: 'Синк',
    start: '2026-10-08T07:00:00.000Z',
    end: '2026-10-08T07:30:00.000Z',
    location: 'Байкал',
    body: 'Повестка',
    requiredAttendees: ['a@example.com'],
    optionalAttendees: [],
    ...over,
});

export const after = (over: Partial<EditMeetingInput> = {}): EditMeetingInput => ({
    id: 'AAMk1',
    title: 'Синк',
    start: '2026-10-08T07:00:00.000Z',
    end: '2026-10-08T07:30:00.000Z',
    location: 'Байкал',
    body: 'Повестка',
    requiredAttendees: ['a@example.com'],
    optionalAttendees: [],
    recurrence: { kind: 'none' },
    ...over,
});
