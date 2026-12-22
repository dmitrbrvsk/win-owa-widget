import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import path from 'node:path';

import { createMcpServer } from './server';
import { MAX_STDIO_BYTES } from './wire';

declare const MCP_BUILD_VERSION: string;

const reportError = () => {
    process.stderr.write(
        'OWA Widget MCP unavailable. Check Node version and local configuration.\n',
    );
};

function supportsNode(version: string): boolean {
    const match = /^26\.(\d+)\.(\d+)$/.exec(version);
    if (!match) return false;
    const minor = Number(match[1]);
    const patch = Number(match[2]);
    return minor > 15 || (minor === 15 && patch >= 1);
}

function start(): void {
    if (!supportsNode(process.versions.node)) throw new Error('Unsupported Node runtime');
    const args = process.argv.slice(2);
    if (args.length !== 2 || args[0] !== '--connection-file' || !path.isAbsolute(args[1]))
        throw new Error('Invalid configuration');
    const connectionFile = args[1];
    const handle = serveStdio(() => createMcpServer(connectionFile, MCP_BUILD_VERSION), {
        transport: new StdioServerTransport(process.stdin, process.stdout, {
            maxBufferSize: MAX_STDIO_BYTES,
        }),
        onerror: reportError,
    });
    const close = () => {
        void handle.close().catch(reportError);
    };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
}

try {
    start();
} catch {
    reportError();
    process.exitCode = 1;
}
