import { describe, expect, it } from 'vitest';

import { findFreeSlots } from '../src/main/mcp/calendar-tools';
import { type AvailabilityResult } from '../src/shared/types';

describe('findFreeSlots', () => {
    it('free slots respect busy time and never treat missing or failed data as free', () => {
        // Monday 19 October 2026, 09:00-11:00 local: four 30-minute slots inside business hours.
        const start = new Date(2026, 9, 19, 9, 0, 0, 0);
        const end = new Date(2026, 9, 19, 11, 0, 0, 0);
        const base = { start: start.toISOString(), end: end.toISOString(), slotMinutes: 30 };
        const busy: AvailabilityResult = {
            ...base,
            people: [{ email: 'a@example.test', digits: '0022' }],
        };
        const slots = findFreeSlots(busy, start.getTime(), end.getTime(), 60, 5);
        expect(slots).toEqual([
            {
                start: start.toISOString(),
                end: new Date(2026, 9, 19, 10, 0, 0, 0).toISOString(),
            },
        ]);
        const failed: AvailabilityResult = {
            ...base,
            people: [{ email: 'a@example.test', digits: '0000', failed: true }],
        };
        const short: AvailabilityResult = {
            ...base,
            people: [{ email: 'a@example.test', digits: '00' }],
        };
        expect(findFreeSlots(failed, start.getTime(), end.getTime(), 60, 5)).toEqual([]);
        expect(findFreeSlots(short, start.getTime(), end.getTime(), 60, 5)).toEqual([]);
    });

    it('free slots keep every minute inside business hours and weekdays', () => {
        // Monday 19 October 2026: a 10-minute slot starting 17:55 ends after 18:00 and is rejected.
        const lateStart = new Date(2026, 9, 19, 17, 55, 0, 0);
        const lateEnd = new Date(2026, 9, 19, 19, 25, 0, 0);
        const late: AvailabilityResult = {
            start: lateStart.toISOString(),
            end: lateEnd.toISOString(),
            slotMinutes: 30,
            people: [{ email: 'a@example.test', digits: '000000' }],
        };
        expect(findFreeSlots(late, lateStart.getTime(), lateEnd.getTime(), 10, 5)).toEqual([]);
        // A 45-minute slot fully inside the window is still offered.
        const okStart = new Date(2026, 9, 19, 17, 0, 0, 0);
        const okEnd = new Date(2026, 9, 19, 18, 0, 0, 0);
        const ok: AvailabilityResult = {
            start: okStart.toISOString(),
            end: okEnd.toISOString(),
            slotMinutes: 30,
            people: [{ email: 'a@example.test', digits: '00' }],
        };
        expect(findFreeSlots(ok, okStart.getTime(), okEnd.getTime(), 45, 5)).toEqual([
            {
                start: okStart.toISOString(),
                end: new Date(2026, 9, 19, 17, 45, 0, 0).toISOString(),
            },
        ]);
        // Saturday 10:00-11:00 is outside weekdays even though the hours are inside 09:00-18:00.
        const weekendStart = new Date(2026, 9, 17, 10, 0, 0, 0);
        const weekendEnd = new Date(2026, 9, 17, 11, 0, 0, 0);
        const weekend: AvailabilityResult = {
            start: weekendStart.toISOString(),
            end: weekendEnd.toISOString(),
            slotMinutes: 30,
            people: [{ email: 'a@example.test', digits: '00' }],
        };
        expect(findFreeSlots(weekend, weekendStart.getTime(), weekendEnd.getTime(), 30, 5)).toEqual(
            [],
        );
    });

    it('free slots require every person and the user to be free in the same window', () => {
        const start = new Date(2026, 9, 19, 9, 0, 0, 0);
        const end = new Date(2026, 9, 19, 10, 0, 0, 0);
        const base = { start: start.toISOString(), end: end.toISOString(), slotMinutes: 30 };
        const bothFree: AvailabilityResult = {
            ...base,
            people: [
                { email: 'a@example.test', digits: '00' },
                { email: 'b@example.test', digits: '00' },
            ],
        };
        expect(findFreeSlots(bothFree, start.getTime(), end.getTime(), 30, 5)).toHaveLength(2);
        // One busy person blocks the slot even though the other one is free.
        const oneBusy: AvailabilityResult = {
            ...base,
            people: [
                { email: 'a@example.test', digits: '00' },
                { email: 'b@example.test', digits: '22' },
            ],
        };
        expect(findFreeSlots(oneBusy, start.getTime(), end.getTime(), 30, 5)).toEqual([]);
        // A busy signed-in user also blocks the slot.
        const selfBusy: AvailabilityResult = {
            ...base,
            self: { email: 'me@example.test', digits: '22' },
            people: [{ email: 'a@example.test', digits: '00' }],
        };
        expect(findFreeSlots(selfBusy, start.getTime(), end.getTime(), 30, 5)).toEqual([]);
        // A person with fewer digits than the window is unknown, not free.
        const incomplete: AvailabilityResult = {
            ...base,
            people: [
                { email: 'a@example.test', digits: '00' },
                { email: 'b@example.test', digits: '0' },
            ],
        };
        expect(findFreeSlots(incomplete, start.getTime(), end.getTime(), 30, 5)).toEqual([]);
    });
});
