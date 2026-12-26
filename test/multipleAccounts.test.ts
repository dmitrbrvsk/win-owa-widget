import * as fs from 'node:fs';
import { existsSync } from 'node:fs';
import nodePath from 'node:path';
import { expect, it, vi } from 'vitest';

import {
    accountFolder,
    loadAccountProfiles,
    readAccountPassword,
} from '../src/main/account-profiles';
import { mergeOwnBusy } from '../src/main/calendar-availability';
import { loadParticipantGroups } from '../src/main/group-storage';
import { MeetingExtrasStore } from '../src/main/meeting-extras-store';
import { hasAccountNotes } from '../src/main/note-storage';
import { OwaError } from '../src/main/owa/errors';
import { loadRecent } from '../src/main/recent-storage';
import { reminderKey } from '../src/main/reminders';
import { saveEventCache, savePassword, saveSettings } from '../src/main/store';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { accountOwner } from '../src/shared/account-owner';
import { EMPTY_MEETING } from '../src/shared/meeting-extras';

import { baseEvent, draft, harness, openRegistry, real } from './multipleAccountsFixtures';

// Install mocks before the modules under test, independent of import sorting.
await vi.hoisted(async () => {
    await import('./multipleAccountsMocks');
});

it('can retry migration after the registry write failed and retains the matching encrypted data', () => {
    const account = { ...draft('old'), useWindowsAuth: false, hasPassword: true };
    saveSettings({ ...DEFAULT_SETTINGS, account });
    savePassword('legacy-secret', 'mail.example.test');
    const event = baseEvent();
    saveEventCache([event], accountOwner(account));
    vi.mocked(fs.renameSync).mockImplementation((from, to) => {
        if (String(to).endsWith('accounts.json')) throw new Error('Disk full');
        real.renameSync(from, to);
    });
    expect(() => loadAccountProfiles()).toThrow('Disk full');
    expect(existsSync(nodePath.join(harness.path, 'secret.bin'))).toBe(true);
    expect(existsSync(nodePath.join(harness.path, 'cache.bin'))).toBe(true);
    vi.mocked(fs.renameSync).mockImplementation(real.renameSync);
    const registry = openRegistry();
    const primary = registry.primaryId!;
    expect(registry.summaries()).toHaveLength(1);
    expect(readAccountPassword(registry.profile(primary))).toBe('legacy-secret');
    expect(registry.events[0]).toMatchObject({ accountId: primary, title: event.title });
    expect(openRegistry().primaryId).toBe(primary);
    expect(existsSync(nodePath.join(harness.path, 'secret.bin'))).toBe(false);
});

it('keeps the encrypted originals and manual login mode while Windows encryption is unavailable', () => {
    const account = { ...draft('old'), useWindowsAuth: false, hasPassword: true };
    saveSettings({ ...DEFAULT_SETTINGS, account });
    savePassword('legacy-secret', 'mail.example.test');
    saveEventCache([baseEvent()], accountOwner(account));
    harness.encryptionAvailable = false;
    const pending = loadAccountProfiles();
    expect(pending.legacyPending).toBe(true);
    expect(pending.accounts[0].settings).toMatchObject({
        useWindowsAuth: false,
        hasPassword: false,
    });
    expect(existsSync(nodePath.join(harness.path, 'secret.bin'))).toBe(true);
    expect(existsSync(nodePath.join(harness.path, 'cache.bin'))).toBe(true);
    harness.encryptionAvailable = true;
    const registry = openRegistry();
    expect(registry.primaryId).toBe(pending.primary);
    expect(registry.primary.settings.account.hasPassword).toBe(true);
    expect(registry.events).toHaveLength(1);
    expect(existsSync(nodePath.join(harness.path, 'secret.bin'))).toBe(false);
    expect(existsSync(nodePath.join(harness.path, 'cache.bin'))).toBe(false);
});

