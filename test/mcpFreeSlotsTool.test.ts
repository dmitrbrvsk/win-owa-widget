import { expect, it, vi } from 'vitest';

import { type AvailabilityRequest, type AvailabilityResult } from '../src/shared/types';

import { call, setup } from './mcpCalendarEnv';

// Monday after the fixture's "now" (Friday, 2026-10-16), by the local clock.
const clock = (hour: number, minute = 0) => new Date(2026, 9, 19, hour, minute).toISOString();

async function starts(from: string, to: string) {
    const env = setup();
    const availability = vi.fn(
        async ({ start, end }: AvailabilityRequest): Promise<AvailabilityResult> => ({
            start,
            end,
            slotMinutes: 30,
            people: [{ email: 'alice@example.test', digits: '0'.repeat(48) }],
        }),
    );
    Object.assign(env.deps, { availability });
    const args = { emails: ['alice@example.test'], from, to };
    const result = await call('find_free_slots', args, env);
    return (result?.slots as Array<{ start: string }>).map(({ start }) => start);
}

it('offers only the hour and the half hour when the period starts between them', async () => {
    expect(await starts(clock(14, 10), clock(16))).toEqual([
        clock(14, 30),
        clock(15),
        clock(15, 30),
    ]);
    expect(await starts(clock(14, 40), clock(16))).toEqual([clock(15), clock(15, 30)]);
});

it('keeps the start of a period that is already on the half hour', async () => {
    expect(await starts(clock(14, 30), clock(15, 30))).toEqual([clock(14, 30), clock(15)]);
});

it('offers nothing when no aligned slot fits', async () => {
    expect(await starts(clock(14, 10), clock(14, 50))).toEqual([]);
});
