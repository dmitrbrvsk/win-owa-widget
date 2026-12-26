import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UpdateNotifications } from '../src/main/update-notifications';
import { type UpdateCheckResult } from '../src/shared/types';
import {
    UPDATE_CHECK_INTERVAL,
    type UpdatePreferences,
    updatePreferences,
} from '../src/shared/update-notice';

import { ipcHarness } from './ipcSecurityHarness';

const release = (latestVersion = '1.7.0'): UpdateCheckResult => ({
    status: 'available',
    currentVersion: '1.6.0',
    latestVersion,
});
const start = new Date('2026-12-03T09:00:00Z').getTime();

function fixture(raw?: Partial<UpdatePreferences>) {
    let persisted = updatePreferences(raw);
    const deps = {
        check: vi.fn<() => Promise<UpdateCheckResult>>().mockResolvedValue(release()),
        save: vi.fn((prefs: UpdatePreferences) => {
            persisted = prefs;
        }),
        notify: vi.fn((_version: string, onShown: () => void) => onShown()),
        changed: vi.fn(),
        dismiss: vi.fn(),
    };
    const c = new UpdateNotifications(persisted, deps);
    return { c, deps, prefs: () => persisted };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
});
afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
});

describe('update notifications', () => {
    it('does not start scheduled checks after a manual check on a new profile', async () => {
        const { c, deps } = fixture();
        c.start();
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
        expect(deps.check).not.toHaveBeenCalled();
        await expect(c.check()).resolves.toEqual(release());
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
        expect(deps.check).toHaveBeenCalledOnce();
        expect(deps.notify).not.toHaveBeenCalled();
        expect(c.state().enabled).toBe(false);
        c.setEnabled(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(deps.check).toHaveBeenCalledTimes(2);
        c.stop();
    });

    it('does not contact GitHub on startup or later with a saved opt-out', async () => {
        const { c, deps } = fixture({ enabled: false });
        c.start();
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL * 2);
        expect(deps.check).not.toHaveBeenCalled();
        expect(c.state()).toEqual({ enabled: false, availableVersion: undefined });
        c.stop();
    });

    it('checks after opt-in at startup, notifies once per version, and checks at most daily', async () => {
        const { c, deps, prefs } = fixture({ enabled: true });
        expect(c.state().enabled).toBe(true);
        c.start();
        await vi.advanceTimersByTimeAsync(0);
        expect(deps.check).toHaveBeenCalledOnce();
        expect(deps.notify).toHaveBeenCalledExactlyOnceWith('1.7.0', expect.any(Function));
        expect(prefs().lastAttempt).toBe(start);
        expect(c.state().availableVersion).toBe('1.7.0');
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL - 60_000);
        expect(deps.check).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(deps.check).toHaveBeenCalledTimes(2);
        expect(deps.notify).toHaveBeenCalledOnce();
        deps.check.mockResolvedValue(release('1.8.0'));
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
        expect(deps.notify).toHaveBeenLastCalledWith('1.8.0', expect.any(Function));
        c.stop();
    });

    it('reminds after 24 hours when deferred and remembers the skipped release', async () => {
        const { c, deps, prefs } = fixture({ enabled: true });
        c.start();
        await vi.advanceTimersByTimeAsync(0);
        c.defer('unrelated-version', false);
        expect(c.state().availableVersion).toBe('1.7.0');
        c.defer('1.7.0', false);
        expect(c.state().availableVersion).toBeUndefined();
        expect(prefs().snoozeUntil).toBe(start + UPDATE_CHECK_INTERVAL);
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL - 60_000);
        expect(deps.notify).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(deps.notify).toHaveBeenCalledTimes(2);
        c.defer('1.7.0', true);
        expect(prefs().skippedVersion).toBe('1.7.0');
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
        expect(deps.notify).toHaveBeenCalledTimes(2);
        deps.check.mockResolvedValue(release('1.8.0'));
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL);
        expect(deps.notify).toHaveBeenLastCalledWith('1.8.0', expect.any(Function));
        c.stop();
    });

    it('honors the persisted attempt across restart, including failed checks', async () => {
        const first = fixture({ enabled: true });
        first.deps.check.mockRejectedValue(new Error('VPN offline'));
        first.c.start();
        await vi.advanceTimersByTimeAsync(0);
        expect(first.deps.notify).not.toHaveBeenCalled();
        expect(first.prefs().lastAttempt).toBe(start);
        first.c.stop();
        const second = fixture(first.prefs());
        second.c.start();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(second.deps.check).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL - 60_000);
        expect(second.deps.check).toHaveBeenCalledOnce();
        second.c.stop();
    });

    it('disabling while a request is pending suppresses notices and future checks', async () => {
        const { c, deps } = fixture({ enabled: true });
        const request = Promise.withResolvers<UpdateCheckResult>();
        deps.check.mockImplementation(() => request.promise);
        c.start();
        const manual = c.check();
        expect(deps.check).toHaveBeenCalledOnce();
        c.setEnabled(false);
        request.resolve(release());
        await manual;
        await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL * 2);
        expect(deps.notify).not.toHaveBeenCalled();
        expect(deps.dismiss).toHaveBeenCalledOnce();
        expect(deps.check).toHaveBeenCalledOnce();
        c.stop();
    });

    it('keeps the version from a manual check when notifications are off', async () => {
        const { c, deps } = fixture({ enabled: false });
        const result = await c.check();
        expect(result.status).toBe('available');
        expect(c.state()).toEqual({ enabled: false, availableVersion: undefined });
        expect(c.lastChecked()).toBe('1.7.0');
        expect(c.matches('1.7.0')).toBe(true);
        expect(c.matches('1.8.0')).toBe(false);
        deps.check.mockResolvedValue({
            status: 'current',
            currentVersion: '1.7.0',
            latestVersion: '1.7.0',
        });
        await c.check();
        expect(c.lastChecked()).toBeUndefined();
        expect(c.matches('1.7.0')).toBe(false);
    });

    it('does not contact GitHub if the attempt cannot be persisted', async () => {
        const { c, deps } = fixture({ enabled: true });
        deps.save.mockImplementation(() => {
            throw new Error('disk full');
        });
        c.start();
        await vi.advanceTimersByTimeAsync(0);
        expect(deps.check).not.toHaveBeenCalled();
        c.stop();
    });

    it('validates preferences without copying unexpected URLs or data', () => {
        expect(
            updatePreferences({
                enabled: 'true',
                lastAttempt: -1,
                snoozedVersion: 'https://other.example',
                skippedVersion: '1.7.0',
                token: 'secret',
            }),
        ).toEqual({
            enabled: false,
            lastAttempt: 0,
            notifiedVersion: undefined,
            skippedVersion: '1.7.0',
            snoozedVersion: undefined,
            snoozeUntil: 0,
        });
    });
});

it('requires native consent before re-enabling automatic checks through IPC', async () => {
    const h = ipcHarness(true);
    await expect(h.call('setUpdateNotifications', true)).rejects.toThrow(/окне настроек/);
    expect(h.confirm).not.toHaveBeenCalled();
    await h.call('openSettings');
    const [settings] = h.windows;
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
    await h.callFrom(settings, 'setUpdateNotifications', false);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
    expect(h.confirm).not.toHaveBeenCalled();
    await h.callFrom(settings, 'setUpdateNotifications', true);
    expect(h.confirm).toHaveBeenCalledOnce();
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
    h.confirm.mockResolvedValue({ response: 1 });
    await h.callFrom(settings, 'setUpdateNotifications', true);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(true);
    await h.callFrom(settings, 'setUpdateNotifications', false);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
    expect(h.requests()).toBe(0);
});
