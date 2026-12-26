import { afterEach, describe, expect, it, vi } from 'vitest';

import { isInstalledWindowsCopy } from '../src/main/electron-updater-driver';
import {
    canSelfUpdate,
    MAX_DOWNLOADS_PER_10_MIN,
    SoftwareUpdater,
    type UpdateInstaller,
} from '../src/main/software-update';

function fixture(opts: { supported?: boolean; now?: () => number } = {}) {
    const supported = opts.supported ?? true;
    let finish!: () => void;
    let fail!: (error: Error) => void;
    const download = vi.fn(() => {
        const deferred = Promise.withResolvers<void>();
        finish = deferred.resolve;
        fail = deferred.reject;
        return deferred.promise;
    });
    const install = vi.fn();
    const installer: UpdateInstaller = {
        download,
        install,
        onProgress: () => () => {},
        verify: async () => {},
        onError: () => () => {},
    };
    const changed = vi.fn();
    const updater = new SoftwareUpdater(supported ? installer : null, changed, opts.now);
    return {
        updater,
        installer,
        download,
        install,
        changed,
        finish: () => finish(),
        fail: (error: Error) => fail(error),
    };
}

/** Drives one download to completion; the next version starts a fresh request. */
async function finishCycle(updater: SoftwareUpdater, finish: () => void, version: string) {
    const pending = updater.download(version);
    finish();
    await pending;
}

afterEach(() => vi.useRealTimers());

describe('built-in installer eligibility', () => {
    it('is limited to an installed Windows copy with its NSIS uninstaller next to the executable', () => {
        expect(canSelfUpdate('win32', true, true)).toBe(true);
        expect(canSelfUpdate('win32', true, false)).toBe(false);
        expect(canSelfUpdate('win32', false, true)).toBe(false);
        expect(canSelfUpdate('darwin', true, true)).toBe(false);
        expect(canSelfUpdate('linux', true, true)).toBe(false);
        expect(isInstalledWindowsCopy('darwin', true, '/tmp/OWA Widget.exe')).toBe(false);
        expect(isInstalledWindowsCopy('win32', false, 'C:/App/OWA Widget.exe')).toBe(false);
    });
});

