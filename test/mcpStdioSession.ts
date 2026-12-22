import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { PassThrough } from 'node:stream';

import { type BridgeCall, createMcpServer } from '../src/mcp/server';
import { MAX_STDIO_BYTES } from '../src/mcp/wire';

export async function connect(bridge: BridgeCall, file = '/private/connection.json') {
    const input = new PassThrough();
    const output = new PassThrough();
    const handle = serveStdio(() => createMcpServer(file, 'test', bridge), {
        transport: new StdioServerTransport(input, output, { maxBufferSize: MAX_STDIO_BYTES }),
    });
    let sequence = 0;
    const exchange = async (method: string, params: Record<string, unknown>) => {
        sequence += 1;
        const id = sequence;
        const response = new Promise<Record<string, unknown>>((resolve) => {
            let buffered = '';
            const consume = (chunk: Buffer) => {
                buffered += chunk.toString('utf8');
                const lines = buffered.split('\n');
                buffered = lines.pop() ?? '';
                for (const line of lines) {
                    const message = JSON.parse(line) as Record<string, unknown>;
                    if (message.id !== id) continue;
                    output.off('data', consume);
                    resolve(message);
                    return;
                }
            };
            output.on('data', consume);
        });
        input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
        return response;
    };
    await exchange('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
    });
    input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const cancelLatest = () => {
        input.write(
            `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: sequence } })}\n`,
        );
    };
    return { exchange, cancelLatest, close: () => handle.close() };
}
