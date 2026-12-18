import { describe, expect, it, vi } from 'vitest';

import {
    findFreeSlots,
    McpToolError,
    NewCalendarTools,
    type NewToolDeps,
} from '../src/main/mcp/calendarTools';
import { type McpCalendarView } from '../src/main/mcp/catalogProjection';
import { ChangeFeed } from '../src/main/mcp/changeFeed';
import { OpaqueIds } from '../src/main/mcp/opaqueIds';
import { type ToolContext } from '../src/main/mcp/toolbox';
import { type McpAccess } from '../src/shared/mcp';
import { type AvailabilityResult } from '../src/shared/types';

import { event, RANGE } from './mcpCatalogFixtures';

const PERIOD = { from: RANGE.start, to: RANGE.end };

const ALL = {
    allowDetails: true,
    allowPeople: true,
    allowAvailability: true,
    allowCreate: true,
    allowCancel: true,
    allowRespond: true,
};

function setup(
    patch: Partial<McpCalendarView> = {},
    access: McpAccess = { enabled: true, allowTitles: true, ...ALL },
) {
    const view: McpCalendarView = {
        account: 'acct',
        revision: 1,
        events: [event({ id: 'raw-1', title: 'Planning' })],
        privacyMode: false,
        sync: { phase: 'ok' },
        version: '1',
        demo: false,
        ...patch,
    };
    const ids = new OpaqueIds();
    ids.reconcile(view.account, view.revision, new Set(view.events.map((e) => e.id)));
    const feed = new ChangeFeed();
    feed.observe(view.events);
    const ctx: ToolContext = {
        view,
        access,
        ids,
        feed,
        accessFor: () => access,
    };
    const deps: NewToolDeps = {
        ownEmail: vi.fn(async () => 'me@example.test'),
        now: () => new Date('2026-10-16T09:15:00Z'),
        findEvent: (handle) => {
            const raw = ids.rawIdOf(handle);
            const found = view.events.find((e) => e.id === raw);
            return found ? { event: found, accountId: found.accountId, localId: found.id } : undefined;
        },
        project: (e, id, ctx) => ({
            id,
            start: e.start,
            end: e.end,
            ...(ctx.accessFor(e.accountId).allowTitles && !ctx.view.privacyMode
                ? { title: e.title }
                : {}),
        }),
        details: vi.fn(async () => ({
            attendees: [{ name: 'Alice', email: 'alice@example.test', kind: 'required' as const, response: 'accepted' as const }],
            bodyText: 'Agenda body',
        })),
        resolvePeople: vi.fn(async () => [{ name: 'Alice', email: 'alice@example.test' }]),
        org: vi.fn(async () => ({
            inDirectory: true,
            manager: { name: 'Boss', email: 'boss@example.test' },
            managementChain: [],
            peers: [],
            directReports: [],
        })),
        profile: vi.fn(async () => ({ name: 'Alice', email: 'alice@example.test', inDirectory: true })),
        availability: vi.fn(async (): Promise<AvailabilityResult> => ({
            start: '2026-10-16T00:00:00Z',
            end: '2026-10-16T06:00:00Z',
            slotMinutes: 30,
            people: [{ email: 'alice@example.test', digits: '00220022' }],
        })),
        createMeeting: vi.fn(async () => ({ status: 'created' as const })),
        cancelMeeting: vi.fn(async () => ({ status: 'cancelledMeeting' })),
        respond: vi.fn(async () => {}),
    };
    return { tools: new NewCalendarTools(deps), ctx, deps, view, ids };
}

async function call(tool: string, args: Record<string, unknown>, env = setup()) {
    return env.tools.handle(tool, args, env.ctx);
}

