import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { callBridge } from '../src/mcp/bridge-client';
import { readPrivateJson, writePrivateJson } from '../src/mcp/private-files';
import { MAX_REQUEST_BYTES } from '../src/mcp/wire';

const send = vi.hoisted(() => vi.fn());
vi.mock('node:http', () => ({ request: send }));
afterEach(() => {
    vi.useRealTimers();
    send.mockReset();
});
function connection() {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'widget-client-'));
    const path = nodePath.join(directory, 'connection.json');
    writePrivateJson(path, { format: 1, key: randomBytes(32).toString('base64url'), port: 40_123 });
    return { path, remove: () => rmSync(directory, { recursive: true, force: true }) };
}
it('requires an absolute MCP configuration path', () => {
    // Arrange
    const path = 'connection.json';

    // Act
    const load = () => readPrivateJson(path);

    // Assert
    expect(load).toThrow('absolute');
});

it('rejects oversized requests before contacting the bridge', async ({ onTestFinished }) => {
    // Arrange
    const h = connection();
    onTestFinished(h.remove);
    const input = { query: 'a'.repeat(MAX_REQUEST_BYTES) };

    // Act
    const result = callBridge(h.path, 'find_people', input);

    // Assert
    await expect(result).rejects.toThrow('MCP unavailable');
    expect(send).not.toHaveBeenCalled();
});

it('terminates a pending request at its deadline without leaking connection details', async ({
    onTestFinished,
}) => {
    // Arrange
    vi.useFakeTimers();
    const h = connection();
    onTestFinished(h.remove);
    const listeners = new Map<string, (e: Error) => void>();
    const destroy = vi.fn((e: Error) => listeners.get('error')?.(e));
    send.mockReturnValue({
        on: (name: string, handler: (e: Error) => void) => listeners.set(name, handler),
        end: vi.fn(),
        destroy,
    });

    // Act
    const result = callBridge(h.path, 'get_status', {}).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(60_000);
    const error = await result;

    // Assert
    expect(destroy).toHaveBeenCalledOnce();
    expect(String(error)).toContain('MCP unavailable');
    expect(String(error)).not.toContain(h.path);
});

it.each([
    ['prepare_mail', 300_000],
    ['move_mail', 300_000],
    ['set_mail_read', 300_000],
    ['set_mail_flag', 300_000],
    ['create_meeting', 300_000],
    ['list_mail', 60_000],
])('leaves %s enough time for its native dialog', async (tool, deadline) => {
    // Arrange
    vi.useFakeTimers();
    const h = connection();
    const listeners = new Map<string, (e: Error) => void>();
    const destroy = vi.fn((e: Error) => listeners.get('error')?.(e));
    const listen = (name: string, handler: (e: Error) => void) => listeners.set(name, handler);
    send.mockReturnValue({ on: listen, once: listen, end: vi.fn(), destroy });

    // Act
    const result = callBridge(h.path, tool, {}).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(deadline - 1);
    const early = destroy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);
    await result;
    h.remove();

    // Assert
    expect(early).toBe(0);
    expect(destroy).toHaveBeenCalledOnce();
});
