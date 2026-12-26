import { describe, expect, it } from 'vitest';

import { McpToolError, toolErrorOf, toolErrorPayload } from '../src/shared/mcp-errors';

import { allAccess, call, PERIOD, setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

const homoglyphAddress = `ivanov${String.fromCodePoint(1072)}@example.test`;
const noCaps = {
    allowPeople: false,
    allowAvailability: false,
    allowCreate: false,
    allowCancel: false,
    allowRespond: false,
};

describe('new calendar MCP read tools', () => {
    it('rejects unknown tools', async () => {
        const env = setup();
        expect(await env.tools.handle('unknown_tool', {}, env.ctx)).toBeUndefined();
    });

    it('get_current_and_next separates current, next, all-day and free time', async () => {
        const events = [
            event({ id: 'now', start: '2026-10-16T09:30:00Z', end: '2026-10-16T10:30:00Z' }),
            event({ id: 'next', start: '2026-10-16T11:00:00Z', end: '2026-10-16T12:00:00Z' }),
            event({
                id: 'all',
                isAllDay: true,
                start: '2026-10-16T00:00:00Z',
                end: '2026-10-17T00:00:00Z',
            }),
        ];
        const env = setup({ events });
        const result = await call('get_current_and_next', {}, env);
        expect(result?.current).toHaveLength(1);
        expect(result?.next).toHaveLength(1);
        expect(result?.all_day).toHaveLength(1);
        expect(result?.free_until).toBeNull();
    });

    it('list_events filters by visible text, response, cancellation and all-day flags', async () => {
        const events = [
            event({ id: 'a', title: 'Sprint review', responseType: 'accepted' }),
            event({ id: 'b', title: 'Sprint cancellation', isCancelled: true }),
            event({ id: 'c', title: 'Other', isAllDay: true }),
        ];
        const env = setup({ events });
        const withQuery = await call(
            'list_events',
            { ...PERIOD, query: 'sprint', include_cancelled: true },
            env,
        );
        expect(withQuery?.total).toBe(2);
        const onlyAccepted = await call(
            'list_events',
            { ...PERIOD, response: ['accepted'], include_all_day: false },
            env,
        );
        expect(onlyAccepted?.total).toBe(1);
        const noAllDay = await call('list_events', { ...PERIOD, include_all_day: false }, env);
        expect(
            (noAllDay?.meetings as Array<{ start: string }>).every(
                (m) => m.start !== '2026-10-16T00:00:00.000Z',
            ),
        ).toBe(true);
    });

    it('requires explicit capability permissions and reports setting_disabled', async () => {
        const locked = {
            enabled: true,
            allowTitles: true,
            allowDetails: false,
            allowPeople: false,
            allowAvailability: false,
            allowCreate: false,
            allowCancel: false,
            allowRespond: false,
        };
        const own = event({ id: 'own', isOrganizer: true, responseType: 'organizer' });
        const invite = event({ id: 'inv', responseType: 'notResponded' });
        const env = setup({ events: [own, invite] }, locked);
        const ownId = env.ids.idFor('own');
        const inviteId = env.ids.idFor('inv');
        const refused = [
            ['get_event_details', { event_id: ownId }],
            ['find_people', { query: 'Al' }],
            ['get_my_org', {}],
            ['get_person_profile', { email: 'alice@example.test' }],
            ['find_free_slots', { emails: ['alice@example.test'] }],
            [
                'create_meeting',
                { title: 'X', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z' },
            ],
            ['cancel_meeting', { event_id: ownId }],
            ['respond_to_meeting', { event_id: inviteId, action: 'accept' }],
        ] as const;
        for (const [tool, args] of refused) {
            // eslint-disable-next-line no-await-in-loop -- Each refusal is checked in order against the same locked session.
            await expect(call(tool, args, env)).rejects.toMatchObject({
                code: 'setting_disabled',
            });
        }
    });

    it('find_free_slots validates addresses and rejects a period too far from today', async () => {
        const env = setup();
        await expect(
            call('find_free_slots', { emails: ['not-an-email'] }, env),
        ).rejects.toMatchObject({
            code: 'invalid_argument',
        });
        await expect(
            call(
                'find_free_slots',
                {
                    emails: ['alice@example.test'],
                    from: '2035-01-01T00:00:00Z',
                    to: '2035-01-02T00:00:00Z',
                },
                env,
            ),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
        const ok = await call('find_free_slots', { emails: ['Alice@Example.test'] }, env);
        expect(env.deps.availability).toHaveBeenCalledWith(
            expect.objectContaining({ emails: ['alice@example.test'] }),
            undefined,
        );
        expect(Array.isArray(ok?.slots)).toBe(true);
    });

    it('get_event_details loads attendees and description with the details capability', async () => {
        const env = setup();
        const list = await call('list_events', { ...PERIOD }, env);
        const [{ id }] = list?.meetings as Array<{ id: string }>;
        const details = await call('get_event_details', { event_id: id }, env);
        expect(details?.attendees).toEqual([
            { name: 'Alice', email: 'alice@example.test', kind: 'required', response: 'accepted' },
        ]);
        expect(details?.description).toBe('Agenda body');
        expect(env.deps.details).toHaveBeenCalledTimes(1);
    });

    it('privacy mode hides titles everywhere, including details, search and matching', async () => {
        const env = setup({ privacyMode: true });
        const list = await call('list_events', { ...PERIOD }, env);
        expect(list?.metadata).toMatchObject({ titlesIncluded: false });
        expect(JSON.stringify(list)).not.toContain('Planning');
        const secret = await call('list_events', { ...PERIOD, query: 'secret organizer' }, env);
        expect(secret?.total).toBe(0);
        const [{ id }] = list?.meetings as Array<{ id: string }>;
        await expect(call('get_event_details', { event_id: id }, env)).rejects.toMatchObject({
            code: 'unavailable',
        });
        const matched = await call(
            'match_event',
            { start: '2026-10-16T10:10:00Z', duration_minutes: 30, title_hint: 'plan' },
            env,
        );
        expect(matched?.total_candidates).toBe(0);
    });

    it('matches meetings around a moment by overlap and visible hint', async () => {
        const env = setup();
        const result = await call(
            'match_event',
            { start: '2026-10-16T09:30:00Z', duration_minutes: 40, title_hint: 'plan' },
            env,
        );
        expect(result?.candidates).toHaveLength(1);
        expect(result?.confidence).toBe('high');
    });

    it('computes schedule statistics from the loaded view', async () => {
        const env = setup();
        const result = await call(
            'get_schedule_stats',
            { from: '2026-10-16T00:00:00Z', to: '2026-10-17T00:00:00Z' },
            env,
        );
        expect(result?.totals).toMatchObject({ meetings: 1 });
    });

    it('find_events_with_person finds title and attendee matches only when visible', async () => {
        const env = setup();
        const result = await call('find_events_with_person', { person: 'alice' }, env);
        expect(result?.matches).toHaveLength(1);
        const title = await call('find_events_with_person', { person: 'planning' }, env);
        expect(title?.matches).toHaveLength(1);
        // The organizer is visible only with details enabled; privacy mode hides it again.
        expect(
            (await call('find_events_with_person', { person: 'secret' }, env))?.matches,
        ).toHaveLength(1);
        const hidden = setup({ privacyMode: true });
        expect(
            (await call('find_events_with_person', { person: 'secret' }, hidden))?.matches,
        ).toHaveLength(0);
    });

    it('find_events_with_person filters by account_id in a multi-account view', async () => {
        const env = setup(
            {
                allowedAccounts: new Set(['a', 'b']),
                events: [
                    event({ id: 'ea', accountId: 'a', title: 'Planning', organizer: 'Alice' }),
                    event({ id: 'eb', accountId: 'b', title: 'Planning', organizer: 'Alice' }),
                ],
            },
            allAccess(),
            { scopes: { a: allAccess(), b: allAccess() } },
        );
        const onlyA = await call(
            'find_events_with_person',
            { person: 'planning', account_id: 'a' },
            env,
        );
        expect(onlyA?.matches).toHaveLength(1);
        const all = await call('find_events_with_person', { person: 'planning' }, env);
        expect(all?.matches).toHaveLength(2);
    });

    it('get_changes returns the same opaque id for a removed meeting', async () => {
        const env = setup();
        const listed = await call('list_events', { ...PERIOD }, env);
        const [{ id }] = listed?.meetings as Array<{ id: string }>;
        const first = await call('get_changes', {}, env);
        env.view.events = [];
        env.feed.observe(env.view.events, 2000);
        const feed = await call('get_changes', { since_cursor: first?.cursor }, env);
        expect(feed?.changes).toEqual([
            expect.objectContaining({ type: 'event_removed', event_id: id }),
        ]);
    });

    it('org chart and profile tools require the people capability', async () => {
        const env = setup();
        const org = await call('get_my_org', {}, env);
        expect(org?.in_directory).toBe(true);
        const profile = await call('get_person_profile', { email: 'alice@example.test' }, env);
        expect(profile).toMatchObject({ name: 'Alice', in_directory: true });
        await expect(call('get_my_org', { email: 'not-an-email' }, env)).rejects.toMatchObject({
            code: 'invalid_argument',
        });
        await expect(
            call('get_person_profile', { email: 'not-an-email' }, env),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
        await expect(
            call('get_person_profile', { email: homoglyphAddress }, env),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
    });

    it('get_schedule_stats exposes people and platforms only when details are allowed', async () => {
        const withPlatform = event({
            id: 'linked',
            title: 'Planning',
            organizer: 'Secret Organizer',
            joinUrl: 'https://teams.microsoft.com/l/meetup-join/x',
            platform: 'teams',
        });
        const allowed = setup(
            { events: [withPlatform] },
            { enabled: true, allowTitles: true, allowDetails: true, ...noCaps },
        );
        const full = await call(
            'get_schedule_stats',
            { from: '2026-10-16T00:00:00Z', to: '2026-10-17T00:00:00Z' },
            allowed,
        );
        expect(full?.platforms).toEqual([{ platform: 'teams', hours: 1, meetings: 1 }]);
        expect(full?.people).toHaveLength(1);
        const basic = setup(
            { events: [withPlatform] },
            {
                enabled: true,
                allowTitles: false,
                allowDetails: false,
                allowPeople: false,
                allowAvailability: false,
                allowCreate: false,
                allowCancel: false,
                allowRespond: false,
            },
        );
        const plain = await call(
            'get_schedule_stats',
            { from: '2026-10-16T00:00:00Z', to: '2026-10-17T00:00:00Z' },
            basic,
        );
        expect(plain?.totals).toMatchObject({ meetings: 1 });
        expect(plain?.platforms).toEqual([]);
        expect(plain?.people).toEqual([]);
    });

    it('tool errors serialise to safe coded payloads', () => {
        const failure = toolErrorPayload(new McpToolError('setting_disabled', 'off'));
        expect(toolErrorOf(failure)).toEqual({ code: 'setting_disabled', message: 'off' });
        expect(toolErrorOf({ toolError: { code: 'bogus', message: 'x' } })).toBeUndefined();
    });
});
