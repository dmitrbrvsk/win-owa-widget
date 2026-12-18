import { expect, it } from 'vitest';

import { alternatives, checkedTime, shorter } from '../src/shared/alternatives';
import { type CalendarEvent } from '../src/shared/types';

const at = (hour: number, minute = 0) => new Date(2026, 11, 15, hour, minute).toISOString();
const event = {
    isOrganizer: true,
    start: at(9),
    end: at(10),
    title: 'A',
    id: 'a',
} as CalendarEvent;
it('only offers a shorter meeting if it actually fixes the conflict', () => {
    expect(shorter(event, [{ ...event, start: at(9, 45) }])?.end).toBe(at(9, 45));
    expect(shorter(event, [{ ...event, start: at(9, 15) }])).toBeUndefined();
    expect(() => checkedTime({ start: at(12), end: at(10) })).toThrow();
});
it('excludes the original slot, protects local blocks and returns non-overlapping alternatives', async () => {
    const result = await alternatives({
        event,
        attendees: [],
        events: [event, { ...event, start: at(10), end: at(11) }],
        now: new Date(at(8)),
        from: 9,
        until: 18,
        load: async (request) => ({
            ...request,
            slotMinutes: 30,
            self: { email: 'me', digits: '0'.repeat(336) },
            people: [],
        }),
    });
    expect(result.choices.map((c) => c.start)).toEqual([at(11), at(13), at(14)]);
});
