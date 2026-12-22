import { type CreateMeetingInput } from '../src/shared/types';

export const NOW = new Date('2026-10-07T08:00:00Z');

export const time = (fn: () => unknown) => {
    const t = Date.now();
    fn();
    return Date.now() - t;
};

export const valid = (over: Record<string, unknown> = {}) => ({
    title: 'Синк по релизу',
    start: '2026-10-08T07:00:00.000Z',
    end: '2026-10-08T07:30:00.000Z',
    requiredAttendees: ['i.ivanov@example.com'],
    optionalAttendees: [],
    location: '',
    body: '',
    recurrence: { kind: 'none' as const },
    ...over,
});

export function meeting(over: Partial<CreateMeetingInput> = {}): CreateMeetingInput {
    return {
        title: 'Синк',
        start: '2026-10-08T07:00:00.000Z',
        end: '2026-10-08T07:30:00.000Z',
        requiredAttendees: ['a@example.com'],
        optionalAttendees: [],
        location: '',
        body: '',
        recurrence: { kind: 'none' },
        ...over,
    };
}
