// Update actions through IPC. No real network, Windows processes or installed files.
import { type IpcMainInvokeEvent } from 'electron';
import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAppUpdates } from '../src/main/appUpdates';
import { SoftwareUpdater } from '../src/main/softwareUpdate';
import { registerUpdateIpc } from '../src/main/updateIpc';
import { IPC } from '../src/shared/types';
import { UpdateFailure } from '../src/shared/updateNotice';
import { RELEASES_PAGE } from '../src/shared/updates';

const feed = vi.hoisted(() => ({ version: '1.13.0', id: 1, open: vi.fn(), http: 200 }));
vi.mock('electron', () => ({
    session: { fromPartition: () => ({ allowNTLMCredentialsForDomains() {} }) },
    shell: { openExternal: feed.open },
    net: {
        request: () => {
            // eslint-disable-next-line unicorn/prefer-event-target -- Electron requests use Node events.
            const req = Object.assign(new EventEmitter(), {
                setHeader() {},
                abort() {},
                end() {
                    // eslint-disable-next-line unicorn/prefer-event-target -- Electron responses use Node events.
                    const response = Object.assign(new EventEmitter(), { statusCode: feed.http });
                    const release = {
                        id: feed.id,
                        tag_name: `v${feed.version}`,
                        html_url: `${RELEASES_PAGE}/tag/v${feed.version}`,
                        draft: false,
                        prerelease: false,
                        assets: [
                            {
                                id: feed.id,
                                name: `OWA-Widget-Setup-${feed.version}${process.arch === 'arm64' ? '-arm64' : ''}.exe`,
                                digest: `sha256:${String(feed.id).repeat(64)}`,
                            },
                        ],
                    };
                    req.emit('response', response);
                    response.emit('data', Buffer.from(JSON.stringify(release)));
                    response.emit('end');
                },
            });
            return req;
        },
    },
}));
vi.mock('../src/main/updatePreferenceStore', () => ({
    saveUpdatePreferences: vi.fn(),
    loadUpdatePreferences: () => ({ enabled: true, lastAttempt: 0, snoozeUntil: 0 }),
}));
vi.mock('../src/main/toasts', () => ({ dismissToastGroup: vi.fn(), showToast: vi.fn() }));

beforeEach(() => {
    feed.version = '1.13.0';
    feed.id = 1;
    feed.http = 200;
    feed.open.mockClear();
});
function fixture(demo = false, demoVersion?: string) {
    const started: number[] = [];
    let cached = 0;
    const download = vi.fn(async () => {
        cached = feed.id;
    });
    const verify = vi.fn(async (digest: string | undefined) => {
        if (digest !== String(cached).repeat(64)) throw new UpdateFailure('replaced');
    });
    const installer = new SoftwareUpdater(
        {
            download,
            verify,
            install: () => started.push(cached),
            onProgress: () => () => {},
            onError: () => () => {},
        },
        () => {},
    );
    const updates = createAppUpdates({
        demo,
        demoVersion,
        currentVersion: '1.12.0',
        language: () => 'en',
        changed: () => {},
        openFailed: () => {},
        isSettingsSender: () => true,
        installer,
    });
    const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
    const confirm = vi.fn(async () => 1);
    registerUpdateIpc({
        updates,
        handle: (key, fn) =>
            handlers.set(key, fn as (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown),
        parent: vi.fn<() => undefined>(),
        askNative: confirm,
    });
    const invoke = async (name: string, ...args: unknown[]) =>
        handlers.get(name)!({} as IpcMainInvokeEvent, ...args);
    return { updates, started, verify, download, installer, confirm, invoke };
}
it.each([
    [true, undefined, '1.12.0'],
    [true, '1.12.1', '1.12.1'],
    [false, '1.12.1', '1.13.0'],
] as const)(
    'isolates simulated releases (demo %s, fixture %s)',
    async (demo, demoVersion, expected) => {
        if (demo) feed.http = 503;
        const { updates, invoke } = fixture(demo, demoVersion);
        await expect(invoke(IPC.checkForUpdates)).resolves.toMatchObject({
            latestVersion: expected,
        });
        const offered = demo && !demoVersion ? undefined : expected;
        expect(updates.state().availableVersion).toBe(offered);
        if (offered) await invoke(IPC.openUpdatePage, offered);
        expect(feed.open).toHaveBeenCalledTimes(demo ? 0 : 1);
        updates.stop();
    },
);

it('blocks cached build A after GitHub republishes build B with the same tag', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    feed.id = 2;
    await expect(f.invoke(IPC.installUpdate, '1.13.0')).rejects.toMatchObject({
        phase: 'replaced',
    });
    expect(f.started).toEqual([]);
    expect(f.updates.ready('1.13.0')).toBe(false);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');
    expect(f.confirm).toHaveBeenCalledTimes(2);
    expect(f.started).toEqual([2]);
});
it('keeps an explicitly started download visible after turning off scheduled notifications', async () => {
    const f = fixture();
    const gate = Promise.withResolvers<void>();
    f.download.mockReturnValueOnce(gate.promise);
    await f.updates.notifications.check(false);
    const pending = f.invoke(IPC.downloadUpdate, '1.13.0');
    expect(f.updates.state().install?.phase).toBe('downloading');
    await f.invoke(IPC.setUpdateNotifications, false);
    const during = f.updates.state().install?.phase;
    gate.resolve();
    await pending;
    expect(f.installer.ready('1.13.0')).toBe(true);
    expect([during, f.updates.state().install?.phase, f.updates.ready('1.13.0')]).toEqual([
        'downloading',
        'downloaded',
        true,
    ]);
});
it('disabling notifications keeps a manual download visible', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.setUpdateNotifications, false);
    expect(f.updates.state().install?.phase).toBe('downloaded');
});
it('rejects a confirmed release on HTTP 503 then permits retry after a successful check', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    feed.http = 503;
    await expect(f.invoke(IPC.installUpdate, '1.13.0')).rejects.toThrow();
    expect(f.started).toEqual([]);
    feed.http = 200;
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.installUpdate, '1.13.0');
    expect(f.started).toEqual([1]);
    expect(f.verify).toHaveBeenCalledOnce();
});
it('rejects an incorrect version and never opens a prompt', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await expect(f.invoke(IPC.installUpdate, '1.13.1')).rejects.toThrow();
    await expect(f.invoke(IPC.installUpdate, 13)).rejects.toThrow();
    expect(f.confirm).not.toHaveBeenCalled();
});
it('does not open a stale fallback link after release changes', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    feed.version = '1.14.0';
    await f.invoke(IPC.checkForUpdates);
    await expect(f.invoke(IPC.openUpdatePage, '1.13.0')).rejects.toThrow();
    await f.invoke(IPC.openUpdatePage, '1.14.0');
    expect(feed.open).toHaveBeenCalledExactlyOnceWith(`${RELEASES_PAGE}/tag/v1.14.0`);
});
it('does not let a second window launch a second installation while verification is pending', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    f.verify.mockImplementationOnce(() => {
        entered.resolve();
        return gate.promise;
    });
    const first = f.invoke(IPC.installUpdate, '1.13.0');
    await entered.promise;
    await f.invoke(IPC.installUpdate, '1.13.0').catch(() => {});
    gate.resolve();
    await first;
    expect(f.started).toHaveLength(1);
});
it('limits repeated cancelled confirmations without starting an installer', async () => {
    const f = fixture();
    f.confirm.mockResolvedValue(0);
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');

    await expect(f.invoke(IPC.installUpdate, '1.13.0')).rejects.toThrow(/позже/);
    expect(f.confirm).toHaveBeenCalledTimes(3);
    expect(f.started).toEqual([]);
});

