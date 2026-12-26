import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { accountFolder } from '../src/main/account-profiles';
import { CalendarAccounts } from '../src/main/calendar-accounts';

const state = vi.hoisted(() => ({ dir: '' }));
vi.mock('electron', () => ({
    app: { getPath: () => state.dir, isPackaged: true },
    safeStorage: { isEncryptionAvailable: () => false },
}));
vi.mock('node:fs', async (original) => {
    const real = await original<typeof fs>();
    return { ...real, rmSync: vi.fn(real.rmSync), renameSync: vi.fn(real.renameSync) };
});
const real = await vi.importActual<typeof fs>('node:fs');
beforeEach(() => {
    state.dir = fs.mkdtempSync(nodePath.join(tmpdir(), 'owa-conference-'));
});
afterEach(() => {
    vi.resetAllMocks();
    real.rmSync(state.dir, { recursive: true, force: true });
});

function setup() {
    const registry = new CalendarAccounts(() => false);
    const id = registry.add({ serverUrl: 'mail.example.test', username: '', label: 'A' });
    const calendar = registry.calendar(id);
    const file = nodePath.join(accountFolder(id), 'conference.bin');
    fs.mkdirSync(accountFolder(id), { recursive: true });
    fs.writeFileSync(file, 'previous owner');
    fs.writeFileSync(`${file}.tmp`, 'unfinished write');
    const changeOwner = () =>
        calendar.applySettings({
            settings: {
                ...calendar.settings,
                account: { ...calendar.settings.account, serverUrl: 'next.example.test' },
            },
        });
    return { registry, id, file, changeOwner };
}

it.each(['', '.tmp'])('retries removal of a busy conference.bin%s on restart', async (suffix) => {
    const { registry, id, file, changeOwner } = setup();
    vi.mocked(fs.rmSync).mockImplementation((path, options) => {
        if (String(path) === file + suffix) throw new Error('EBUSY');
        real.rmSync(path, options);
    });
    await changeOwner();
    expect(registry.finishConferenceCleanup(id)).toBe(false);
    expect(fs.existsSync(file + suffix)).toBe(true);
    vi.mocked(fs.rmSync).mockImplementation(real.rmSync);
    const restarted = new CalendarAccounts();
    expect(restarted.primary.settings.account.serverUrl).toBe('next.example.test');
    expect(restarted.profile(id).conferenceCleanupPending).toBeUndefined();
    expect(fs.existsSync(`${file}.tmp`)).toBe(false);
    // Exclusive creation also verifies the previous key was removed.
    fs.writeFileSync(file, 'new owner', { flag: 'wx' });
    expect(new CalendarAccounts().finishConferenceCleanup(id)).toBe(true);
    expect(fs.readFileSync(file, 'utf8')).toBe('new owner');
});

it('preserves the original key when the owner change fails to commit', async () => {
    const { file, changeOwner } = setup();
    vi.mocked(fs.renameSync).mockImplementationOnce(() => {
        throw new Error('Disk full');
    });
    await expect(changeOwner()).rejects.toThrow('Disk full');
    expect(new CalendarAccounts().primary.settings.account.serverUrl).toBe('mail.example.test');
    expect(fs.readFileSync(file, 'utf8')).toBe('previous owner');
});
