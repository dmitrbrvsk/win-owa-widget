import { randomUUID } from 'node:crypto';
import { request } from 'node:http';

import { isMcpWriteTool } from '../shared/mcp';
import { McpToolError, toolErrorPayload } from '../shared/mcpErrors';
import { workflowFields } from '../shared/mcpWorkflows';

import { mailSchemas } from './mailToolSchemas';
import { readConnection } from './privateFiles';
import {
    BRIDGE_PATH,
    isRecord,
    MAX_REQUEST_BYTES,
    MAX_RESPONSE_BYTES,
    REQUEST_CONTEXT,
    RESPONSE_CONTEXT,
    seal,
    unseal,
} from './wire';

export async function callBridge(
    connectionFile: string,
    tool: string,
    args: unknown,
    signal?: AbortSignal,
): Promise<Record<string, unknown>> {
    const codedErrors = Object.hasOwn(mailSchemas, tool) || Object.hasOwn(workflowFields, tool);
    const writing = isMcpWriteTool(tool);
    let submitted = false;
    try {
        // Resolve every call: an app restart, revocation or permission change rotates the key.
        const connection = readConnection(connectionFile);
        const id = randomUUID();
        const body = seal({ id, tool, args }, connection.key, REQUEST_CONTEXT);
        if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) throw new Error('Request too large');
        const response = await new Promise<string | null>((resolve, reject) => {
            const req = request(
                {
                    hostname: '127.0.0.1',
                    port: connection.port,
                    path: BRIDGE_PATH,
                    method: 'POST',
                    agent: false,
                    signal,
                    headers: {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(body),
                    },
                },
                (res) => {
                    if (res.statusCode !== 200) {
                        res.resume();
                        if (res.statusCode === 429 && codedErrors) resolve(null);
                        else reject(new Error('Bridge unavailable'));
                        return;
                    }
                    let size = 0;
                    const chunks: Buffer[] = [];
                    res.on('data', (chunk: Buffer) => {
                        size += chunk.length;
                        if (size > MAX_RESPONSE_BYTES) {
                            req.destroy(new Error('Response too large'));
                            return;
                        }
                        chunks.push(chunk);
                    });
                    res.on('error', reject);
                    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
                },
            );
            // Do not spend the Exchange deadline while the user is reading the native dialog.
            const expire = () => req.destroy(new Error('Bridge timeout'));
            let timer = setTimeout(expire, writing ? 300_000 : 60_000);
            if (writing)
                req.once('information', ({ statusCode }) => {
                    if (statusCode !== 102) return;
                    clearTimeout(timer);
                    timer = setTimeout(expire, 120_000);
                });
            req.on('close', () => clearTimeout(timer));
            req.on('error', reject);
            // No HTTP request can reach the widget until a socket connects.
            req.on('socket', (socket) => {
                socket.once('connect', () => {
                    submitted = true;
                });
            });
            req.end(body);
        });
        if (response === null)
            return toolErrorPayload(
                new McpToolError(
                    'unavailable',
                    tool === 'get_mail_attachment'
                        ? 'Rate limit. Retry the same attachment offset after 60 seconds.'
                        : 'Rate limit. The request was not processed. Retry after 60 seconds.',
                ),
            );
        const decoded = unseal(response, connection.key, RESPONSE_CONTEXT + id);
        if (!isRecord(decoded) || decoded.id !== id || !isRecord(decoded.result))
            throw new Error('Invalid bridge response');
        return decoded.result;
    } catch {
        if (codedErrors && writing && !submitted)
            return toolErrorPayload(
                new McpToolError(
                    'unavailable',
                    `${tool === 'prepare_mail' ? 'Email' : 'Change'} not submitted. Start OWA Widget and check its MCP permissions.`,
                ),
            );
        // No filesystem paths, meeting text, server responses or crypto errors reach a client/log.
        throw new Error('MCP unavailable. Start OWA Widget and check its MCP permissions.');
    }
}