describe('download and install state', () => {
    it('does not download until asked and refuses without a supported installer', async () => {
        const { updater, download, changed, finish } = fixture();
        expect(download).not.toHaveBeenCalled();
        expect(updater.supported).toBe(true);
        expect(updater.state('1.12.1')).toBeUndefined();
        const pending = updater.download('1.12.1');
        finish();
        await expect(pending).resolves.toBeUndefined();
        expect(download).toHaveBeenCalledOnce();
        expect(changed).toHaveBeenCalled();

        const unsupported = fixture({ supported: false }).updater;
        expect(unsupported.supported).toBe(false);
        expect(() => unsupported.download('1.12.1')).toThrow();
        expect(() => unsupported.install('1.12.1')).toThrow();
    });

    it('reports progress only while downloading an offered version and completes to downloaded', async () => {
        const progress: Array<(percent: number) => void> = [];
        const install = vi.fn();
        const installer: UpdateInstaller = {
            download: () => new Promise<void>(() => {}),
            install,
            onProgress: (listener) => {
                progress.push(listener);
                return () => {};
            },
            verify: async () => {},
            onError: () => () => {},
        };
        const updater = new SoftwareUpdater(installer, vi.fn());
        void updater.download('1.12.1');
        expect(updater.state('1.12.1')).toEqual({
            phase: 'downloading',
            percent: 0,
            version: '1.12.1',
        });
        progress[0](42.4);
        expect(updater.state('1.12.1')?.percent).toBe(42);
        // A different offered version hides stale progress.
        expect(updater.state('1.13.0')).toBeUndefined();
        progress[0](250);
        expect(updater.state('1.12.1')?.percent).toBe(100);
        progress[0](NaN);
        expect(updater.state('1.12.1')?.percent).toBe(0);
        // A resolved download promise marks the update downloaded even without an event.
        const done = new SoftwareUpdater(
            { ...installer, download: () => Promise.resolve() },
            vi.fn(),
        );
        await done.download('1.12.1');
        expect(done.state('1.12.1')).toEqual({
            phase: 'downloaded',
            percent: 100,
            version: '1.12.1',
        });
        expect(done.ready('1.12.1')).toBe(true);
        expect(done.ready('1.13.0')).toBe(false);
        done.install('1.12.1');
        expect(install).toHaveBeenCalledOnce();
    });

    it('joins a download already in flight, reuses a downloaded file, and marks failures', async () => {
        const { updater, download, finish } = fixture();
        const first = updater.download('1.12.1');
        const second = updater.download('1.12.1');
        expect(second).toBe(first);
        expect(download).toHaveBeenCalledOnce();
        finish();
        await first;
        // Already downloaded: no second network request.
        await expect(updater.download('1.12.1')).resolves.toBeUndefined();
        expect(download).toHaveBeenCalledOnce();

        const failed = fixture();
        const attempt = failed.updater.download('1.12.1');
        failed.fail(new Error('offline'));
        await expect(attempt).rejects.toThrow(/Не удалось скачать/);
        expect(failed.updater.state('1.12.1')).toEqual({
            phase: 'error',
            percent: 0,
            version: '1.12.1',
        });
        expect(() => failed.updater.install('1.12.1')).toThrow(/не загружено/);
    });

    it('rejects a different release while a download is in flight and lets it retry afterwards', async () => {
        const { updater, finish, download } = fixture();
        const first = updater.download('1.13.0');
        expect(() => updater.download('1.14.0')).toThrow(/другая версия/);
        finish();
        await first;
        expect(updater.ready('1.14.0')).toBe(false);
        await finishCycle(updater, finish, '1.14.0');
        expect(download).toHaveBeenCalledTimes(2);
        expect(updater.ready('1.14.0')).toBe(true);
    });

    it('fails closed if the cached installer no longer passes signature verification', async () => {
        const { updater, installer, finish, install } = fixture();
        await finishCycle(updater, finish, '1.13.0');
        installer.verify = vi.fn().mockRejectedValue(new Error('signature'));
        await expect(updater.verify('1.13.0', () => 'expected digest')).rejects.toThrow(/подпись/);
        expect(() => updater.install('1.13.0')).toThrow();
        expect(install).not.toHaveBeenCalled();
    });

    it('limits repeated downloads from one window and rejects malformed versions', async () => {
        const now = vi.fn(() => 1000);
        const { updater, download, finish } = fixture({ now });
        expect(MAX_DOWNLOADS_PER_10_MIN).toBe(3);
        await finishCycle(updater, finish, '1.12.1');
        await finishCycle(updater, finish, '1.12.2');
        await finishCycle(updater, finish, '1.12.3');
        expect(download).toHaveBeenCalledTimes(MAX_DOWNLOADS_PER_10_MIN);
        expect(() => updater.download('1.12.9')).toThrow(/позже/);
        expect(() => updater.download(42)).toThrow(/Неизвестная версия/);
        now.mockReturnValue(1000 + 600_000);
        await finishCycle(updater, finish, '1.12.9');
        expect(download).toHaveBeenCalledTimes(MAX_DOWNLOADS_PER_10_MIN + 1);
    });

    it('ignores installer events for another version or before any download', () => {
        const callbacks = {
            progress: [] as Array<(percent: number) => void>,
            error: [] as Array<() => void>,
        };
        const installer: UpdateInstaller = {
            download: () => new Promise<void>(() => {}),
            install: vi.fn(),
            onProgress: (listener) => {
                callbacks.progress.push(listener);
                return () => {};
            },
            verify: async () => {},
            onError: (listener) => {
                callbacks.error.push(listener);
                return () => {};
            },
        };
        const updater = new SoftwareUpdater(installer, vi.fn());
        // Events before any download are silently ignored.
        expect(() => callbacks.progress[0](10)).not.toThrow();
        expect(() => callbacks.error[0]()).not.toThrow();
        expect(updater.state('1.12.1')).toBeUndefined();
        void updater.download('1.12.1');
        callbacks.progress[0](10);
        expect(updater.state('1.12.1')?.percent).toBe(10);
        // Progress is hidden when another version is offered.
        expect(updater.state('1.13.0')).toBeUndefined();
    });
});
