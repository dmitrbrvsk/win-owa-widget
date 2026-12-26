import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
    incompleteAccountMigration,
    migrateAccountData,
    removeMigratedAccountData,
} from '../src/main/account-migration';
import {
    accountFolder,
    loadAccountProfiles,
    MIGRATED_ACCOUNT_ID,
    readAccountCache,
    readAccountPassword,
    writeAccountCache,
    writeAccountPassword,
    writeAccountProfiles,
} from '../src/main/account-profiles';
import { demoEvents } from '../src/main/demo';
import { loadParticipantGroups, saveParticipantGroups } from '../src/main/group-storage';
import { MeetingExtrasStore, removeMeetingExtras } from '../src/main/meeting-extras-store';
import { accountOwner } from '../src/shared/account-owner';
import { DEFAULT_PREFERENCES, EMPTY_MEETING } from '../src/shared/meeting-extras';

const state = vi.hoisted(() => ({ path: '', enabled: true }));
vi.mock('electron', () => ({
    app: { isPackaged: true, getPath: () => state.path },
    safeStorage: {
        isEncryptionAvailable: () => state.enabled,
        encryptString: (s: string) => Buffer.from(s),
        decryptString: (b: Buffer) => b.toString(),
    },
}));
vi.mock('../src/main/log', () => ({ log: { warn: vi.fn(), info: vi.fn() } }));
beforeEach(() => {
    state.path = mkdtempSync(nodePath.join(tmpdir(), 'widget-data-'));
    state.enabled = true;
});
afterEach(() => rmSync(state.path, { recursive: true, force: true }));
const id = MIGRATED_ACCOUNT_ID;
const settings = {
    serverUrl: 'mail.example.org',
    username: 'alice',
    useWindowsAuth: false,
    hasPassword: false,
};
const profile = { id, settings, label: 'Alice', visible: true, color: '#123456' };
const owner = accountOwner(settings);
const legacy = JSON.stringify([settings.serverUrl, settings.username]);
const path = (...names: string[]) => nodePath.join(state.path, ...names);
const extras = () => path(`extras-${createHash('sha256').update(owner).digest('hex')}.bin`);
it.each([
    null,
    [],
    { version: 2 },
    { version: 1, accounts: [] },
    { version: 1, accounts: [], deleting: null },
])('rejects invalid registry structure %j', (raw) => {
    // Arrange
    writeFileSync(path('accounts.json'), JSON.stringify(raw));

    // Act
    const load = () => loadAccountProfiles();

    // Assert
    expect(load).toThrow();
});

it.each([
    { id: false },
    { id: 'invalid' },
    { settings: { ...settings, serverUrl: 2 } },
    { settings: { ...settings, username: 1 } },
    { settings: { ...settings, username: 'a'.repeat(257) } },
    { settings: { ...settings, useWindowsAuth: null } },
    { settings: { ...settings, useWindowsAuth: true } },
    { passwordFile: 'unknown.bin' },
])('rejects inconsistent saved accounts case %#', (patch) => {
    // Arrange
    writeFileSync(
        path('accounts.json'),
        JSON.stringify({ version: 1, deleting: [], accounts: [{ ...profile, ...patch }] }),
    );

    // Act
    const load = () => loadAccountProfiles();

    // Assert
    expect(load).toThrow(/аккаунта|пароль/);
});

it.each([true, false])(
    'prevents a duplicate account across active and deleted entries (same id %s)',
    (sameId) => {
        // Arrange
        const other = { ...profile, id: sameId ? id : randomUUID() };
        writeAccountProfiles({ version: 1, accounts: [profile], deleting: [other] });

        // Act
        const load = () => loadAccountProfiles();

        // Assert
        expect(load).toThrow('дубликаты');
    },
);

it('does not replace the registry with an oversized document', () => {
    // Arrange
    const registry = { version: 1 as const, accounts: [profile], deleting: [] };
    writeAccountProfiles(registry);

    // Act
    const replace = () =>
        writeAccountProfiles({
            ...registry,
            accounts: [{ ...profile, label: 'x'.repeat(270_000) }],
        });

    // Assert
    expect(replace).toThrow();
    expect(loadAccountProfiles().primary).toBe(id);
});

