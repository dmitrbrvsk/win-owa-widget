import { expect, it, vi } from 'vitest';

import { type BridgeCall } from '../src/mcp/server';
import { MCP_TOOL_NAMES, MCP_WRITE_TOOLS } from '../src/shared/mcp';

import { connect } from './mcpStdioSession';

it('advertises the calendar tools with strict input schemas over real SDK stdio', async () => {
    const bridge = vi.fn<BridgeCall>().mockResolvedValue({ metadata: { demo: true } });
    const session = await connect(bridge);
    try {
        const listed = await session.exchange('tools/list', {});
        const result = listed.result as {
            tools: Array<{
                name: string;
                annotations: { readOnlyHint: boolean; destructiveHint: boolean };
                inputSchema: { additionalProperties: boolean };
            }>;
        };
        expect(result.tools.map((tool) => tool.name)).toEqual([...MCP_TOOL_NAMES]);
        for (const tool of result.tools) {
            expect(tool.inputSchema.additionalProperties).toBe(false);
            const write = (MCP_WRITE_TOOLS as readonly string[]).includes(tool.name);
            expect(tool.annotations.readOnlyHint).toBe(!write);
            expect(tool.annotations.destructiveHint).toBe(write);
        }
        const called = await session.exchange('tools/call', { name: 'get_status', arguments: {} });
        expect(called.result).toMatchObject({ structuredContent: { metadata: { demo: true } } });
        expect(bridge).toHaveBeenCalledExactlyOnceWith(
            '/private/connection.json',
            'get_status',
            {},
            expect.any(AbortSignal),
        );
    } finally {
        await session.close();
    }
});

it('rejects unknown operations, extra fields, invalid dates and excessive limits before bridge access', async () => {
    const bridge = vi.fn<BridgeCall>();
    const session = await connect(bridge);
    try {
        const invalid = [
            { name: 'delete_meeting', arguments: {} },
            { name: 'get_status', arguments: { password: 'fixture' } },
            {
                name: 'list_meetings',
                arguments: { start: '2026-10-16', end: '2026-10-17T00:00:00Z' },
            },
            {
                name: 'list_meetings',
                arguments: {
                    start: '2026-10-16T00:00:00Z',
                    end: '2026-10-17T00:00:00Z',
                    limit: 101,
                },
            },
            {
                name: 'search_meetings',
                arguments: {
                    start: '2026-10-16T00:00:00Z',
                    end: '2026-10-17T00:00:00Z',
                    query: ' ',
                },
            },
        ];
        for (const args of invalid) {
            // eslint-disable-next-line no-await-in-loop -- Each exchange has a single response listener; these protocol probes intentionally run in order.
            const response = await session.exchange('tools/call', args);
            expect(response.error ?? response.result).toBeDefined();
            expect(JSON.stringify(response)).toMatch(/error|isError/);
        }
        expect(bridge).not.toHaveBeenCalled();
    } finally {
        await session.close();
    }
});

it('passes a typed tool refusal through with its error_code and message', async () => {
    const bridge = vi
        .fn<BridgeCall>()
        .mockResolvedValue({ toolError: { code: 'setting_disabled', message: 'off' } });
    const session = await connect(bridge);
    try {
        const response = await session.exchange('tools/call', {
            name: 'create_meeting',
            arguments: {
                title: 'X',
                start: '2026-10-17T09:00:00Z',
                end: '2026-10-17T10:00:00Z',
            },
        });
        expect(response.result).toEqual({
            isError: true,
            content: [{ type: 'text', text: 'tool error (setting_disabled)' }],
            structuredContent: { error_code: 'setting_disabled', message: 'off' },
        });
    } finally {
        await session.close();
    }
});

it('passes account_id through the schemas of account-scoped tools', async () => {
    const bridge = vi.fn<BridgeCall>().mockResolvedValue({ metadata: { demo: true } });
    const session = await connect(bridge);
    try {
        const cases = [
            { name: 'find_people', arguments: { query: 'Al', account_id: 'acct-2' } },
            {
                name: 'find_free_slots',
                arguments: { emails: ['a@example.test'], account_id: 'acct-2' },
            },
            { name: 'get_my_org', arguments: { account_id: 'acct-2' } },
            {
                name: 'get_person_profile',
                arguments: { email: 'a@example.test', account_id: 'acct-2' },
            },
            { name: 'find_events_with_person', arguments: { person: 'Al', account_id: 'acct-2' } },
            {
                name: 'create_meeting',
                arguments: {
                    title: 'X',
                    start: '2026-10-17T09:00:00Z',
                    end: '2026-10-17T10:00:00Z',
                    account_id: 'acct-2',
                },
            },
        ];
        for (const args of cases) {
            // eslint-disable-next-line no-await-in-loop -- Each exchange has a single response listener; these protocol probes intentionally run in order.
            const response = await session.exchange('tools/call', args);
            expect(response.result).toMatchObject({
                structuredContent: { metadata: { demo: true } },
            });
        }
        expect(
            bridge.mock.calls.map(([, tool, args]) => [
                tool,
                (args as { account_id?: string }).account_id,
            ]),
        ).toEqual(cases.map((item) => [item.name, 'acct-2']));
    } finally {
        await session.close();
    }
});

it('redacts arbitrary bridge errors instead of exposing local secrets to the MCP client', async () => {
    const bridge = vi.fn<BridgeCall>().mockRejectedValue(new Error('secret query /private/token'));
    const session = await connect(bridge);
    try {
        const response = await session.exchange('tools/call', {
            name: 'get_status',
            arguments: {},
        });
        expect(response.result).toEqual({
            isError: true,
            content: [{ type: 'text', text: 'OWA Widget MCP request unavailable.' }],
        });
        expect(JSON.stringify(response)).not.toMatch(/secret|private|token/);
    } finally {
        await session.close();
    }
});

it('exposes all four read-only workday tools and rejects scope overrides before the bridge', async () => {
    const bridge = vi.fn<BridgeCall>().mockResolvedValue({ ok: true });
    const session = await connect(bridge);
    try {
        for (const [name, args] of Object.entries({
            get_morning_briefing: {},
            search_meeting_context: { query: 'new API' },
            prepare_meeting: { event_id: 'opaque' },
            find_commitments: { account_id: 'mail' },
        })) {
            // eslint-disable-next-line no-await-in-loop -- One stdio exchange at a time.
            const response = await session.exchange('tools/call', { name, arguments: args });
            expect(response.result).toMatchObject({ structuredContent: { ok: true } });
            expect(bridge).toHaveBeenLastCalledWith(
                expect.anything(),
                name,
                args,
                expect.any(AbortSignal),
            );
            expect(MCP_WRITE_TOOLS).not.toContain(name);
        }
        await session.exchange('tools/call', {
            name: 'prepare_meeting',
            arguments: { event_id: 'opaque', account_id: 'other' },
        });
        await session.exchange('tools/call', {
            name: 'search_meeting_context',
            arguments: { query: 'API', limit: 11 },
        });
        expect(bridge).toHaveBeenCalledTimes(4);
    } finally {
        await session.close();
    }
});
