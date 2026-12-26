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
it('checks the exact recurring time and prevents sending on a conflicting occurrence', async () => {
    const env = setup();
    const start = new Date(2026, 9, 19, 10);
    const args = {
        start: start.toISOString(),
        end: new Date(start.getTime() + 1800000).toISOString(),
        title: 'Sync',
        required: emails,
        frequency: 'weekly',
        count: 3,
    };
    let busy = true;
    vi.mocked(env.deps.availability).mockImplementation(async (req) => ({
        ...req,
        slotMinutes: 30,
        self: { email: 'user@example.test', digits: '0'.repeat(672) },
        people: [{ email: emails[0], digits: (busy ? '2' : '0').repeat(672) }],
    }));
    expect(await call('create_recurring_meeting', args, env)).toMatchObject({
        created: false,
        checked: 3,
        free: 0,
    });
    expect(env.deps.createMeeting).not.toHaveBeenCalled();
    busy = false;
    expect(await call('create_recurring_meeting', args, env)).toMatchObject({
        created: true,
        checked: 3,
        free: 3,
    });
    expect(vi.mocked(env.deps.createMeeting).mock.calls[0][0].recurrence).toEqual({
        kind: 'weekly',
        end: { kind: 'count', count: 3 },
    });
});
it('suggests a shorter meeting, excluding free and adjacent events without changing anything', async () => {
    const env = setup();
    const base = env.view.events[0];
    env.view.events = [
        { ...base, isOrganizer: true },
        { ...base, id: 'clash', start: '2026-10-16T09:45:00Z' },
        { ...base, id: 'free', showAs: 'free' },
        { ...base, id: 'next', start: base.end, end: '2026-10-16T11:00:00Z' },
    ];
    const result = await call(
        'resolve_calendar_conflicts',
        { from: '2026-10-16', to: '2026-10-16' },
        env,
    );
    expect(result?.conflicts).toContainEqual(
        expect.objectContaining({
            total: 1,
            shorten: expect.objectContaining({ end: '2026-10-16T09:45:00.000Z' }),
        }),
    );
    expect(env.deps.cancelMeeting).not.toHaveBeenCalled();
});
it('uses inclusive local dates and the exclusive next midnight in Exchange', async () => {
    const env = setup();
    await call(
        'create_all_day_event',
        { title: 'Away', first_date: '2026-10-25', last_date: '2026-10-27', show_as: 'oof' },
        env,
    );
    expect(vi.mocked(env.deps.createMeeting).mock.calls[0][0]).toMatchObject({
        isAllDay: true,
        start: new Date(2026, 9, 25).toISOString(),
        end: new Date(2026, 9, 28).toISOString(),
        showAs: 'oof',
    });
    await expect(
        call('create_all_day_event', { title: 'Away', first_date: '2026-02-31' }, env),
    ).rejects.toMatchObject({ code: 'invalid_argument' });
});
