import * as fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';

import { CalendarAccounts } from '../src/main/calendar-accounts';
import { demoEvents } from '../src/main/demo';

import { harness } from './multipleAccountsMocks';

export const real = await vi.importActual<typeof fs>('node:fs');

export const baseEvent = () => ({ ...demoEvents()[0], id: 'same-exchange-id' });

export const draft = (username: string) => ({
    label: username,
    username,
    serverUrl: 'mail.example.test',
    password: `test-secret-${username}`,
});

export function openRegistry() {
    const registry = new CalendarAccounts();
    harness.rows.push(registry);
    return registry;
}

beforeEach(() => {
    harness.path = mkdtempSync(nodePath.join(tmpdir(), 'owa-multiple-accounts-'));
    harness.encryptionAvailable = true;
    harness.clients.clear();
    harness.load.mockImplementation(async () => [baseEvent()]);
    vi.mocked(fs.renameSync).mockImplementation(real.renameSync);
    vi.mocked(fs.rmdirSync).mockImplementation(real.rmdirSync);
});

afterEach(() => {
    for (const registry of harness.rows.splice(0)) {
        for (const { id } of registry.summaries()) registry.calendar(id).stop();
    }
    rmSync(harness.path, { recursive: true, force: true });
    vi.clearAllMocks();
});
export { harness };
