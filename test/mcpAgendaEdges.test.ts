import { expect, it } from 'vitest';

import { call, PERIOD, setup } from './mcpCalendarEnv';
import { event, UUID } from './mcpCatalogFixtures';

const start = '2026-10-16T09:00:00Z';
const end = '2026-10-16T10:00:00Z';
const after = '2026-10-16T11:00:00Z';
it.each([
    {},
    { start: 'yesterday' },
    { start, end, duration_minutes: 30 },
    { start, end: start },
    { start, end: '2026-10-18T09:00:00Z' },
])('rejects invalid match intervals %j', async (args) => {
    // Arrange
    const env = setup();

    // Act
    const result = call('match_event', args, env);

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'invalid_argument' });
});

it.each([
    ['08:40', 'medium'],
    ['08:30', 'low'],
])('reports partial overlap starting at %s as %s', async (minute, confidence) => {
    // Arrange
    const env = setup();
    const args = { start: `2026-10-16T${minute}:00Z`, end: '2026-10-16T09:10:00Z' };

    // Act
    const result = await call('match_event', args, env);

    // Assert
    expect(result).toMatchObject({ confidence, ambiguous: false });
});

it('uses participant hints to resolve a tie between meetings', async () => {
    // Arrange
    const env = setup({ events: [event({ id: 's' }), event({ id: 't', organizer: 'Alice' })] });

    // Act
    const tied = await call('match_event', { start, end }, env);
    const best = await call('match_event', { start, end, participants: ['Alice'], limit: 1 }, env);

    // Assert
    expect(tied).toMatchObject({ ambiguous: true, total_candidates: 2 });
    expect(best).toMatchObject({ ambiguous: false, candidates: [{ id: env.ids.idFor('t') }] });
});

it('orders concurrent upcoming events by end time and filters other accounts', async () => {
    // Arrange
    const env = setup({
        events: [
            event({ id: 'long', start: end, end: after, accountId: 'one' }),
            event({ id: 'short', start: end, end: '2026-10-16T10:30:00Z', accountId: 'one' }),
            event({ id: 'other', accountId: 'two' }),
            event({ id: 'later', start: after, end: '2026-10-16T12:00:00Z', accountId: 'one' }),
        ],
    });

    // Act
    const result = await call('get_current_and_next', { account_id: 'one' }, env);

    // Assert
    expect(result).toMatchObject({
        current: [],
        free_until: new Date(end).toISOString(),
        next: [{ id: env.ids.idFor('short') }, { id: env.ids.idFor('long') }],
    });
});

it('leaves free_until unknown for an empty agenda', async () => {
    // Arrange
    const env = setup({ events: [] });

    // Act
    const result = await call('get_current_and_next', {}, env);

    // Assert
    expect(result).toMatchObject({ current: [], next: [], free_until: null });
});

it('combines account, response, time bounds and visible words', async () => {
    // Arrange
    const env = setup({
        events: [
            event({ id: 'a', accountId: 'one', location: 'Room 7', organizer: 'Bob' }),
            event({ id: 'b', accountId: 'two' }),
            event({ id: 'c', accountId: 'one', responseType: 'tentative' }),
            event({ id: 'd', accountId: 'one', start: end, end: after }),
            event({ id: 'e', accountId: 'one', start: '2026-10-16T08:00:00Z', end: start }),
        ],
    });

    // Act
    const result = await call(
        'list_events',
        { from: start, to: end, account_id: 'one', response: ['accepted'], query: 'bob room' },
        env,
    );

    // Assert
    expect(result).toMatchObject({ total: 1, meetings: [{ id: env.ids.idFor('a') }] });
});

it.each(['list_events', 'get_current_and_next', 'find_events_with_person'])(
    'restricts %s to granted accounts',
    async (tool) => {
        // Arrange
        const env = setup({ allowedAccounts: new Set(['one']) });
        const args = tool === 'find_events_with_person' ? { ...PERIOD, person: 'Alice' } : {};

        // Act
        const result = call(tool, { ...args, account_id: 'two' }, env);

        // Assert
        await expect(result).rejects.toMatchObject({ code: 'not_found' });
    },
);

it('returns stable public ids and omits titles after deletion', async () => {
    // Arrange
    const env = setup();
    const { cursor } = env.feed.read(undefined, 50);
    const id = env.ids.idFor('raw-1');
    env.feed.observe([event({ id: 'raw-1', title: 'New' }), event({ id: 'second' })]);
    env.feed.observe([]);

    // Act
    const result = await call('get_changes', { since_cursor: cursor }, env);

    // Assert
    expect(result).toMatchObject({
        changes: [
            { event_id: id, title: 'New' },
            { event_id: expect.stringMatching(UUID) as unknown },
            { event_id: id, type: 'event_removed' },
            { type: 'event_removed' },
        ],
    });
    expect(JSON.stringify(result)).not.toContain('raw-1');
});
