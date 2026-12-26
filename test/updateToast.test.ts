import { type IpcMainInvokeEvent, type MessageBoxOptions } from 'electron';
import { type EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAppUpdates } from '../src/main/app-updates';
import { SoftwareUpdater } from '../src/main/software-update';
import { closeAllToasts } from '../src/main/toasts';
import { registerUpdateIpc } from '../src/main/update-ipc';
import { loadUpdatePreferences, saveUpdatePreferences } from '../src/main/update-preference-store';
import { UpdateChecker } from '../src/main/updates';
import { IPC, type UpdateCheckResult } from '../src/shared/types';
import { UPDATE_CHECK_INTERVAL, updatePreferences } from '../src/shared/update-notice';

const native = vi.hoisted(() => ({
    profile: '',
    attempts: [] as EventEmitter[],
    supported: true,
}));
vi.mock('electron', async () => {
    const { EventEmitter } = await import('node:events');
    return {
        app: { getPath: () => native.profile, isPackaged: true },
        // eslint-disable-next-line unicorn/prefer-event-target -- Electron Notification implements EventEmitter.
        Notification: class extends EventEmitter {
            static isSupported() {
                return native.supported;
            }
            show() {
                native.attempts.push(this);
            }
            close() {
                this.emit('close');
            }
        },
    };
});

function launch() {
    const { notifications } = createAppUpdates({
        demo: false,
        currentVersion: '1.10.0',
        language: () => 'ru',
        changed: vi.fn(),
        openFailed: vi.fn(),
    });
    notifications.start();
    return notifications;
}

beforeEach(() => {
    vi.useFakeTimers();
    native.profile = mkdtempSync(nodePath.join(tmpdir(), 'owa-update-'));
    saveUpdatePreferences(updatePreferences({ enabled: true }));
    native.attempts.length = 0;
    native.supported = true;
    vi.spyOn(UpdateChecker.prototype, 'check').mockResolvedValue({
        status: 'available',
        currentVersion: '1.10.0',
        latestVersion: '1.11.0',
    });
});

afterEach(() => {
    closeAllToasts();
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(native.profile, { recursive: true, force: true });
});

it('retries a rejected update toast on the next daily check after restart', async () => {
    const first = launch();
    await vi.advanceTimersByTimeAsync(0);
    native.attempts[0].emit('failed', {}, 'OS refused notification');
    expect(first.state().availableVersion).toBe('1.11.0');
    expect(loadUpdatePreferences().notifiedVersion).toBeUndefined();
    first.stop();

    const next = launch();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL - 1);
    expect(native.attempts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(native.attempts).toHaveLength(2);
    expect(loadUpdatePreferences().notifiedVersion).toBeUndefined();
    native.attempts[1].emit('show');
    expect(loadUpdatePreferences().notifiedVersion).toBe('1.11.0');
    next.stop();
    const restarted = launch();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
    expect(native.attempts).toHaveLength(2);
    restarted.stop();
});

it('limits unconfirmed attempts to once a day and stops after a confirmed show', async () => {
    const running = launch();
    await vi.advanceTimersByTimeAsync(0);
    native.attempts[0].emit('failed', {}, 'OS refused notification');
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL - 1);
    expect(native.attempts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(native.attempts).toHaveLength(2);
    native.attempts[1].emit('show');
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
    expect(native.attempts).toHaveLength(2);
    running.stop();
});

it('retries when native notifications were unavailable at startup', async () => {
    native.supported = false;
    const running = launch();
    await vi.advanceTimersByTimeAsync(0);
    expect(loadUpdatePreferences().notifiedVersion).toBeUndefined();
    expect(running.state().availableVersion).toBe('1.11.0');
    native.supported = true;
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
    expect(native.attempts).toHaveLength(1);
    running.stop();
});

it('ignores a late show from a stopped session and retries a missing acknowledgement', async () => {
    const running = launch();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
    expect(native.attempts).toHaveLength(2);
    running.stop();
    native.attempts[1].emit('show');
    expect(loadUpdatePreferences().notifiedVersion).toBeUndefined();
});

function setupInstaller() {
    const install = vi.fn();
    const verify = vi.fn(async () => {});
    const download = vi.fn(async () => {});
    const installer = new SoftwareUpdater(
        {
            install,
            verify,
            download,
            onProgress: () => () => {},
            onError: () => () => {},
        },
        vi.fn(),
    );
    const updates = createAppUpdates({
        demo: false,
        installer,
        currentVersion: '1.10.0',
        language: () => 'en',
        changed: vi.fn(),
        openFailed: vi.fn(),
    });
    return { updates, install, verify, download };
}

it('restores a manually downloaded update in a fresh settings snapshot and verifies before install', async () => {
    const { updates, install, verify } = setupInstaller();
    updates.notifications.setEnabled(false);
    await updates.notifications.check();
    await updates.download('1.11.0');
    expect(updates.state()).toMatchObject({
        enabled: false,
        availableVersion: undefined,
        manualVersion: '1.11.0',
        install: { phase: 'downloaded', version: '1.11.0' },
    });
    await updates.install('1.11.0');
    expect(verify).toHaveBeenCalledOnce();
    expect(install).toHaveBeenCalledOnce();
});

