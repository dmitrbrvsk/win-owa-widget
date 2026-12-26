import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { McpAccessStore, NO_MCP_ACCESS } from '../src/main/mcp/access-store';
import { startReadBridge } from '../src/main/mcp/bridge';
import { McpController } from '../src/main/mcp/controller';
import { writePrivateJson } from '../src/mcp/private-files';

import { setup } from './mcpCalendarEnv';
import { ACCESS, event, TITLES, view } from './mcpCatalogFixtures';

vi.mock('../src/main/mcp/bridge', () => ({
    startReadBridge: vi.fn(async () => ({ connection: {}, close: vi.fn() })),
}));
const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0).toReversed()) dispose();
    vi.clearAllMocks();
});
function storage() {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'widget-grants-'));
    cleanup.push(() => rmSync(directory, { recursive: true, force: true }));
    return {
        directory,
        store: new McpAccessStore(directory),
        path: nodePath.join(directory, 'access.json'),
        sources: new Map([
            ['new', 'old'],
            ['other', 'second'],
        ]),
    };
}
it.each([
    ['old', true, 1],
    ['old', false, 0],
    ['absent', true, 0],
] as const)('migrates only enabled, matching legacy grants for %s (%s)', (id, enabled, count) => {
    // Arrange
    const h = storage();
    h.store.save(id, { ...TITLES, enabled });

    // Act
    const grants = h.store.loadScopes(h.sources);
    const next = new McpAccessStore(h.directory).loadScopes(h.sources);

    // Assert
    expect(grants.size).toBe(count);
    expect(next).toEqual(grants);
    expect(grants.has('new')).toBe(!!count);
    expect(existsSync(h.path)).toBe(!!count);
});

it.each([
    null,
    [],
    { format: 3, scopes: {} },
    { format: 2, scopes: [] },
    { format: 2, scopes: { new: { enabled: 1 } } },
])('rejects malformed saved grants %j', (raw) => {
    // Arrange
    const h = storage();
    writePrivateJson(h.path, raw);

    // Act
    const grants = h.store.loadScopes(h.sources);

    // Assert
    expect(grants.size).toBe(0);
});

it('removes grants for deleted or disabled accounts from disk', () => {
    // Arrange
    const h = storage();
    h.store.saveScopes(
        new Map([
            ['new', TITLES],
            ['other', NO_MCP_ACCESS],
            ['gone', TITLES],
        ]),
    );

    // Act
    const grants = h.store.loadScopes(h.sources);
    h.sources.set('gone', 'third');
    const restored = h.store.loadScopes(h.sources);

    // Assert
    expect([...grants.keys()]).toEqual(['new']);
    expect(restored).toEqual(grants);
});

async function controller(scoped = true) {
    const h = storage();
    const source = {
        id: 'work',
        label: 'Work',
        owner: 'owner',
        revision: 1,
        sync: { phase: 'ok' as const },
    };
    const confirm = vi.fn(async () => true);
    const env = setup();
    const calendar = view({
        events: [event({ accountId: 'work' }), event({ accountId: 'home', id: 'hidden' })],
    });
    const instance = new McpController({
        directory: h.directory,
        cliPath: 'widget.js',
        confirm,
        view: () => calendar,
        sources: scoped ? () => [source] : undefined,
        tools: () => env.tools,
    });
    cleanup.push(() => instance.close());
    await instance.initialize();
    return { instance, confirm, source, calendar, ...h };
}
it('requests consent only for expansion and removes the last grant on disable', async () => {
    // Arrange
    const { instance, confirm, path } = await controller();
    await instance.setAccess(ACCESS, 'work');

    // Act
    await instance.setAccess(ACCESS, 'work');
    await instance.setAccess(TITLES, 'work');
    await instance.setAccess(ACCESS, 'work');
    const off = await instance.setAccess(NO_MCP_ACCESS, 'work');
    await instance.setAccess(NO_MCP_ACCESS, 'work');

    // Assert
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(off.running).toBe(false);
    expect(existsSync(path)).toBe(false);
    expect(startReadBridge).toHaveBeenCalledTimes(3);
});

it('invalidates an outstanding consent if the user disables access', async () => {
    // Arrange
    const { instance, confirm } = await controller();
    const approval = Promise.withResolvers<boolean>();
    confirm.mockReturnValueOnce(approval.promise);

    // Act
    const request = instance.setAccess(TITLES, 'work');
    await instance.setAccess(NO_MCP_ACCESS, 'work');
    approval.resolve(true);

    // Assert
    await expect(request).rejects.toThrow('expired');
    expect(startReadBridge).not.toHaveBeenCalled();
});

it('does not request access to a missing source', async () => {
    // Arrange
    const { instance, confirm } = await controller();

    // Act
    const request = instance.setAccess(TITLES, 'missing');

    // Assert
    await expect(request).rejects.toThrow('не найден');
    expect(confirm).not.toHaveBeenCalled();
});

it.each([true, false])(
    'projects only granted meetings and revokes an open session (scoped %s)',
    async (scoped) => {
        // Arrange
        const { instance } = await controller(scoped);
        await instance.setAccess(TITLES, 'work');
        const read = vi.mocked(startReadBridge).mock.calls[0][0];
        const args = { from: '2026-10-16T00:00:00Z', to: '2026-10-17T00:00:00Z' };

        // Act
        const result = await read('list_events', args);
        const unknown = await Promise.resolve(read('unknown', {})).catch((error: unknown) => error);
        instance.close();
        const revoked = read('list_events', args);

        // Assert
        expect(result.total).toBe(scoped ? 1 : 2);
        expect(String(unknown)).toContain('Invalid MCP operation');
        await expect(revoked).rejects.toThrow('revoked');
    },
);

it('closes a delayed bridge when the application shuts down during startup', async () => {
    // Arrange
    const { instance, store } = await controller();
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof startReadBridge>>>();
    const close = vi.fn();
    vi.mocked(startReadBridge).mockReturnValueOnce(pending.promise);

    // Act
    const enabling = instance.setAccess(TITLES, 'work');
    await vi.waitFor(() => expect(startReadBridge).toHaveBeenCalledOnce());
    instance.close();
    pending.resolve({ connection: {} as never, close });
    await enabling;

    // Assert
    expect(close).toHaveBeenCalledOnce();
    expect(existsSync(store.connectionFile)).toBe(false);
});
