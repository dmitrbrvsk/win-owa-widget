import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { loadAccountProfiles, writeAccountProfiles } from '../src/main/account-profiles';
import { CalendarAccounts } from '../src/main/calendar-accounts';
import { accountOwner } from '../src/shared/account-owner';

const state = vi.hoisted(() => ({
    dir: '',
    partition: vi.fn(() => ({
        clearAuthCache: async () => {},
        closeAllConnections: async () => {},
        clearStorageData: async () => {},
        setUserAgent: () => {},
        allowNTLMCredentialsForDomains: () => {},
        setCertificateVerifyProc: () => {},
    })),
}));
vi.mock('electron', () => ({
    app: { getPath: () => state.dir, isPackaged: true },
    safeStorage: { isEncryptionAvailable: () => false },
    session: { fromPartition: state.partition },
}));

beforeEach(() => {
    state.dir = mkdtempSync(nodePath.join(tmpdir(), 'owa-upgrade-'));
    state.partition.mockClear();
});
afterEach(() => rmSync(state.dir, { recursive: true, force: true }));

const longLabel = new URL(`https://${'я'.repeat(58)}.example.test:8443`).host;
const longName = Array.from({ length: 4 }, () => 'a'.repeat(63)).join('.');

function legacyProfiles() {
    const registry = new CalendarAccounts(() => false);
    const add = (serverUrl: string) => registry.add({ serverUrl, label: '', username: '' });
    const good = add('mail.example.test');
    const first = add('one.example.test');
    const second = add('two.example.test');
    registry.stop();
    const profiles = loadAccountProfiles();
    profiles.accounts[1].settings.serverUrl = longLabel;
    profiles.accounts[2].settings.serverUrl = longName;
    return { profiles, good, first, second };
}

it('keeps old oversized hosts separate and editable without connecting or accepting new ones', async () => {
    const { profiles, good, first, second } = legacyProfiles();
    writeAccountProfiles(profiles);
    const registry = new CalendarAccounts(() => false);
    expect(registry.primaryId).toBe(good);
    const calendar = registry.calendar(first);
    expect(calendar.settings.account.serverUrl).toBe(longLabel);
    expect(accountOwner(calendar.settings.account)).not.toBe(
        accountOwner(registry.calendar(second).settings.account),
    );
    expect(() => registry.add({ serverUrl: longName, username: '', label: '' })).toThrow(/адрес/);
    calendar.start();
    await expect(calendar.testConnection({ settings: calendar.settings })).rejects.toThrow(/адрес/);
    expect(state.partition).not.toHaveBeenCalled();
    await calendar.applySettings({
        settings: {
            ...calendar.settings,
            account: { ...calendar.settings.account, serverUrl: 'fixed.example.test' },
        },
    });
    registry.stop();
    expect(new CalendarAccounts().calendar(first).settings.account.serverUrl).toBe(
        'fixed.example.test',
    );
});

it('finishes pending removal of an old oversized host during startup', () => {
    const { profiles, good } = legacyProfiles();
    profiles.deleting = profiles.accounts.splice(1);
    writeAccountProfiles(profiles);
    expect(new CalendarAccounts().primaryId).toBe(good);
    expect(loadAccountProfiles().deleting).toEqual([]);
});

it('still rejects malformed profile addresses', () => {
    const { profiles } = legacyProfiles();
    profiles.accounts[1].settings.serverUrl = 'http://mail.example.test';
    writeAccountProfiles(profiles);
    expect(() => new CalendarAccounts()).toThrow(/Повреждены/);
});
