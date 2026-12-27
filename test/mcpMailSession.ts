import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendar-service';
import { createCalendarToolbox } from '../src/main/mcp/calendar-tools-factory';
import { compositeToolbox } from '../src/main/mcp/composite-toolbox';
import { McpSession } from '../src/main/mcp/controller-session';
import { createMailToolbox } from '../src/main/mcp/mail-tools-factory';
import { MeetingGate } from '../src/main/meeting-gate';
import { type MailClient } from '../src/main/owa/mail-client';
import { callBridge } from '../src/mcp/bridge-client';
import { type mailSchemas } from '../src/mcp/mail-tool-schemas';
import { writePrivateJson } from '../src/mcp/private-files';

import { context } from './mcpMailEnv';
import { mailbox } from './mcpMailExchange';
import { connect } from './mcpStdioSession';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).toReversed()) {
        // eslint-disable-next-line no-await-in-loop -- Close the SDK and the listener before removing the connection file.
        await cleanup();
    }
});

type Tool = keyof typeof mailSchemas;
export async function setup(calendar?: CalendarService) {
    const fake = mailbox();
    const ctx = context();
    const confirm = vi.fn<(dialog: Electron.MessageBoxOptions) => Promise<boolean>>(
        async () => true,
    );
    const service = {
        settings: { account: { username: 'me@example.test' } },
        accountRevision: 1,
        mail: {
            run: (invoke: (client: MailClient) => unknown) => invoke(fake.client),
            send: (payload: Parameters<MailClient['send']>[0], check: () => void) => {
                check();
                return fake.client.send(payload);
            },
        },
    } as unknown as CalendarService;
    const options = {
        service: calendar ?? service,
        confirm,
        english: () => false,
        gate: new MeetingGate(),
    };
    const tools = compositeToolbox(createCalendarToolbox(options), createMailToolbox(options));
    const handle = vi.spyOn(tools, 'handle');
    const session = new McpSession({
        view: () => ctx.view,
        access: () => ctx.access,
        accessFor: (id) => ctx.accessFor(id),
        isActive: () => true,
        getTools: () => tools,
    });
    const dir = mkdtempSync(path.join(tmpdir(), 'owa-test-mail-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const bridge = await session.open();
    cleanups.push(() => bridge.close());
    const file = path.join(dir, 'connection.json');
    writePrivateJson(file, bridge.connection);
    const sdk = await connect(callBridge, file);
    cleanups.push(() => sdk.close());
    const called = new Set<Tool>();
    async function call(name: Tool, args: Record<string, unknown> = {}, error = false) {
        const response = await sdk.exchange('tools/call', { name, arguments: args });
        expect(JSON.stringify(response)).not.toMatch(/private-|hidden@example|hidden-script/);
        const result = response.result as {
            structuredContent: Record<string, unknown>;
            isError?: boolean;
        };
        expect(!!result.isError, name).toBe(error);
        called.add(name);
        return result.structuredContent;
    }
    return { fake, confirm, ctx, call, called, sdk, bridge, handle };
}