it('keeps cache ownership separate and fails closed if OS storage becomes unavailable', () => {
    // Arrange
    const events = demoEvents();
    writeAccountCache(id, owner, events);
    writeAccountPassword(id, settings, 'fixture');

    // Act
    const foreign = readAccountCache(id, 'other');
    state.enabled = false;
    const cache = readAccountCache(id, owner);
    const password = readAccountPassword(profile);

    // Assert
    expect(foreign).toEqual([]);
    expect(cache).toEqual([]);
    expect(password).toBeUndefined();
    expect(() => writeAccountPassword(id, settings, 'fixture')).toThrow('Шифрование');
    expect(() => writeAccountCache(id, owner, events)).toThrow('кэш');
    expect(existsSync(accountFolder(id))).toBe(true);
});

function migrate() {
    const groups = loadParticipantGroups();
    groups.save(legacy, { name: 'Work', emails: ['a@example.org'] }, randomUUID);
    saveParticipantGroups(groups);
    migrateAccountData(owner);
    const dir = path('account-migrations');
    const files = readdirSync(dir);
    return {
        dir,
        receipt: nodePath.join(
            dir,
            files.find((f) => !f.endsWith('.groups.bin'))!,
        ),
        backup: nodePath.join(
            dir,
            files.find((f) => f.endsWith('.groups.bin'))!,
        ),
    };
}
it.each([
    null,
    { version: 2 },
    { version: 1, from: 'wrong' },
    { version: 1, from: legacy, to: false },
    { version: 1, from: legacy, to: owner, done: null },
    { version: 1, from: legacy, to: 'invalid', done: true },
])('blocks partial migration with an invalid receipt case %#', (raw) => {
    // Arrange
    const h = migrate();
    writeFileSync(h.receipt, JSON.stringify(raw));

    // Act
    const blocked = incompleteAccountMigration(owner);
    const retry = () => migrateAccountData(owner);

    // Assert
    expect(blocked).toBe(true);
    expect(retry).toThrow('Invalid account migration');
    expect(existsSync(h.backup)).toBe(true);
});

it('removes only backups owned by the deleted account', () => {
    // Arrange
    const h = migrate();
    const other = nodePath.join(h.dir, `${'a'.repeat(64)}.groups.bin`);
    writeFileSync(other, readFileSync(h.backup));
    const untouched = nodePath.join(h.dir, 'notes.txt');
    writeFileSync(untouched, 'keep');

    // Act
    removeMigratedAccountData(owner);

    // Assert
    expect(existsSync(h.receipt)).toBe(false);
    expect(existsSync(h.backup)).toBe(false);
    expect(existsSync(untouched)).toBe(true);
});

it('keeps unversioned account keys out of the legacy migration', () => {
    // Arrange
    const raw = 'demo';

    // Act
    const result = migrateAccountData(raw);
    const pending = incompleteAccountMigration(raw);
    removeMigratedAccountData(raw);

    // Assert
    expect(result).toBeUndefined();
    expect(pending).toBe(false);
    expect(existsSync(path('account-migrations'))).toBe(false);
});

const data = { version: 1, meetings: [], preferences: DEFAULT_PREFERENCES, history: [] };
it.each([
    null,
    {},
    { ...data, meetings: null },
    { ...data, history: null },
    { ...data, history: Array.from({ length: 201 }) },
    ...[null, [], [1, {}], ['', {}], ['a'.repeat(2049), {}]].map((entry) => ({
        ...data,
        meetings: [entry],
    })),
    {
        ...data,
        meetings: [
            ['a', EMPTY_MEETING],
            ['a', EMPTY_MEETING],
        ],
    },
])('recovers invalid meeting data case %# from backup', (raw) => {
    // Arrange
    const store = new MeetingExtrasStore(false);
    writeFileSync(extras(), JSON.stringify(raw));
    writeFileSync(`${extras()}.bak`, JSON.stringify(data));

    // Act
    const status = store.storageStatus(owner);
    store.setPreferences(owner, { profile: 'quiet' });
    removeMeetingExtras(owner);

    // Assert
    expect(status.recovery).toBe('restored');
    expect(readdirSync(state.path)).toEqual([]);
});

it('uses a lone backup and avoids rewriting an unchanged meeting', () => {
    // Arrange
    const store = new MeetingExtrasStore(false);
    writeFileSync(`${extras()}.bak`, JSON.stringify(data));

    // Act
    const status = store.storageStatus(owner);
    store.update(owner, 'id', EMPTY_MEETING, EMPTY_MEETING);
    state.enabled = false;

    // Assert
    expect(status.recovery).toBe('restored');
    expect(store.revision).toBe(0);
    expect(() => store.setPreferences(owner, { profile: 'quiet' })).toThrow('Шифрование');
});
