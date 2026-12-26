import { expect, it, vi } from 'vitest';
import { call, setup } from './mcpCalendarEnv';

const emails = ['a@example.test'];
const times = { start: '2026-10-19T00:00:00Z', end: '2026-10-20T00:00:00Z' };
it('creates a bounded watch after approval, with no automatic booking', async () => {
    const env = setup();
    env.deps.startWatch = vi.fn(async () => true);
    const args = { ...times, emails, duration_minutes: 45, buffer_minutes: 10 };
    expect(await call('watch_free_slots', args, env)).toMatchObject({ started: true });
    expect(env.deps.startWatch).toHaveBeenCalledWith(
        expect.objectContaining({ minutes: 45, buffer: 10, skipLunch: true }),
        undefined,
        expect.any(Function),
    );
    await expect(
        call('watch_free_slots', { ...args, end: '2026-12-01T00:00:00Z' }, env),
    ).rejects.toMatchObject({ code: 'invalid_argument' });
    expect(env.deps.startWatch).toHaveBeenCalledTimes(1);
    expect(env.deps.createMeeting).not.toHaveBeenCalled();
});
it('ranks optional attendance but refuses unknown mandatory availability', async () => {
    const env = setup();
    const args = {
        ...times,
        required: emails,
        optional: ['b@example.test'],
        duration_minutes: 30,
        preferred: 'morning',
    };
    const data = {
        ...times,
        start: new Date(times.start).toISOString(),
        end: new Date(times.end).toISOString(),
        slotMinutes: 30,
        self: { email: 'me@example.test', digits: '0'.repeat(48) },
        people: [{ email: emails[0], digits: '0'.repeat(48) }],
    };
    vi.mocked(env.deps.availability).mockResolvedValue(data);
    const result = await call('find_best_slots', args, env);
    expect(result?.slots).toContainEqual(
        expect.objectContaining({ preferred: true, optional_unknown: 1 }),
    );
    data.people.length = 0;
    expect(await call('find_best_slots', args, env)).toEqual({ slots: [], partial: true });
});
