import { setImmediate as nextTurn } from 'node:timers/promises';
import { expect, it } from 'vitest';

import { IPC } from '../src/shared/types';
import { RELEASES_PAGE } from '../src/shared/updates';

import { feed, fixture } from './updateFlowFixture';

const version = '1.13.0';
async function downloaded() {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, version);
    return f;
}

it.each([1, 2])(
    'waits for a slower recheck of build %i before running the installer',
    async (id) => {
        const f = await downloaded();
        const gate = Promise.withResolvers<void>();
        let checking: Promise<unknown> | undefined;
        f.verify.mockImplementationOnce(async () => {
            feed.pending = gate.promise;
            feed.id = id;
            checking = f.invoke(IPC.checkForUpdates);
        });
        const install = f.invoke(IPC.installUpdate, version);
        await nextTurn();
        expect(checking).toBeDefined();
        expect(f.started).toEqual([]);
        expect(f.discard).not.toHaveBeenCalled();
        expect(f.updates.state().install?.phase).toBe('downloaded');
        gate.resolve();
        await checking;
        const result = await install;
        if (id === 1) {
            expect(result).toBeUndefined();
            expect(f.started).toEqual([1]);
            expect(f.discard).not.toHaveBeenCalled();
        } else {
            expect(result).toEqual({ phase: 'replaced' });
            expect(f.started).toEqual([]);
            expect(f.discard).toHaveBeenCalledOnce();
            expect(f.updates.ready(version)).toBe(false);
        }
    },
);

it('blocks downloads until the old file is evicted and requires a fresh confirmation', async () => {
    const f = await downloaded();
    const gate = Promise.withResolvers<void>();
    f.discard.mockReturnValueOnce(gate.promise);
    f.verify.mockImplementationOnce(async () => {
        feed.id = 2;
        await f.invoke(IPC.checkForUpdates);
    });
    const install = f.invoke(IPC.installUpdate, version);
    await nextTurn();
    expect(f.discard).toHaveBeenCalledOnce();
    await expect(f.invoke(IPC.downloadUpdate, version)).rejects.toThrow();
    gate.resolve();
    await install;
    expect(f.started).toEqual([]);
    await f.invoke(IPC.downloadUpdate, version);
    await f.invoke(IPC.installUpdate, version);
    expect(f.started).toEqual([2]);
    expect(f.confirm).toHaveBeenCalledTimes(2);
});

it.each([true, false])(
    'keeps progress through HTTP 503 but blocks installation until rechecked, notices=%s',
    async (enabled) => {
        const f = fixture();
        const gate = Promise.withResolvers<void>();
        f.download.mockReturnValueOnce(gate.promise);
        await f.updates.notifications.check(false);
        const downloading = f.invoke(IPC.downloadUpdate, version);
        if (!enabled) await f.invoke(IPC.setUpdateNotifications, false);
        feed.http = 503;
        await expect(f.invoke(IPC.checkForUpdates)).rejects.toThrow(/503/);
        expect(f.updates.state()).toMatchObject({
            enabled,
            needsRecheck: true,
            [enabled ? 'availableVersion' : 'manualVersion']: version,
            install: { phase: 'downloading', version },
        });
        await f.invoke(IPC.openUpdatePage, version);
        expect(feed.open).toHaveBeenCalledWith(`${RELEASES_PAGE}/tag/v${version}`);
        gate.resolve();
        await downloading;
        expect(f.installer.ready(version)).toBe(true);
        expect(f.updates.ready(version)).toBe(false);
        await expect(f.invoke(IPC.installUpdate, version)).rejects.toThrow();
        await expect(f.invoke(IPC.downloadUpdate, version)).rejects.toThrow();
        expect(f.confirm).not.toHaveBeenCalled();
        feed.http = 200;
        await f.invoke(IPC.checkForUpdates);
        expect(f.updates.state().needsRecheck).toBeFalsy();
        expect(f.updates.ready(version)).toBe(true);
    },
);

it('a failed manual recheck during verification cannot approve the file or mark it replaced', async () => {
    const f = await downloaded();
    f.verify.mockImplementationOnce(async () => {
        feed.http = 503;
        await expect(f.invoke(IPC.checkForUpdates)).rejects.toThrow();
    });
    await expect(f.invoke(IPC.installUpdate, version)).rejects.toThrow();
    expect(f.started).toEqual([]);
    expect(f.discard).not.toHaveBeenCalled();
    expect(f.updates.state()).toMatchObject({
        needsRecheck: true,
        install: { phase: 'downloaded' },
    });
    feed.http = 200;
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.installUpdate, version);
    expect(f.started).toEqual([1]);
});

it.each([
    [404, version],
    [200, 'invalid'],
    [200, '1.12.0'],
] as const)('withdraws stale progress after HTTP %i with tag %s', async (http, tag) => {
    const f = await downloaded();
    feed.http = 503;
    await expect(f.invoke(IPC.checkForUpdates)).rejects.toThrow();
    feed.http = http;
    feed.version = tag;
    await f.invoke(IPC.checkForUpdates).catch(() => {});
    expect(f.updates.state().install).toBeUndefined();
    expect(f.updates.state().needsRecheck).toBeFalsy();
    expect(f.updates.ready(version)).toBe(false);
    await expect(f.invoke(IPC.openUpdatePage, version)).rejects.toThrow();
    await expect(f.invoke(IPC.installUpdate, version)).rejects.toThrow();
    expect(f.started).toEqual([]);
});

it('does not keep a stale release link without an explicit download', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    feed.http = 503;
    await expect(f.invoke(IPC.checkForUpdates)).rejects.toThrow();
    expect(f.updates.state().availableVersion).toBeUndefined();
    await expect(f.invoke(IPC.openUpdatePage)).rejects.toThrow();
    expect(feed.open).not.toHaveBeenCalled();
});

it('does not resurrect a deferred offline download when a recheck is already in flight', async () => {
    const f = await downloaded();
    feed.http = 503;
    await expect(f.invoke(IPC.checkForUpdates)).rejects.toThrow();
    feed.http = 200;
    const gate = Promise.withResolvers<void>();
    feed.pending = gate.promise;
    const checking = f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.deferUpdate, version, false);
    gate.resolve();
    await checking;
    expect(f.updates.state().install).toBeUndefined();
    expect(f.updates.ready(version)).toBe(false);
});
