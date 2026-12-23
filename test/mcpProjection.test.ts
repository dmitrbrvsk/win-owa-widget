import { expect, it, vi } from 'vitest';

import { createCalendarToolbox } from '../src/main/mcp/calendarToolsFactory';
import { catalogMetadata, projectEvent } from '../src/main/mcp/catalogProjection';
import { MeetingGate } from '../src/main/meetingGate';

import { call, PERIOD, setup } from './mcpCalendarEnv';
import { event, view } from './mcpCatalogFixtures';

function scoped(primaryId?: string) {
    const env = setup({
        events: [event({ id: 'scoped', accountId: 'work', location: 'Room', organizer: 'Bob' })],
    });
    const service = {
        ownAddress: vi.fn(async () => 'me@example.org'),
        organizationHierarchy: vi.fn(),
        personProfile: vi.fn(),
        resolvePeople: vi.fn(async () => [{ name: 'Ann', email: 'ann@example.org' }]),
        details: vi.fn(async () => ({ attendees: [], bodyText: 'hello' })),
        availability: vi.fn(),
    };
    const accounts = {
        primaryId,
        has: (id: string) => id === 'work',
        calendar: vi.fn(() => service),
        target: vi.fn(() => ({ calendar: service, id: 'local' })),
    };
    const tools = createCalendarToolbox({
        service: service as never,
        accounts: accounts as never,
        english: () => true,
        gate: new MeetingGate(),
        confirm: vi.fn(),
    });
    return { ...env, tools, accounts, service, event_id: env.ids.idFor('scoped') };
}
it('maps public ids to local ones and returns details only on a details request', async () => {
    // Arrange
    const env = scoped();

    // Act
    const list = await call('list_events', PERIOD, env);
    const details = await call('get_event_details', { event_id: env.event_id }, env);

    // Assert
    expect(JSON.stringify(list)).not.toContain('Room');
    expect(details).toMatchObject({
        title: 'Planning',
        organizer: 'Bob',
        location: 'Room',
        description: 'hello',
    });
    expect(env.service.details).toHaveBeenCalledWith('local');
});

it('falls back to the primary account and uses explicit accounts for directory queries', async () => {
    // Arrange
    const env = scoped('main');

    // Act
    const people = await call('find_people', { query: 'Ann', account_id: 'work' }, env);
    const org = await call('get_my_org', { account_id: 'removed' }, env);
    const profile = await call('get_person_profile', { email: 'ann@example.org' }, env);

    // Assert
    expect(people).toMatchObject({ people: [{ name: 'Ann' }] });
    expect(org).toMatchObject({ in_directory: false });
    expect(profile).toMatchObject({ in_directory: false });
    expect(env.accounts.calendar).toHaveBeenCalledWith('main');
    expect(env.service.organizationHierarchy).toHaveBeenCalledWith('me@example.org');
});

it('handles an unavailable account for directory and availability requests', async () => {
    // Arrange
    const env = scoped();
    env.view.events = [];

    // Act
    const people = await call('find_people', { query: 'Ann' }, env);
    const org = await call('get_my_org', {}, env).catch((e: unknown) => e);
    const slots = call('find_free_slots', { emails: ['ann@example.org'] }, env);

    // Assert
    expect(people).toMatchObject({ people: [] });
    expect(org).toMatchObject({ code: 'invalid_argument' });
    await expect(slots).rejects.toMatchObject({ code: 'unavailable' });
});

it('enforces one lookup at a time and releases the gate afterwards', async () => {
    // Arrange
    const env = scoped();
    const wait = Promise.withResolvers<Array<{ name: string; email: string }>>();
    env.service.resolvePeople.mockReturnValueOnce(wait.promise);
    const args = { query: 'Ann' };

    // Act
    const first = call('find_people', args, env);
    const busy = await call('find_people', args, env).catch((e: unknown) => e);
    wait.resolve([]);
    await first;
    const last = await call('find_people', args, env);

    // Assert
    expect(busy).toMatchObject({ code: 'unavailable' });
    expect(last).toMatchObject({ people: [{ name: 'Ann' }] });
});

