import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { loadAccountProfiles, writeAccountProfiles } from '../src/main/accountProfiles';
import { CalendarAccounts } from '../src/main/calendarAccounts';
import { DEFAULT_SETTINGS, isFirstRun, saveSettings } from '../src/main/store';
import { createNews } from '../src/main/whatsNew';
import { accountOwner } from '../src/shared/accountOwner';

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

it.each(['accounts', 'settings'])(
    'remembers a fresh install via %s after a failed news write',
    (file) => {
        // Arrange
        const boot = (version: string) => createNews(version, isFirstRun(), false, vi.fn()).state();
        const blocked = nodePath.join(state.dir, 'whats-new.json.tmp');
        mkdirSync(blocked);

        // Act
        const first = boot('1.12.0');
        if (file === 'accounts') writeAccountProfiles(loadAccountProfiles());
        else saveSettings(DEFAULT_SETTINGS);
        const retry = boot('1.12.0');
        rmSync(blocked, { recursive: true });
        const restored = boot('1.12.0');
        const upgraded = boot('1.13.0');

        // Assert
        expect(first.pending).toBe(false);
        expect(isFirstRun()).toBe(false);
        expect(retry.pending).toBe(false);
        expect(restored.pending).toBe(false);
        expect(upgraded.pending).toBe(true);
    },
);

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
