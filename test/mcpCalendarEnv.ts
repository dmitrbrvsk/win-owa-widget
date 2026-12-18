import { vi } from 'vitest';

import { NewCalendarTools, type NewToolDeps } from '../src/main/mcp/calendarTools';
import { type McpCalendarView } from '../src/main/mcp/catalogProjection';
import { ChangeFeed } from '../src/main/mcp/changeFeed';
import { OpaqueIds } from '../src/main/mcp/opaqueIds';
import { type ToolContext } from '../src/main/mcp/toolbox';
import { type McpAccess } from '../src/shared/mcp';
import { type AvailabilityResult } from '../src/shared/types';

import { event, RANGE } from './mcpCatalogFixtures';

export const PERIOD = { from: RANGE.start, to: RANGE.end };

const ALL = {
    allowDetails: true,
    allowPeople: true,
    allowAvailability: true,
    allowCreate: true,
    allowCancel: true,
    allowRespond: true,
};

export function allAccess(): McpAccess {
    return { enabled: true, allowTitles: true, ...ALL };
}

export function setup(
    patch: Partial<McpCalendarView> = {},
    access: McpAccess = allAccess(),
    extra: { assertActive?: () => void; scopes?: Record<string, McpAccess> } = {},
) {
    const view: McpCalendarView = {
        account: 'acct',
        revision: 1,
        events: [
            event({
                id: 'raw-1',
                title: 'Planning',
                organizer: 'Secret Organizer',
                location: 'Room 5',
            }),
        ],
        privacyMode: false,
        sync: { phase: 'ok' },
        version: '1',
        demo: false,
        ...patch,
    };
    const feed = new ChangeFeed();
    const ids = new OpaqueIds((rawId, id) => feed.rememberId(rawId, id));
    ids.reconcile(view.account, view.revision, new Set(view.events.map((e) => e.id)));
    feed.observe(view.events);
    const accessFor = (accountId: string | undefined): McpAccess => {
        if (extra.scopes && accountId)
            return extra.scopes[accountId] ?? { enabled: true, allowTitles: false };
        return access;
    };
    const ctx: ToolContext = {
        view,
        access,
        ids,
        feed,
        accessFor,
        assertActive: extra.assertActive ?? (() => {}),
    };
    const deps: NewToolDeps = {
        ownEmail: vi.fn(async () => 'me@example.test'),
        now: () => new Date('2026-10-16T09:55:00Z'),
        findEvent: (handle, activeCtx) => {
            const raw = ids.rawIdOf(handle);
            const found = activeCtx.view.events.find((e) => e.id === raw);
            return found
                ? { event: found, accountId: found.accountId, localId: found.id }
                : undefined;
        },
        project: (e, id, activeCtx) => ({
            id,
            start: e.start,
            end: e.end,
            ...(activeCtx.accessFor(e.accountId).allowTitles && !activeCtx.view.privacyMode
                ? { title: e.title }
                : {}),
        }),
        details: vi.fn(async () => ({
            attendees: [
                {
                    name: 'Alice',
                    email: 'alice@example.test',
                    kind: 'required' as const,
                    response: 'accepted' as const,
                },
            ],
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
        profile: vi.fn(async () => ({
            name: 'Alice',
            email: 'alice@example.test',
            inDirectory: true,
        })),
        availability: vi.fn(
            async (): Promise<AvailabilityResult> => ({
                start: '2026-10-16T00:00:00Z',
                end: '2026-10-16T06:00:00Z',
                slotMinutes: 30,
                people: [{ email: 'alice@example.test', digits: '00220022' }],
            }),
        ),
        createMeeting: vi.fn(async () => ({ status: 'created' as const })),
        cancelMeeting: vi.fn(async () => ({ status: 'cancelledMeeting' })),
        respond: vi.fn(async () => {}),
    };
    return { tools: new NewCalendarTools(deps), ctx, deps, view, ids, feed };
}

export type Env = ReturnType<typeof setup>;

export async function call(
    tool: string,
    args: Record<string, unknown>,
    env: Env = setup(),
) {
    return env.tools.handle(tool, args, env.ctx);
}