it('isolates credentials, partitions, meeting actions, cache, filters and failed login for two accounts on one host', async () => {
    const registry = openRegistry();
    const a = registry.add(draft('A'));
    const b = registry.add(draft('B'));
    harness.load.mockImplementation(async (username) => [{ ...baseEvent(), title: username }]);
    registry.start();
    await registry.syncNow('manual');
    const events = new Map(registry.events.map((event) => [event.accountId, event]));
    const aid = events.get(a)!.id;
    const bid = events.get(b)!.id;
    expect(aid).not.toBe(bid);
    expect(registry.target(aid)).toEqual({ calendar: registry.calendar(a), id: baseEvent().id });
    expect(registry.target(bid)).toEqual({ calendar: registry.calendar(b), id: baseEvent().id });
    expect(harness.clients.get('A')?.partition).not.toBe(harness.clients.get('B')?.partition);
    expect(harness.clients.get('A')?.password).toBe('test-secret-A');
    expect(
        readAccountPassword(registry.profile(a), registry.calendar(b).settings.account),
    ).toBeUndefined();
    registry.setVisible(a, false);
    expect(registry.events).toHaveLength(2);
    const restarted = openRegistry();
    expect(restarted.summaries().find((profile) => profile.id === a)?.visible).toBe(false);
    expect(restarted.events.map((event) => event.title).toSorted()).toEqual(['A', 'B']);
    expect(reminderKey(events.get(a)!)).not.toBe(reminderKey(events.get(b)!));
    expect(restarted.events.map(reminderKey).toSorted()).toEqual(
        [...events.values()].map(reminderKey).toSorted(),
    );
    harness.load.mockImplementation(async (username) => {
        if (username === 'A') throw new OwaError('auth', 'Wrong password');
        return [{ ...baseEvent(), title: 'B updated' }];
    });
    await registry.syncNow('manual');
    await registry.syncNow('manual');
    expect(registry.calendar(a).sync.errorKind).toBe('auth');
    expect(registry.calendar(b).sync.phase).toBe('ok');
    expect(registry.events.find((event) => event.accountId === b)?.title).toBe('B updated');
    expect(harness.load.mock.calls.filter(([username]) => username === 'A')).toHaveLength(2);
});

it('continues deleting one account after restart without clearing the other account’s data', async () => {
    const registry = openRegistry();
    const a = registry.add(draft('A'));
    const b = registry.add(draft('B'));
    registry.start();
    await registry.syncNow('manual');
    const extras = new MeetingExtrasStore(false);
    for (const id of [a, b]) {
        const calendar = registry.calendar(id);
        const owner = accountOwner(calendar.settings.account);
        calendar.saveParticipantGroup(owner, { name: 'Team', emails: ['user@example.test'] });
        calendar.setNote(baseEvent().id, 'Account note');
        extras.update(owner, baseEvent().id, { ...EMPTY_MEETING, favorite: true }, EMPTY_MEETING);
    }
    const ownerA = accountOwner(registry.calendar(a).settings.account);
    const ownerB = accountOwner(registry.calendar(b).settings.account);
    const old = registry.events.find((event) => event.accountId === a)!.id;
    vi.mocked(fs.rmdirSync).mockImplementationOnce(() => {
        throw new Error('Directory busy');
    });
    expect(() => registry.remove(a)).toThrow('Аккаунт отключён');
    expect(() => registry.target(old)).toThrow();
    expect(registry.primaryId).toBe(b);
    expect(loadAccountProfiles().deleting).toHaveLength(1);
    expect(openRegistry().primaryId).toBe(b);
    expect(loadAccountProfiles().deleting).toHaveLength(0);
    expect(existsSync(accountFolder(a))).toBe(false);
    expect(hasAccountNotes(ownerA)).toBe(false);
    expect(hasAccountNotes(ownerB)).toBe(true);
    expect(loadRecent(ownerA).size).toBe(0);
    expect(loadParticipantGroups().list(ownerA)).toEqual([]);
    expect(loadParticipantGroups().list(ownerB)).toHaveLength(1);
    const reopened = new MeetingExtrasStore(false);
    expect(reopened.get(ownerA, baseEvent().id)).toEqual(EMPTY_MEETING);
    expect(reopened.get(ownerB, baseEvent().id).favorite).toBe(true);
});

it('preserves known busy time when any account has no coverage', () => {
    expect(mergeOwnBusy(['01230', '44002'], 6)).toBe('442324');
    expect(mergeOwnBusy(['00', '12'], 2)).toBe('12');
    expect(mergeOwnBusy([], 2)).toBe('44');
});

it('uses the selected server for participants and keeps known own busy slots during a partial failure', async () => {
    const registry = openRegistry();
    const a = registry.calendar(registry.add(draft('A')));
    const b = registry.calendar(registry.add(draft('B')));
    const start = new Date().toISOString();
    const end = new Date(Date.parse(start) + 3_600_000).toISOString();
    const request = { start, end, emails: ['person@example.test'] };
    const lookupA = vi.spyOn(a, 'availability').mockResolvedValue({
        start,
        end,
        people: [{ email: request.emails[0], digits: '00' }],
        self: { email: 'a@example.test', digits: '20' },
        slotMinutes: 30,
    });
    const lookupB = vi.spyOn(b, 'availability').mockRejectedValue(new Error('Network unavailable'));
    const result = await registry.availability(a, request);
    expect(lookupA).toHaveBeenCalledWith(request);
    expect(lookupB).toHaveBeenCalledWith({ start, end, emails: [] });
    expect(result.self?.digits).toBe('24');
    expect(result.people).toEqual([{ email: request.emails[0], digits: '00' }]);
    await expect(registry.availability(b, request)).rejects.toThrow('Network unavailable');
});
