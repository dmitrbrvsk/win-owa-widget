import type * as fs from 'node:fs';
import { vi } from 'vitest';

import { type CalendarAccounts } from '../src/main/calendar-accounts';
import { type CalendarEvent } from '../src/shared/types';

const harness = vi.hoisted(() => ({
    path: '',
    encryptionAvailable: true,
    clients: new Map<string, { partition: string; password?: string }>(),
    load: vi.fn<(username: string) => Promise<CalendarEvent[]>>(),
    rows: [] as CalendarAccounts[],
}));

vi.mock('electron', () => ({
    app: { getPath: () => harness.path, isPackaged: true },
    safeStorage: {
        isEncryptionAvailable: () => harness.encryptionAvailable,
        encryptString: (text: string) => Buffer.from(`ENC:${text}`),
        decryptString: (data: Buffer) => {
            const text = data.toString();
            if (!text.startsWith('ENC:')) throw new Error('Invalid fixture');
            return text.slice(4);
        },
    },
}));

vi.mock('node:fs', async (original) => {
    const real = await original<typeof fs>();
    return { ...real, renameSync: vi.fn(real.renameSync), rmdirSync: vi.fn(real.rmdirSync) };
});

vi.mock('../src/main/owa/http', async () => ({
    OwaError: (await import('../src/main/owa/errors')).OwaError,
}));

vi.mock('../src/main/owa/client', () => ({
    OwaClient: class {
        constructor(
            private readonly options: { username: string; partition: string; password?: string },
        ) {
            harness.clients.set(options.username, options);
        }
        fetchCalendarView() {
            return harness.load(this.options.username);
        }
        dispose = vi.fn();
    },
}));

vi.mock('../src/main/log', () => ({
    log: { info: vi.fn(), warn: vi.fn() },
    describeError: () => 'redacted',
}));

export { harness };
