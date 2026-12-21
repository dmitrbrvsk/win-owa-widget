import { type EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAppUpdates } from '../src/main/appUpdates';
import { closeAllToasts } from '../src/main/toasts';
import { loadUpdatePreferences, saveUpdatePreferences } from '../src/main/updatePreferenceStore';
import { UpdateChecker } from '../src/main/updates';
import { UPDATE_CHECK_INTERVAL, updatePreferences } from '../src/shared/updateNotice';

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