it('does not install a superseded release during confirmation or signature verification', async () => {
    const { updates, install, verify } = setupInstaller();
    await updates.notifications.check();
    await updates.download('1.11.0');
    vi.spyOn(UpdateChecker.prototype, 'check').mockResolvedValue({
        status: 'available',
        currentVersion: '1.10.0',
        latestVersion: '1.12.0',
    });
    await updates.notifications.check();
    expect(updates.ready('1.11.0')).toBe(false);
    await expect(updates.install('1.11.0')).rejects.toThrow();
    await updates.download('1.12.0');
    verify.mockImplementationOnce(async () => {
        vi.spyOn(UpdateChecker.prototype, 'check').mockResolvedValue({
            status: 'current',
            currentVersion: '1.10.0',
            latestVersion: '1.10.0',
        });
        await updates.notifications.check();
    });
    await expect(updates.install('1.12.0')).rejects.toThrow();
    expect(install).not.toHaveBeenCalled();
});

it('rechecks the feed after confirmation even if the cached offer has not changed', async () => {
    const { updates, install } = setupInstaller();
    await updates.notifications.check();
    await updates.download('1.11.0');
    vi.spyOn(UpdateChecker.prototype, 'check').mockResolvedValue({
        status: 'current',
        currentVersion: '1.10.0',
        latestVersion: '1.10.0',
    });
    await expect(updates.install('1.11.0')).rejects.toThrow();
    expect(install).not.toHaveBeenCalled();
});

it.each([true, false])(
    'hides both offers after a manual check and defer (skip=%s)',
    async (skip) => {
        const { updates } = setupInstaller();
        await updates.notifications.check();
        updates.notifications.defer('1.11.0', skip);
        expect(updates.state().availableVersion).toBeUndefined();
        expect(updates.state().manualVersion).toBeUndefined();
        expect(() => updates.download('1.11.0')).toThrow();
        await updates.notifications.check();
        expect(updates.state().manualVersion).toBe('1.11.0');
    },
);

it('clears the failed download state on retry without a new check', async () => {
    const { updates, download } = setupInstaller();
    await updates.notifications.check();
    download.mockRejectedValueOnce(new Error('offline'));
    await expect(updates.download('1.11.0')).rejects.toThrow();
    expect(updates.state().install?.phase).toBe('error');
    const retry = updates.download('1.11.0');
    expect(updates.state().install?.phase).toBe('downloading');
    await retry;
    expect(updates.state().install?.phase).toBe('downloaded');
});

async function requestInstall() {
    const { updates, install, verify } = setupInstaller();
    await updates.notifications.check();
    await updates.download('1.11.0');
    const answer = Promise.withResolvers<number>();
    const askNative = vi.fn<(options: MessageBoxOptions) => Promise<number>>(() => answer.promise);
    const check = vi.spyOn(UpdateChecker.prototype, 'check').mockClear();
    type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
    const handlers = new Map<string, Handler>();
    registerUpdateIpc({
        updates,
        parent: vi.fn<() => undefined>(),
        askNative,
        handle: (channel, fn) => handlers.set(channel, fn as Handler),
    });
    const handler = handlers.get(IPC.installUpdate);
    if (!handler) throw new Error('Missing install handler');
    const result = handler({} as IpcMainInvokeEvent, '1.11.0');
    return { updates, install, verify, answer, askNative, result, check };
}

it('does not use a check started before confirmation to authorize installation', async () => {
    const { updates, install, verify, answer, result, check } = await requestInstall();
    const old = Promise.withResolvers<UpdateCheckResult>();
    check.mockReturnValueOnce(old.promise).mockResolvedValue({
        status: 'current',
        currentVersion: '1.10.0',
        latestVersion: '1.10.0',
    });
    const pending = updates.notifications.check(false);
    answer.resolve(1);
    old.resolve({ status: 'available', currentVersion: '1.10.0', latestVersion: '1.11.0' });
    await pending;
    await expect(result).rejects.toThrow();
    expect(check).toHaveBeenCalledTimes(2);
    expect(verify).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
});

it('names the release in the native prompt and cancels without checking or installing', async () => {
    const { askNative, answer, result, verify, install, check } = await requestInstall();
    answer.resolve(0);
    await result;
    const [prompt] = askNative.mock.calls[0];
    expect(prompt.message).toContain('1.11.0');
    expect(prompt).toMatchObject({ defaultId: 0, cancelId: 0 });
    expect(check).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
});

it('rejects a release superseded while the native prompt was open', async () => {
    const { updates, install, answer, result, check } = await requestInstall();
    check.mockResolvedValueOnce({
        status: 'available',
        currentVersion: '1.10.0',
        latestVersion: '1.12.0',
    });
    await updates.notifications.check();
    answer.resolve(1);
    await expect(result).rejects.toThrow();
    expect(install).not.toHaveBeenCalled();
});
