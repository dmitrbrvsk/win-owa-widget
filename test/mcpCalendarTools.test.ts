import { describe, expect, it } from 'vitest';

import { findFreeSlots } from '../src/main/mcp/calendarTools';
import { McpToolError, toolErrorOf, toolErrorPayload } from '../src/shared/mcpErrors';
import { type AvailabilityResult } from '../src/shared/types';

import { call, PERIOD, setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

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
        const env = setup({}, locked);
        await expect(call('find_people', { query: 'Al' }, env)).rejects.toMatchObject({
            code: 'setting_disabled',
        });
        await expect(
            call(
                'create_meeting',
                { title: 'X', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z' },
                env,
            ),
        ).rejects.toMatchObject({ code: 'setting_disabled' });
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
    });

    it('tool errors serialise to safe coded payloads', () => {
        const failure = toolErrorPayload(new McpToolError('setting_disabled', 'off'));
        expect(toolErrorOf(failure)).toEqual({ code: 'setting_disabled', message: 'off' });
        expect(toolErrorOf({ toolError: { code: 'bogus', message: 'x' } })).toBeUndefined();
    });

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
});
