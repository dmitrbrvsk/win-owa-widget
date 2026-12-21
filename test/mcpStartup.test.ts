import nodePath from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { parseConnection } from '../src/mcp/wire';

const runtime = vi.hoisted(() => ({
    close: vi.fn<() => Promise<void>>(),
    createMcpServer: vi.fn(),
    serveStdio: vi.fn<(factory: () => unknown, options: { onerror: () => void }) => unknown>(),
}));
vi.mock('../src/mcp/server', () => ({ createMcpServer: runtime.createMcpServer }));
vi.mock('@modelcontextprotocol/server/stdio', () => ({
    StdioServerTransport: class {},
    serveStdio: runtime.serveStdio,
}));

const file = nodePath.resolve('fixture', 'connection.json');
const flag = '--connection-file';

async function launch(args: string[], node = '26.15.1') {
    vi.resetModules();
    runtime.serveStdio.mockReturnValue({ close: runtime.close });
    const proc = {
        versions: { node },
        argv: ['node', 'widget', ...args],
        exitCode: 0,
        stderr: { write: vi.fn() },
        once: vi.fn<(signal: string, handler: () => void) => void>(),
    };
    vi.stubGlobal('MCP_BUILD_VERSION', 'test');
    const stub = { ...process, ...proc };
    vi.stubGlobal('process', stub);
    await import('../src/mcp');
    return stub;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
});

it.each([
    ['25.15.1', [flag, file]],
    ['26.14.0', [flag, file]],
    ['26.15.0', [flag, file]],
    ['26.15.1-rc.1', [flag, file]],
    ['26.16.0-rc.1', [flag, file]],
    ['27.0.0', [flag, file]],
    ['26.15.1', []],
    ['26.15.1', ['--other', file]],
    ['26.15.1', [flag, 'relative.json']],
    ['26.15.1', [flag, file, 'extra']],
] as const)('rejects invalid runtime or CLI arguments (%s, %j)', async (node, args) => {
    // Arrange
    const argv = [...args];
    // Act
    const proc = await launch(argv, node);
    // Assert
    expect(proc.exitCode).toBe(1);
    expect(proc.stderr.write).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('MCP unavailable'),
    );
    expect(runtime.serveStdio).not.toHaveBeenCalled();
    expect(proc.once).not.toHaveBeenCalled();
});

it.each(['26.15.1', '26.15.2', '26.16.0'])('starts the MCP adapter on Node.js %s', async (node) => {
    // Arrange
    const args = [flag, file];
    // Act
    const proc = await launch(args, node);
    // Assert
    expect(proc.exitCode).toBe(0);
    expect(proc.stderr.write).not.toHaveBeenCalled();
    expect(runtime.serveStdio).toHaveBeenCalledTimes(1);
});

it('creates the configured server and reports shutdown failures without exposing the connection path', async () => {
    // Arrange
    const proc = await launch([flag, file]);
    const [factory, options] = runtime.serveStdio.mock.calls[0];
    runtime.close.mockRejectedValueOnce(new Error(file));
    // Act
    factory();
    proc.once.mock.calls[0][1]();
    await Promise.resolve();
    options.onerror();
    // Assert
    expect(proc.exitCode).toBe(0);
    expect(runtime.createMcpServer).toHaveBeenCalledExactlyOnceWith(file, 'test');
    expect(proc.once.mock.calls.map(([signal]) => signal)).toEqual(['SIGINT', 'SIGTERM']);
    expect(runtime.close).toHaveBeenCalledTimes(1);
    expect(proc.stderr.write).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(proc.stderr.write.mock.calls)).not.toContain('connection.json');
});

const connection = { format: 1, port: 8000, key: Buffer.alloc(32).toString('base64url') };
it.each([
    null,
    [],
    { ...connection, format: 0 },
    { ...connection, port: '8000' },
    { ...connection, port: 1.5 },
    { ...connection, port: 0 },
    { ...connection, port: 65_536 },
    { ...connection, key: null },
    { ...connection, extra: true },
    { ...connection, key: 'a=' },
    { ...connection, key: 'AAA' },
])('rejects malformed connection metadata %#', (input) => {
    // Arrange
    const metadata = structuredClone(input);
    // Act
    const parse = () => parseConnection(metadata);
    // Assert
    expect(parse).toThrow(/Invalid bridge/);
});
