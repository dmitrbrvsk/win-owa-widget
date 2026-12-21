import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, vi } from 'vitest';

import { type McpCalendarView } from '../src/main/mcp/catalog';
import { McpController } from '../src/main/mcp/controller';

export const closers: Array<() => void> = [];

afterEach(() => {
    vi.restoreAllMocks();
    for (const close of closers.splice(0).toReversed()) close();
});

export function setup(confirm = vi.fn(async () => true), standalone = false) {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'owa-mcp-access-'));
    closers.push(() => rmSync(directory, { recursive: true, force: true }));
    const view: McpCalendarView = {
        account: 'mail.internal.test|user',
        revision: 1,
        events: [],
        privacyMode: false,
        sync: { phase: 'ok' },
        version: '1.4.4',
        demo: false,
    };
    const options = {
        directory,
        cliPath: standalone
            ? nodePath.join(directory, 'adapter', 'owa-widget-mcp.exe')
            : '/app/resources/mcp/index.cjs',
        standalone,
        view: () => view,
        confirm,
    };
    const controller = new McpController(options);
    closers.push(() => controller.close());
    const file = nodePath.join(directory, 'connection.json');
    return { controller, view, confirm, file, directory, options };
}

/** Expanded permissions as stored and returned: every capability present and false by default. */
export const full = (enabled: boolean, allowTitles: boolean) => ({
    enabled,
    allowTitles,
    allowDetails: false,
    allowPeople: false,
    allowAvailability: false,
    allowCreate: false,
    allowCancel: false,
    allowRespond: false,
});

export const readOnly = full(true, false);

export const disabled = full(false, false);
