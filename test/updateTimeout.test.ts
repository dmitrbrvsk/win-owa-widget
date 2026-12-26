import { type EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createElectronUpdaterInstaller } from '../src/main/electron-updater-driver';
import { SoftwareUpdater } from '../src/main/software-update';

const fx = vi.hoisted(() => {
    vi.stubGlobal('OWA_UPDATE_PUBLISHER', 'Test publisher');
    return {
        events: [] as EventEmitter[],
        requests: [] as EventEmitter[],
        check: vi.fn(),
        cancel: vi.fn(),
        close: vi.fn(),
        transfer: vi.fn(),
    };
});
vi.mock('../src/main/log', () => ({ log: { warn: vi.fn() } }));
vi.mock('node:child_process', async () => {
    const { promisify } = await import('node:util');
    return {
        execFile: Object.assign(vi.fn(), { [promisify.custom]: async () => ({ stdout: 'OK' }) }),
    };
});
vi.mock('electron-updater', async () => {
    const { EventEmitter } = await import('node:events');
    return {
        // eslint-disable-next-line unicorn/prefer-event-target -- NsisUpdater emits Node events.
        NsisUpdater: class extends EventEmitter {
            stagingUserIdPromise = {};
            installerPath = 'fixture.exe';
            checkForUpdates = () => {
                this.httpExecutor.createRequest();
                return fx.check();
            };
            downloadUpdate = fx.transfer;
            httpExecutor = {
                createRequest: () => {
                    // eslint-disable-next-line unicorn/prefer-event-target -- ClientRequest emits Node events.
                    const request = Object.assign(new EventEmitter(), { abort: fx.close });
                    fx.requests.push(request);
                    return request;
                },
            };
            constructor() {
                super();
                fx.events.push(this);
            }
        },
    };
});
const version = '1.13.0';
const release = {
    isUpdateAvailable: true,
    updateInfo: {
        version,
        files: [
            { url: 'OWA-Widget-Setup-1.13.0.exe', sha512: Buffer.alloc(64).toString('base64') },
        ],
    },
    cancellationToken: { cancel: fx.cancel },
};
beforeEach(() => {
    vi.useFakeTimers();
    fx.events.length = 0;
    fx.requests.length = 0;
    fx.check.mockResolvedValue(release);
    fx.transfer.mockResolvedValue(['fixture.exe']);
    fx.close.mockResolvedValue(undefined);
});
afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
    vi.unstubAllGlobals();
});

it('cancels the stalled request, allows a fresh attempt and ignores late completions and events', async () => {
    const stalled = Promise.withResolvers<string[]>();
    fx.transfer.mockImplementationOnce(() => stalled.promise);
    const updater = new SoftwareUpdater(createElectronUpdaterInstaller('x64'), vi.fn());
    const rejected = expect(updater.download(version)).rejects.toMatchObject({ phase: 'error' });
    await vi.advanceTimersByTimeAsync(50_000);
    fx.events[0].emit('download-progress', { delta: 1, percent: 45 });
    await vi.advanceTimersByTimeAsync(50_000);
    expect(updater.state(version)).toMatchObject({ phase: 'downloading', percent: 45 });
    fx.events[0].emit('download-progress', { delta: 0, percent: 45 });
    await vi.advanceTimersByTimeAsync(12_000);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
    expect(fx.transfer).toHaveBeenCalledWith(release.cancellationToken);
    expect(fx.cancel).toHaveBeenCalledOnce();
    expect(fx.close).toHaveBeenCalledOnce();
    const retry = Promise.withResolvers<string[]>();
    fx.transfer.mockImplementationOnce(() => retry.promise);
    const second = updater.download(version);
    await vi.advanceTimersByTimeAsync(1);
    expect(fx.transfer).toHaveBeenCalledTimes(2);
    stalled.resolve(['old.exe']);
    fx.events[0].emit('download-progress', { delta: 5, percent: 91 });
    expect(updater.state(version)).toMatchObject({ phase: 'downloading', percent: 0 });
    retry.resolve(['fixture.exe']);
    await second;
    fx.events[0].emit('error', new Error('stale'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fx.close).toHaveBeenCalledOnce();
    expect(updater.ready(version)).toBe(true);
    updater.stop();
});

it('aborts a hung feed and never downloads a late release response', async () => {
    const feed = Promise.withResolvers<typeof release>();
    fx.check.mockImplementationOnce(() => feed.promise);
    const driver = createElectronUpdaterInstaller('x64');
    const rejected = expect(driver.download(version)).rejects.toMatchObject({ phase: 'error' });
    await vi.advanceTimersByTimeAsync(60_000);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
    expect(fx.close).toHaveBeenCalledOnce();
    await driver.download(version);
    feed.resolve(release);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fx.transfer).toHaveBeenCalledOnce();
    expect(fx.close).toHaveBeenCalledOnce();
});

it('keeps waiting while response bytes arrive without a Content-Length or progress event', async () => {
    const feed = Promise.withResolvers<typeof release>();
    fx.check.mockImplementationOnce(() => feed.promise);
    const driver = createElectronUpdaterInstaller('x64');
    const pending = driver.download(version);
    const request = fx.requests[0];
    const response = fx.events[0];
    response.on('data', vi.fn());
    request.emit('response', response);
    request.emit('close');
    await vi.advanceTimersByTimeAsync(50_000);
    response.emit('data', Buffer.from('chunk'));
    await vi.advanceTimersByTimeAsync(50_000);
    response.emit('end');
    feed.resolve(release);
    await pending;
    expect(fx.close).not.toHaveBeenCalled();
});
