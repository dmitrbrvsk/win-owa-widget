import { describe, expect, it, vi } from 'vitest';

import { type NewToolDeps } from '../src/main/mcp/tool-types';
import { NO_MCP_CAPABILITIES } from '../src/shared/mcp';
import { McpToolError } from '../src/shared/mcp-errors';

import { allAccess, call, PERIOD, setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

const homoglyphAddress = `ivanov${String.fromCodePoint(1072)}@example.test`;

describe('new calendar MCP write tools', () => {
    it('create_meeting validates input and delegates creation after checks', async () => {
        const env = setup();
        const ok = await call(
            'create_meeting',
            {
                title: 'New',
                start: '2026-10-17T09:00:00Z',
                end: '2026-10-17T10:00:00Z',
                required: ['a@example.test'],
            },
            env,
        );
        expect(ok).toMatchObject({ created: true, invited: 1 });
        expect(env.deps.createMeeting).toHaveBeenCalledTimes(1);
        await expect(
            call(
                'create_meeting',
                { title: 'Past', start: '2026-10-15T09:00:00Z', end: '2026-10-15T10:00:00Z' },
                env,
            ),
        ).rejects.toBeInstanceOf(McpToolError);
        await expect(
            call(
                'create_meeting',
                {
                    title: 'Bad',
                    start: '2026-10-17T09:00:00Z',
                    end: '2026-10-17T10:00:00Z',
                    required: ['no-at'],
                },
                env,
            ),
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
        const again = await call(
            'respond_to_meeting',
            { event_id: inviteId, action: 'accept' },
            env,
        );
        expect(again).toMatchObject({ responded: false, unchanged: true });
    });

    it('reports a declined native dialog for create, cancel and respond without throwing', async () => {
        const own = event({ id: 'own', isOrganizer: true, responseType: 'organizer' });
        const invite = event({ id: 'inv', responseType: 'notResponded' });
        const env = setup({ events: [own, invite] });
        env.deps.createMeeting = vi.fn(async () => ({ created: false }));
        env.deps.cancelMeeting = vi.fn(async () => ({ removed: false }));
        env.deps.respond = vi.fn(async () => ({ responded: false }));
        const created = await call(
            'create_meeting',
            { title: 'New', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z' },
            env,
        );
        expect(created).toMatchObject({ created: false });
        const cancelled = await call('cancel_meeting', { event_id: env.ids.idFor('own') }, env);
        expect(cancelled).toMatchObject({ removed: false });
        const answered = await call(
            'respond_to_meeting',
            { event_id: env.ids.idFor('inv'), action: 'accept' },
            env,
        );
        expect(answered).toMatchObject({ responded: false, cancelled: true });
    });

    it('write tools re-check the session after the native dialog', async () => {
        let active = true;
        const env = setup({}, allAccess(), {
            assertActive: () => {
                if (!active) throw new Error('MCP access revoked');
            },
        });
        env.deps.createMeeting = vi.fn<NewToolDeps['createMeeting']>(
            async (_input, _account, check) => {
                active = false;
                check?.();
                return { created: true };
            },
        );
        await expect(
            call(
                'create_meeting',
                { title: 'New', start: '2026-10-17T09:00:00Z', end: '2026-10-17T10:00:00Z' },
                env,
            ),
        ).rejects.toThrow('MCP access revoked');
    });

    it('create_meeting passes the requested account to the calendar', async () => {
        const env = setup({ allowedAccounts: new Set(['a', 'b']) }, allAccess(), {
            scopes: { a: allAccess(), b: allAccess() },
        });
        await call(
            'create_meeting',
            {
                title: 'New',
                start: '2026-10-17T09:00:00Z',
                end: '2026-10-17T10:00:00Z',
                account_id: 'b',
            },
            env,
        );
        expect(env.deps.createMeeting).toHaveBeenCalledWith(
            expect.objectContaining({ title: 'New' }),
            'b',
            expect.any(Function),
        );
    });

    it('create_meeting rejects a look-alike address that is not plain ASCII', async () => {
        const env = setup();
        await expect(
            call(
                'create_meeting',
                {
                    title: 'New',
                    start: '2026-10-17T09:00:00Z',
                    end: '2026-10-17T10:00:00Z',
                    required: [homoglyphAddress],
                },
                env,
            ),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
        expect(env.deps.createMeeting).not.toHaveBeenCalled();
    });

    it('uses the primary directory and respects explicit account permissions', async () => {
        const locked = { enabled: true, allowTitles: true, ...NO_MCP_CAPABILITIES };
        const env = setup(
            { primaryAccountId: 'a', allowedAccounts: new Set(['a', 'b']) },
            allAccess(),
            {
                scopes: { a: allAccess(), b: locked },
            },
        );
        const people = await call('find_people', { query: 'Al' }, env);
        expect(people?.people).toHaveLength(1);
        expect(env.deps.resolvePeople).toHaveBeenCalledWith('Al', 'a');
        await expect(
            call('find_people', { query: 'Al', account_id: 'b' }, env),
        ).rejects.toMatchObject({
            code: 'setting_disabled',
        });
        await expect(
            call('find_people', { query: 'Al', account_id: 'c' }, env),
        ).rejects.toMatchObject({
            code: 'not_found',
        });
    });
});

it.each([
    ['find_people', { query: 'Alice' }],
    ['find_free_slots', { emails: ['alice@corp.test'] }],
    ['get_person_profile', { email: 'alice@corp.test' }],
    ['get_my_org', {}],
] as const)('requires an explicit secondary directory for %s', async (tool, args) => {
    const env = setup(
        { allowedAccounts: new Set(['work', 'home']), primaryAccountId: 'work' },
        allAccess(),
        {
            scopes: { work: { enabled: true, allowTitles: false }, home: allAccess() },
        },
    );
    await expect(call(tool, args, env)).rejects.toMatchObject({ code: 'invalid_argument' });
    for (const lookup of [
        env.deps.resolvePeople,
        env.deps.availability,
        env.deps.profile,
        env.deps.ownEmail,
        env.deps.org,
    ])
        expect(lookup).not.toHaveBeenCalled();
    await expect(call(tool, { ...args, account_id: 'home' }, env)).resolves.toBeDefined();
});