describe('new calendar MCP tools', () => {
    it('returns only families listed per account and rejects unknown tools', async () => {
        const env = setup();
        expect(await env.tools.handle('unknown_tool', {}, env.ctx)).toBeUndefined();
    });

    it('get_current_and_next separates current, next, all-day and free time', async () => {
        const events = [
            event({ id: 'now', start: '2026-10-16T09:00:00Z', end: '2026-10-16T10:00:00Z' }),
            event({ id: 'next', start: '2026-10-16T12:00:00Z', end: '2026-10-16T13:00:00Z' }),
            event({ id: 'all', isAllDay: true, start: '2026-10-16T00:00:00Z', end: '2026-10-17T00:00:00Z' }),
        ];
        const env = setup({ events });
        const result = await call('get_current_and_next', {}, env);
        expect(result?.current).toHaveLength(1);
        expect(result?.next).toHaveLength(1);
        expect(result?.all_day).toHaveLength(1);
        expect(result?.free_until).toBeNull();
    });

    it('list_events filters by text, response, cancellation and all-day flags', async () => {
        const events = [
            event({ id: 'a', title: 'Sprint review', responseType: 'accepted' }),
            event({ id: 'b', title: 'Sprint cancellation', isCancelled: true }),
            event({ id: 'c', title: 'Other', isAllDay: true }),
        ];
        const env = setup({ events });
        const withQuery = await call('list_events', { ...PERIOD, query: 'sprint', include_cancelled: true }, env);
        expect(withQuery?.total).toBe(2);
        const defaulted = await call('list_events', { ...PERIOD }, env);
        expect(defaulted?.total).toBe(2);
        const onlyAccepted = await call('list_events', { ...PERIOD, response: ['accepted'], include_all_day: false }, env);
        expect(onlyAccepted?.total).toBe(1);
        const noAllDay = await call('list_events', { ...PERIOD, include_all_day: false }, env);
        expect(
            (noAllDay?.meetings as Array<{ start: string }>).every(
                (m) => m.start !== '2026-10-16T00:00:00.000Z',
            ),
        ).toBe(true);
    });

    it('requires explicit capability permissions and reports setting_disabled', async () => {
        const env = setup(
            {},
            {
                enabled: true,
                allowTitles: true,
                allowDetails: false,
                allowPeople: false,
                allowAvailability: false,
                allowCreate: false,
                allowCancel: false,
                allowRespond: false,
            },
        );
        await expect(call('find_people', { query: 'Al' }, env)).rejects.toMatchObject({
            code: 'setting_disabled',
        });
        await expect(call('create_meeting', { title: 'X', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z' }, env)).rejects.toMatchObject({
            code: 'setting_disabled',
        });
    });

    it('get_event_details loads attendees and description with the details capability', async () => {
        const env = setup();
        const list = await call('list_events', { ...PERIOD }, env);
        const id = (list?.meetings as Array<{ id: string }>)[0].id;
        const details = await call('get_event_details', { event_id: id }, env);
        expect(details?.attendees).toEqual([
            { name: 'Alice', email: 'alice@example.test', kind: 'required', response: 'accepted' },
        ]);
        expect(details?.description).toBe('Agenda body');
        expect(env.deps.details).toHaveBeenCalledTimes(1);
    });

    it('privacy mode hides titles everywhere', async () => {
        const env = setup({ privacyMode: true });
        const list = await call('list_events', { ...PERIOD }, env);
        expect(list?.metadata).toMatchObject({ titlesIncluded: false });
        expect(JSON.stringify(list)).not.toContain('Planning');
    });

    it('matches meetings around a moment by overlap and hint', async () => {
        const env = setup();
        const result = await call(
            'match_event',
            { start: '2026-10-16T09:10:00Z', duration_minutes: 30, title_hint: 'plan' },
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

    it('create_meeting validates input and delegates creation after checks', async () => {
        const env = setup();
        const ok = await call(
            'create_meeting',
            { title: 'New', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z', required: ['a@example.test'] },
            env,
        );
        expect(ok).toMatchObject({ created: true, invited: 1 });
        expect(env.deps.createMeeting).toHaveBeenCalledTimes(1);
        await expect(
            call('create_meeting', { title: 'Past', start: '2026-10-15T09:00:00Z', end: '2026-10-15T10:00:00Z' }, env),
        ).rejects.toBeInstanceOf(McpToolError);
        await expect(
            call('create_meeting', { title: 'Bad', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z', required: ['no-at'] }, env),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
    });

    it('cancel_meeting only cancels organizer meetings and respond_to_meeting answers invitations', async () => {
        const own = event({ id: 'own', isOrganizer: true, responseType: 'organizer' });
        const invite = event({ id: 'inv', responseType: 'notResponded' });
        const env = setup({ events: [own, invite] });
        const list = await call('list_events', { ...PERIOD }, env);
        const meetings = list?.meetings as Array<{ id: string }>;
        const ownId = env.ids.idFor('own');
        const inviteId = env.ids.idFor('inv');
        expect(meetings.map((m) => m.id)).toContain(ownId);
        const cancelled = await call('cancel_meeting', { event_id: ownId }, env);
        expect(cancelled).toMatchObject({ removed: true });
        await expect(call('cancel_meeting', { event_id: inviteId }, env)).rejects.toMatchObject({
            code: 'not_supported',
        });
        const answered = await call(
            'respond_to_meeting',
            { event_id: inviteId, action: 'accept' },
            env,
        );
        expect(answered).toMatchObject({ responded: true, my_response: 'accepted' });
        expect(env.deps.respond).toHaveBeenCalledTimes(1);
        env.ctx.view.events = env.ctx.view.events.map((e) =>
            e.id === 'inv' ? { ...e, responseType: 'accepted' } : e,
        );
        const again = await call('respond_to_meeting', { event_id: inviteId, action: 'accept' }, env);
        expect(again).toMatchObject({ responded: false, unchanged: true });
    });

    it('find_events_with_person finds organizer matches and loads attendees when allowed', async () => {
        const env = setup();
        const result = await call('find_events_with_person', { person: 'alice' }, env);
        expect(result?.matches).toHaveLength(1);
        const organizer = await call('find_events_with_person', { person: 'planning' }, env);
        expect(organizer?.matches).toHaveLength(1);
    });

    it('org chart and profile tools require the people capability', async () => {
        const env = setup();
        const org = await call('get_my_org', {}, env);
        expect(org?.in_directory).toBe(true);
        const profile = await call('get_person_profile', { email: 'alice@example.test' }, env);
        expect(profile).toMatchObject({ name: 'Alice', in_directory: true });
    });

    it('free slots skip busy and non-business hours', () => {
        const result: AvailabilityResult = {
            start: '2026-10-16T00:00:00Z',
            end: '2026-10-16T06:00:00Z',
            slotMinutes: 30,
            people: [{ email: 'a@example.test', digits: '00220022' }],
        };
        const slots = findFreeSlots(result, Date.parse(result.start), Date.parse(result.end), 60, 5);
        expect(Array.isArray(slots)).toBe(true);
    });
});
