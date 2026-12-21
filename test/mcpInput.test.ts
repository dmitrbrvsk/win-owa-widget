import { expect, it, vi } from 'vitest';

import { call, PERIOD, setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

const slot = { title: 'Review', start: '2026-10-16T11:00:00Z', end: '2026-10-16T12:00:00Z' };
it.each([
    {},
    { title: 'Review' },
    { ...slot, is_all_day: true },
    { ...slot, start: slot.end },
    { ...slot, end: '2026-10-18T11:00:00Z' },
])('does not create an invalid meeting %j', async (args) => {
    // Arrange
    const env = setup();

    // Act
    const result = call('create_meeting', args, env);

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'invalid_argument' });
    expect(env.deps.createMeeting).not.toHaveBeenCalled();
});

it('keeps required attendees out of the optional list and forwards the busy status', async () => {
    // Arrange
    const env = setup();
    const a = 'a@example.org';
    const b = 'b@example.org';

    // Act
    await call(
        'create_meeting',
        { ...slot, required: [a], optional: [a, b], show_as: 'busy' },
        env,
    );

    // Assert
    expect(vi.mocked(env.deps.createMeeting).mock.calls[0][0]).toMatchObject({
        requiredAttendees: [a],
        optionalAttendees: [b],
        showAs: 'busy',
    });
});

it.each(['get_event_details', 'cancel_meeting'])(
    'distinguishes a missing handle from an expired handle in %s',
    async (tool) => {
        // Arrange
        const env = setup();

        // Act
        const errors = await Promise.all(
            [{}, { event_id: 'gone' }].map(async (args) =>
                call(tool, args, env).catch((e: unknown) => e),
            ),
        );

        // Assert
        expect(errors).toMatchObject([{ code: 'invalid_argument' }, { code: 'not_found' }]);
    },
);

it.each([
    'respond_to_meeting',
    'find_people',
    'find_free_slots',
    'get_person_profile',
    'find_events_with_person',
])('rejects incomplete %s arguments', async (tool) => {
    // Arrange
    const env = setup();

    // Act
    const result = call(tool, {}, env);

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'invalid_argument' });
});

it.each([
    ['respond_to_meeting', { isOrganizer: true }, 'not_supported'],
    ['respond_to_meeting', { isCancelled: true }, 'past_event'],
    ['respond_to_meeting', { end: '2026-10-16T09:30:00Z' }, 'past_event'],
    ['cancel_meeting', { isOrganizer: true, end: '2026-10-16T09:30:00Z' }, 'past_event'],
] as const)('blocks %s for %j', async (tool, patch, code) => {
    // Arrange
    const env = setup({ events: [event({ ...patch, id: 'target' })] });
    const args = {
        event_id: env.ids.idFor('target'),
        ...(tool === 'respond_to_meeting' ? { action: 'accept' } : {}),
    };

    // Act
    const result = call(tool, args, env);

    // Assert
    await expect(result).rejects.toMatchObject({ code });
    expect(env.deps.respond).not.toHaveBeenCalled();
    expect(env.deps.cancelMeeting).not.toHaveBeenCalled();
});

it('keeps the meeting summary available on a details lookup failure', async () => {
    // Arrange
    const env = setup();
    vi.mocked(env.deps.details).mockRejectedValue(new Error('offline'));

    // Act
    const result = await call('get_event_details', { event_id: env.ids.idFor('raw-1') }, env);

    // Assert
    expect(result).toMatchObject({ title: 'Planning', attendees: [], description: undefined });
});

it('handles unavailable profile and org services', async () => {
    // Arrange
    const env = setup();
    vi.mocked(env.deps.org).mockResolvedValue(undefined);
    vi.mocked(env.deps.profile).mockResolvedValue(undefined);

    // Act
    const org = await call('get_my_org', {}, env);
    const profile = await call('get_person_profile', { email: 'a@example.org' }, env);

    // Assert
    expect(org).toMatchObject({ in_directory: false });
    expect(profile).toMatchObject({ in_directory: false });
});

it('refuses availability when the source has disconnected', async () => {
    // Arrange
    const env = setup();
    vi.mocked(env.deps.availability).mockResolvedValue(undefined);

    // Act
    const result = call(
        'find_free_slots',
        { ...PERIOD, emails: ['a@example.org'], duration_minutes: 30 },
        env,
    );

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'unavailable' });
});

it('skips declined, cancelled and out-of-range meetings in a participant search', async () => {
    // Arrange
    const env = setup({
        events: [
            event({ id: 'a', isCancelled: true }),
            event({ id: 'b', responseType: 'declined' }),
            event({ id: 'c', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z' }),
            event({ id: 'd' }),
        ],
    });

    // Act
    await call('find_events_with_person', { ...PERIOD, person: 'alice@example.test' }, env);

    // Assert
    expect(env.deps.details).toHaveBeenCalledOnce();
    expect(vi.mocked(env.deps.details).mock.calls[0][0].localId).toBe('d');
});
