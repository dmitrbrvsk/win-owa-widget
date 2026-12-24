import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createNews } from '../src/main/whatsNew';

import { ipcHarness } from './ipcSecurityHarness';

const storage = vi.hoisted(() => ({
    data: undefined as string | undefined,
    fail: false,
    reads: 0,
}));
vi.mock('../src/main/profileStorage', () => ({
    profileDir: () => '/profile',
    readBounded: () => {
        storage.reads += 1;
        if (storage.data === undefined)
            throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return Buffer.from(storage.data);
    },
    writeAtomic: (_path: string, value: string) => {
        if (storage.fail) throw new Error('disk');
        storage.data = value;
    },
}));

beforeEach(() => {
    storage.data = undefined;
    storage.fail = false;
    storage.reads = 0;
});

const boot = (current: string, first = false) => createNews(current, first, false, vi.fn());
describe('post-update card', () => {
    it('skips first install and keeps an upgrade pending through hidden launches', () => {
        // Arrange
        const first = boot('1.9.0', true);

        // Act
        const restart = boot('1.9.0');
        const update = boot('1.12.0');
        const hidden = boot('1.12.0');
        hidden.dismiss('1.9.0');

        // Assert
        expect(first.state().pending).toBe(false);
        expect(restart.state().pending).toBe(false);
        expect(update.state()).toEqual({ enabled: true, latest: '1.12.0', pending: true });
        expect(hidden.state().pending).toBe(true);
    });

    it('does not re-arm dismissed releases on rollback or reinstall', () => {
        // Arrange
        const app = boot('1.12.0');

        // Act
        app.dismiss('1.12.0');
        const pending = ['1.12.0', '1.10.0', '1.12.0', '1.12.1'].map(
            (v) => boot(v).state().pending,
        );

        // Assert
        expect(pending).toEqual([false, false, false, true]);
    });

    it('orders beta builds numerically and shows the final release once', () => {
        // Arrange
        boot('1.13.0-beta.2', true);

        // Act
        const beta = boot('1.13.0-beta.10');
        const { pending } = beta.state();
        beta.dismiss('1.13.0-beta.10');
        const rollback = boot('1.13.0-beta.2');
        const stable = boot('1.13.0');
        const stablePending = stable.state().pending;
        stable.dismiss('1.13.0');
        const restart = boot('1.13.0');

        // Assert
        expect(pending).toBe(true);
        expect(rollback.state().pending).toBe(false);
        expect(rollback.state().latest).toBe('1.13.0-beta.10');
        expect(stablePending).toBe(true);
        expect(stable.state().latest).toBe('1.13.0');
        expect(restart.state().pending).toBe(false);
    });

    it('replaces an unread release when migrating a legacy profile', () => {
        // Arrange
        const old = boot('1.8.0');

        // Act
        const app = boot('1.12.0');

        // Assert
        expect(old.state().pending).toBe(true);
        expect(app.state()).toEqual({ enabled: true, latest: '1.12.0', pending: true });
    });

    it('retains the opt-out across upgrades and resumes only at the next release', () => {
        // Arrange
        boot('1.12.0').enable(false);

        // Act
        const app = boot('1.16.0');
        const disabled = app.state();
        app.enable(true);
        const same = boot('1.16.0');
        const next = boot('1.16.1');

        // Assert
        expect(disabled).toEqual({ enabled: false, latest: '1.16.0', pending: false });
        expect(same.state().pending).toBe(false);
        expect(next.state().pending).toBe(true);
    });

    it('preserves unreadable preferences', () => {
        // Arrange
        storage.data = '{';

        // Act
        const invalid = boot('1.12.0');

        // Assert
        expect(invalid.state().enabled).toBe(false);
        expect(() => invalid.enable(true)).toThrow();
        expect(storage.data).toBe('{');
    });

    it('does not acknowledge or broadcast a failed write', () => {
        // Arrange
        const changed = vi.fn();
        const app = createNews('1.16.1', false, false, changed);
        storage.fail = true;

        // Act
        const dismiss = () => app.dismiss('1.16.1');

        // Assert
        expect(dismiss).toThrow('disk');
        expect(app.state().pending).toBe(true);
        expect(changed).not.toHaveBeenCalled();
    });

    it('leaves the real profile alone for development and demo windows', () => {
        // Arrange
        const app = createNews('1.2.3', false, true, vi.fn());

        // Act
        app.enable(false);

        // Assert
        expect(storage.reads).toBe(0);
        expect(storage.data).toBeUndefined();
    });

    it('accepts changes only from Settings and dismissals only from the popup', async () => {
        // Arrange
        const h = ipcHarness(true);
        await h.call('openSettings');
        const [settings] = h.windows;

        // Act
        const unknown = h.call('setWhatsNew', false);
        const invalid = h.callFrom(settings, 'setWhatsNew', 'false');
        const dismiss = h.callFrom(settings, 'dismissWhatsNew', 'test');

        // Assert
        await expect(unknown).rejects.toThrow('Open Settings');
        await expect(invalid).rejects.toThrow('Invalid preference');
        await expect(dismiss).rejects.toThrow('Open the widget');
        expect(h.snapshotUpdate().whatsNew?.enabled).toBe(true);
    });

    it.each([false, true])('keeps automatic checks at %s when toggling news', async (enabled) => {
        // Arrange
        const h = ipcHarness(true);
        await h.call('openSettings');
        const [settings] = h.windows;
        h.confirm.mockResolvedValue({ response: 1 });
        await h.callFrom(settings, 'setUpdateNotifications', enabled);
        h.confirm.mockClear();

        // Act
        await h.callFrom(settings, 'setWhatsNew', false);
        const off = h.snapshotUpdate();
        await h.callFrom(settings, 'setWhatsNew', true);
        const on = h.snapshotUpdate();

        // Assert
        expect(off.whatsNew?.enabled).toBe(false);
        expect(on.whatsNew?.enabled).toBe(true);
        expect(off.updateNotice?.enabled).toBe(enabled);
        expect(on.updateNotice?.enabled).toBe(enabled);
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.requests()).toBe(0);
    });
});