it('stops stale retries before they exhaust the budget for the next release', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    feed.version = '1.14.0';
    f.download.mockRejectedValueOnce(new UpdateFailure('changed'));
    await expect(f.invoke(IPC.downloadUpdate, '1.13.0')).rejects.toThrow();
    expect(f.updates.state().availableVersion).toBeUndefined();
    await Promise.all(
        Array.from({ length: 3 }, () =>
            expect(f.invoke(IPC.downloadUpdate, '1.13.0')).rejects.toThrow(),
        ),
    );
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.14.0');
    expect(f.updates.ready('1.14.0')).toBe(true);
    expect(f.download).toHaveBeenCalledTimes(2);
});

it('does not resurrect a deferred download on disabling notices or install a withdrawn one', async () => {
    const f = fixture();
    await f.updates.notifications.check(false);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.deferUpdate, '1.13.0', true);
    await f.invoke(IPC.setUpdateNotifications, false);
    expect(f.updates.state().install).toBeUndefined();
    await f.invoke(IPC.checkForUpdates);
    feed.version = '1.12.0';
    await expect(f.invoke(IPC.installUpdate, '1.13.0')).rejects.toThrow();
    expect(f.started).toEqual([]);
});

it('prevents a second prompt and releases the lock on cancellation and a rejected dialog', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    const answer = Promise.withResolvers<number>();
    f.confirm.mockReturnValueOnce(answer.promise).mockRejectedValueOnce(new Error('OS rejected'));
    const first = f.invoke(IPC.installUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0').catch(() => {});
    expect(f.confirm).toHaveBeenCalledOnce();
    answer.resolve(0);
    await first;
    await expect(f.invoke(IPC.installUpdate, '1.13.0')).rejects.toThrow('OS rejected');
    await f.invoke(IPC.installUpdate, '1.13.0');
    expect(f.started).toEqual([1]);
});

it('revokes readiness if another check sees a replacement during verification', async () => {
    const f = fixture();
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    f.verify.mockImplementationOnce(async () => {
        feed.id = 2;
        await f.invoke(IPC.checkForUpdates);
    });
    await expect(f.invoke(IPC.installUpdate, '1.13.0')).rejects.toThrow();
    expect(f.started).toEqual([]);
    expect(f.updates.ready('1.13.0')).toBe(false);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');
    expect(f.started).toEqual([2]);
});
