import { expect, it } from 'vitest';

import { teamStatus } from '../src/shared/team-availability';

it('distinguishes calendar availability, unknown, tentative, and the next free interval', () => {
    const now = new Date(2026, 11, 15, 9, 10);
    const result = {
        start: new Date(2026, 11, 15, 9).toISOString(),
        end: new Date(2026, 11, 15, 12).toISOString(),
        slotMinutes: 30,
        people: [
            { email: 'a', digits: '200301' },
            { email: 'b', digits: '002221' },
            { email: 'c', digits: '123444' },
        ],
    };
    const rows = teamStatus(result, ['a', 'b', 'c', 'd'], now, 9, 18);
    expect(rows.map((p) => p.status)).toEqual(['busy', 'free', 'tentative', 'nodata']);
    expect(rows[0].next).toBe(new Date(2026, 11, 15, 9, 30).getTime());
    expect(rows[0].end).toBe(new Date(2026, 11, 15, 10, 30).getTime());
    expect(rows[1].next).toBe(now.getTime());
    expect(rows[3].next).toBeUndefined();
});
