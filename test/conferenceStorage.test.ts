import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { conferenceCommand } from '../src/main/conference-settings';

const state = vi.hoisted(() => ({ folder: '', enabled: true, newRoom: vi.fn() }));
vi.mock('../src/main/account-profiles', () => ({ accountFolder: () => state.folder }));
vi.mock('../src/main/ktalk', () => ({ newRoom: state.newRoom }));
vi.mock('electron', () => ({
    app: { isPackaged: true },
    safeStorage: {
        isEncryptionAvailable: () => state.enabled,
        encryptString: (text: string) => Buffer.from(text),
        decryptString: (bytes: Buffer) => bytes.toString(),
    },
}));
beforeEach(() => {
    state.folder = mkdtempSync(nodePath.join(tmpdir(), 'owa-rooms-'));
    state.enabled = true;
    state.newRoom.mockReset();
});
afterEach(() => rmSync(state.folder, { recursive: true, force: true }));
function context(ru = false) {
    return {
        id: 'work',
        owner: 'tester',
        demo: false,
        ru,
        check: vi.fn(),
        ask: vi.fn(async () => 1),
    };
}
const link = { mode: 'link', url: 'https://example.org/meeting' } as const;
const room = { mode: 'ktalk', space: 'demo.ktalk.ru', token: `talkusr.${'x'.repeat(12)}` } as const;
const file = () => nodePath.join(state.folder, 'conference.bin');
it('binds conference settings to the owner and removes temporary files on reset', async () => {
    // Arrange
    const ctx = context();

    // Act
    const missing = await conferenceCommand(ctx, { kind: 'get' });
    const saved = await conferenceCommand(ctx, { kind: 'save', config: link });
    const other = await conferenceCommand({ ...ctx, owner: 'other' }, { kind: 'get' });
    const used = await conferenceCommand(ctx, { kind: 'use' });
    writeFileSync(`${file()}.tmp`, 'unfinished');
    await conferenceCommand(ctx, { kind: 'forget' });

    // Assert
    expect(missing).toBeNull();
    expect(saved).toEqual({ mode: 'link', target: link.url });
    expect(other).toBeNull();
    expect(used?.url).toBe(link.url);
    expect(existsSync(file())).toBe(false);
    expect(existsSync(`${file()}.tmp`)).toBe(false);
});

it('does not expose the Talk token or create a room until explicitly approved', async () => {
    // Arrange
    const ctx = context(true);
    state.newRoom.mockResolvedValue(link.url);

    // Act
    const saved = await conferenceCommand(ctx, { kind: 'save', config: room });
    const read = await conferenceCommand(ctx, { kind: 'get' });
    ctx.ask.mockResolvedValueOnce(0);
    const denied = await conferenceCommand(ctx, { kind: 'use' });
    const before = state.newRoom.mock.calls.length;
    const used = await conferenceCommand(ctx, { kind: 'use' });

    // Assert
    expect(saved).toEqual({ mode: 'ktalk', target: room.space });
    expect(read).toEqual(saved);
    expect(denied).toBeNull();
    expect(before).toBe(0);
    expect(used?.url).toBe(link.url);
    expect(state.newRoom).toHaveBeenCalledExactlyOnceWith(room);
});

it('fails closed without encrypted storage', async () => {
    // Arrange
    const ctx = context();
    state.enabled = false;

    // Act
    const save = await conferenceCommand(ctx, { kind: 'save', config: link }).catch(
        (e: unknown) => e,
    );
    const exists = existsSync(file());
    writeFileSync(file(), 'unreadable');
    const read = await conferenceCommand(ctx, { kind: 'get' }).catch((e: unknown) => e);

    // Assert
    expect(String(save)).toContain('Encryption unavailable');
    expect(exists).toBe(false);
    expect(String(read)).toContain('Cannot decrypt');
});

it.each([null, 42, {}, { owner: 'tester' }])(
    'ignores malformed stored records %#',
    async (record) => {
        // Arrange
        const ctx = context();
        writeFileSync(file(), JSON.stringify(record));

        // Act
        const value = await conferenceCommand(ctx, { kind: 'get' });

        // Assert
        expect(value).toBeNull();
        expect(ctx.ask).not.toHaveBeenCalled();
    },
);

it('requires a selected account before deleting settings', async () => {
    // Arrange
    const ctx = { ...context(), id: undefined };

    // Act
    const read = await conferenceCommand(ctx, { kind: 'get' });
    const remove = await conferenceCommand(ctx, { kind: 'forget' }).catch((e: unknown) => e);

    // Assert
    expect(read).toBeNull();
    expect(String(remove)).toContain('Select account');
});
