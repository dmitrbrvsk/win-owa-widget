import { expect, it, vi } from 'vitest';

import { CalendarService } from '../src/main/calendar-service';
import { OwaError } from '../src/main/owa/errors';

import { event, wire } from './accountRequestsFixtures';

// Install mocks before the modules under test, independent of import sorting.
await vi.hoisted(async () => {
    await import('./accountRequestsMocks');
});

it('still invalidates the previous account when optional cache removal fails', async () => {
    const service = new CalendarService(false);
    service.events = [event];
    const old = service.syncNow();
    wire.clearFails = true;
    await service.applySettings({
        settings: {
            ...service.settings,
            account: { ...service.settings.account, username: 'new-account' },
        },
    });
    wire.jobs[0].resolve([event]);
    await old;
    expect(service.events).toEqual([]);
    expect(wire.jobs).toHaveLength(2);
    wire.jobs[1].resolve([]);
    await service.syncNow();
    expect(service.sync.phase).toBe('ok');
});

it('keeps the active identity intact when saving settings fails', async () => {
    const service = new CalendarService(false);
    const oldAccount = { ...service.settings.account };
    wire.settingsFail = true;
    await expect(
        service.applySettings({
            settings: {
                ...service.settings,
                account: { ...service.settings.account, username: 'new-account' },
            },
        }),
    ).rejects.toThrow('Disk full');
    expect(service.settings.account).toEqual(oldAccount);
    expect(wire.clients).toEqual([]);
});

it('keeps existing notes intact when persistence throws during editing or clearing', () => {
    const service = new CalendarService(false);
    service.events = [event];
    service.setNote(event.id, 'Original note');
    wire.notesFail = true;
    expect(() => service.setNote(event.id, 'Replacement')).toThrow('Notes unavailable');
    expect(service.getNote(event.id)).toBe('Original note');
    expect(() => service.clearNotes()).toThrow('Notes unavailable');
    expect(service.getNote(event.id)).toBe('Original note');
});

it('does not accept a credential update as an implicit retry after authentication fails', async () => {
    const service = new CalendarService(false);
    const sync = service.syncNow();
    wire.jobs[0].reject(new OwaError('auth', 'Rejected'));
    await sync;
    await expect(
        service.applySettings({ settings: service.settings, password: 'synthetic-password' }),
    ).rejects.toThrow(/подтвердите/);
    await service.clearCache();
    await service.syncNow();
    expect(wire.jobs).toHaveLength(1);
});

it('retains the latch when settings cannot be saved after native retry consent', async () => {
    const service = new CalendarService(false);
    const sync = service.syncNow();
    wire.jobs[0].reject(new OwaError('auth', 'Rejected'));
    await sync;
    wire.settingsFail = true;
    await expect(
        service.applySettings(
            { settings: service.settings, password: 'synthetic-password' },
            async () => true,
        ),
    ).rejects.toThrow('Disk full');
    await service.clearCache();
    await service.syncNow();
    expect(wire.jobs).toHaveLength(1);
});

it('keeps a successful Exchange result when writing the offline cache fails', async () => {
    const service = new CalendarService(false);
    wire.cache.mockImplementationOnce(() => {
        throw new Error('Disk full');
    });

    const first = service.syncNow();
    wire.jobs[0].resolve([event]);
    await first;

    expect(service.events).toEqual([event]);
    expect(service.sync).toMatchObject({ phase: 'ok', cacheWriteFailed: true });

    const second = service.syncNow();
    wire.jobs[1].reject(new OwaError('network', 'Offline'));
    await second;

    expect(service.events).toEqual([event]);
    expect(service.sync).toMatchObject({ phase: 'error', cacheWriteFailed: true });

    const third = service.syncNow();
    wire.jobs[2].resolve([]);
    await third;

    expect(service.sync.phase).toBe('ok');
    expect(service.sync.cacheWriteFailed).toBeUndefined();
});

it('times out the whole sync, keeps the last calendar and ignores a result that arrives late', async () => {
    vi.useFakeTimers();
    try {
        const service = new CalendarService(false);
        const first = service.syncNow();
        wire.jobs[0].resolve([event]);
        await first;
        const { lastSuccess } = service.sync;

        const stalled = service.syncNow();
        await vi.advanceTimersByTimeAsync(59_999);
        expect(service.sync.phase).toBe('syncing');
        expect(wire.jobs[1].signal?.aborted).toBe(false);

        await vi.advanceTimersByTimeAsync(1);
        await stalled;
        expect(wire.jobs[1].signal?.aborted).toBe(true);
        expect(service.sync).toMatchObject({
            phase: 'error',
            errorKind: 'network',
            lastSuccess,
        });
        expect(service.events).toEqual([event]);
        expect(wire.cache).toHaveBeenCalledTimes(1);

        const retry = service.syncNow();
        const newEvent = { ...event, id: 'current-reply' };
        wire.jobs[2].resolve([newEvent]);
        await retry;
        wire.jobs[1].resolve([{ ...event, id: 'late-reply' }]);
        await vi.advanceTimersByTimeAsync(60_000);

        expect(service.sync.phase).toBe('ok');
        expect(service.events).toEqual([newEvent]);
        expect(wire.cache.mock.calls).toEqual([[[event]], [[newEvent]]]);
    } finally {
        vi.useRealTimers();
    }
});

it('forgets the loaded range when the cache is cleared offline', async () => {
    // Arrange
    let online = true;
    const service = new CalendarService(false, () => online);
    const first = service.syncNow();
    wire.jobs[0].resolve([event]);
    await first;
    expect(service.sync.lastSuccess).toBeDefined();
    const changed = vi.fn(() => service.sync.lastSuccess);
    service.on('changed', changed);

    // Act
    online = false;
    await service.clearCache();

    // Assert
    expect(service.events).toEqual([]);
    expect(service.sync.phase).toBe('error');
    expect(service.sync.lastSuccess).toBeUndefined();
    expect(changed.mock.results.every(({ value }) => value === undefined)).toBe(true);
    online = true;
    const refresh = service.syncNow();
    wire.jobs[1].resolve([]);
    await refresh;
    expect(service.sync.lastSuccess).toBeDefined();
});
