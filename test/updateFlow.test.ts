import { expect, it, vi } from 'vitest';

import { appWindows } from '../src/main/app-windows';
import { IPC } from '../src/shared/types';
import { UpdateFailure } from '../src/shared/update-notice';
import { RELEASES_PAGE } from '../src/shared/updates';

import { feed, fixture } from './updateFlowFixture';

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
    await expect(f.invoke(IPC.installUpdate, '1.13.0')).resolves.toMatchObject({
        phase: 'replaced',
    });
    expect(f.started).toEqual([]);
    expect(f.updates.ready('1.13.0')).toBe(false);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');
    expect(f.confirm).toHaveBeenCalledTimes(2);
    expect(f.started).toEqual([2]);
});
it('drops open editors only when an approved update is really about to restart the app', async () => {
    // Arrange
    const f = fixture();
    const destroy = vi.fn(() => expect(f.started).toEqual([]));
    const held = ['settingsWin', 'createWin', 'calendarWin', 'popup'] as const;
    for (const name of held) appWindows[name] = { destroy } as never;
    await f.invoke(IPC.checkForUpdates);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    feed.id = 2;

    // Act
    await f.invoke(IPC.installUpdate, '1.13.0');
    const whenRefused = destroy.mock.calls.length;
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');
    for (const name of held) appWindows[name] = undefined;

    // Assert
    expect([whenRefused, destroy.mock.calls.length, f.started]).toEqual([0, held.length, [2]]);
});
it('keeps an explicitly started download visible after turning off scheduled notifications', async () => {
    const f = fixture();
    const gate = Promise.withResolvers<void>();
    f.download.mockReturnValueOnce(gate.promise);
    await f.updates.notifications.check(false);
    const pending = f.invoke(IPC.downloadUpdate, '1.13.0');
    expect(f.updates.state().install?.phase).toBe('downloading');
    f.updates.notifications.setEnabled(false);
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
    f.updates.notifications.setEnabled(false);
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
    f.updates.notifications.setEnabled(false);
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
    await expect(f.invoke(IPC.installUpdate, '1.13.0')).resolves.toEqual({ phase: 'replaced' });
    expect(f.discard).toHaveBeenCalledOnce();
    expect(f.started).toEqual([]);
    expect(f.updates.ready('1.13.0')).toBe(false);
    await f.invoke(IPC.downloadUpdate, '1.13.0');
    await f.invoke(IPC.installUpdate, '1.13.0');
    expect(f.started).toEqual([2]);
});

it('retires the native Later action while downloading and after completion', async () => {
    const { showToast, dismissToastGroup } = await import('../src/main/toasts');
    const show = vi.mocked(showToast).mockClear();
    const dismiss = vi.mocked(dismissToastGroup).mockClear();
    const f = fixture();
    const version = '1.13.0';
    const gate = Promise.withResolvers<void>();
    f.download.mockReturnValueOnce(gate.promise);
    f.updates.notifications.start();
    try {
        await f.updates.notifications.settleCheck();
        expect(show).toHaveBeenCalledOnce();
        const oldAction = show.mock.calls[0][1].onAction;
        const pending = f.invoke(IPC.downloadUpdate, version);
        expect(dismiss).toHaveBeenCalledWith('update');
        oldAction?.('snooze', 0);
        expect(f.updates.state().install?.phase).toBe('downloading');
        gate.resolve();
        await pending;
        oldAction?.('snooze', 0);
        expect(f.updates.state().install?.phase).toBe('downloaded');
        await f.updates.notifications.tick(Date.now() + 86_400_000);
        expect(show).toHaveBeenCalledOnce();
    } finally {
        gate.resolve();
        f.updates.stop();
    }
});
