import { describe, expect, it } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { mockReportsApi } from '../src/renderer/browser-demo-reports';
import { SLOT_MINUTES } from '../src/shared/availability';
import { focusSlot } from '../src/shared/productivity';

const midnight = (offset: number) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    return day;
};

describe('browser demo availability', () => {
    it('shows the meetings of the demo calendar in the own row', async () => {
        const events = demoEvents();
        const reports = mockReportsApi(
            () => false,
            () => events,
            (value) => value,
        );
        const start = midnight(0);

        const { self } = await reports.getAvailability({
            start: start.toISOString(),
            end: midnight(1).toISOString(),
            emails: [],
        });

        const slotOf = (iso: string) =>
            Math.floor((Date.parse(iso) - start.getTime()) / (SLOT_MINUTES * 60_000));
        const interview = events.find((event) => event.title === 'Интервью: iOS-разработчик')!;
        expect(self?.digits[slotOf(interview.start)]).toBe('2');
        expect(self?.digits[0]).toBe('0');
    });

    it('reports days without demo meetings as free', async () => {
        const reports = mockReportsApi(
            () => false,
            demoEvents,
            (value) => value,
        );

        const { self } = await reports.getAvailability({
            start: midnight(200).toISOString(),
            end: midnight(201).toISOString(),
            emails: [],
        });

        expect(self?.digits).toMatch(/^0+$/);
    });

    it('offers Focus Time despite all-day entries that do not block the day', () => {
        const now = midnight(0);

        const slot = focusSlot(demoEvents(), now, { startHour: 8, endHour: 24 }, now, 30);

        expect(slot).toBeDefined();
    });
});