it('handles a stale list, an unknown id and a removed source', async () => {
    // Arrange
    const env = scoped();
    env.accounts.target.mockImplementation(() => {
        throw new Error('removed');
    });

    // Act
    const missing = await call('get_event_details', { event_id: env.event_id }, env).catch(
        (e: unknown) => e,
    );
    env.view.events = [];
    const errors = await Promise.all(
        [env.event_id, 'invalid'].map(async (event_id) =>
            call('get_event_details', { event_id }, env).catch((e: unknown) => e),
        ),
    );

    // Assert
    expect([missing, ...errors]).toMatchObject(
        Array.from({ length: 3 }, () => ({ code: 'not_found' })),
    );
    expect(env.service.details).not.toHaveBeenCalled();
});

it('omits attendees if the account disappears before fetching details', async () => {
    // Arrange
    const env = scoped();
    env.accounts.target
        .mockImplementationOnce(() => ({ id: 'local', calendar: env.service }))
        .mockImplementation(() => {
            throw new Error('removed');
        });

    // Act
    const result = await call('get_event_details', { event_id: env.event_id }, env);

    // Assert
    expect(result).toMatchObject({ attendees: [] });
    expect(env.service.details).not.toHaveBeenCalled();
});

it('rejects invalid intervals and gives unknown server values safe defaults', () => {
    // Arrange
    const malformed = event({ start: 'invalid' });
    const future = event({ responseType: 'unknown' as never });

    // Act
    const project = () => projectEvent(malformed, 'id', true);
    const summary = projectEvent(future, 'id', true, true);
    const metadata = catalogMetadata(view({ sync: { phase: 'unknown' as never } }), false);

    // Assert
    expect(project).toThrow('invalid interval');
    expect(summary).toMatchObject({
        response: 'notResponded',
        location: undefined,
        organizer: undefined,
    });
    expect(metadata.syncPhase).toBe('error');
});

it('reports no personal data for empty private statistics and rejects reversed workdays', async () => {
    // Arrange
    const env = setup({ privacyMode: true, events: [] });

    // Act
    const result = await call('get_schedule_stats', PERIOD, env);
    const bad = call('get_schedule_stats', { work_start: 18, work_end: 8 }, env);

    // Assert
    expect(result).toMatchObject({ people: [], platforms: [], longest_day: null });
    await expect(bad).rejects.toMatchObject({ code: 'invalid_argument' });
});

it('records each changed calendar attribute once', () => {
    // Arrange
    const { feed } = setup({ events: [event()] });
    const cursor = feed.cursor();

    // Act
    feed.observe([
        event({
            isAllDay: true,
            location: 'Room',
            isCancelled: true,
            isPrivate: true,
            responseType: 'tentative',
        }),
    ]);
    const result = feed.read(cursor, 1);

    // Assert
    expect(result.changes[0].changed).toEqual([
        'time',
        'location',
        'my_response',
        'cancelled',
        'other',
    ]);
});

it('expires old cursors and evicts old handles after reaching capacity', () => {
    // Arrange
    const { feed } = setup({ events: [] });
    const cursor = feed.cursor();
    const events = Array.from({ length: 501 }, (_, i) => event({ id: String(i) }));

    // Act
    feed.observe(events);
    for (const e of events) feed.rememberId(e.id, `public-${e.id}`);
    const stale = feed.read(cursor, 5);
    const fresh = feed.read(feed.cursor(), 5);

    // Assert
    expect(feed.publicIdOf('0')).toBeUndefined();
    expect(feed.publicIdOf('500')).toBe('public-500');
    expect(stale.resetReason).toBe('expired');
    expect(fresh.changes).toEqual([]);
    expect(feed.parse(feed.cursor(502))).toBeNull();
});
