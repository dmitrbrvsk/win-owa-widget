// Feed and cache integration with the pinned electron-updater. All OS and network boundaries are fake.
import type * as Updater from 'electron-updater';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
    createElectronUpdaterInstaller,
    isInstalledWindowsCopy,
} from '../src/main/electron-updater-driver';
import { SoftwareUpdater } from '../src/main/software-update';

const sum = Buffer.alloc(64).toString('base64');
const fx = vi.hoisted(() => {
    vi.stubGlobal('OWA_UPDATE_PUBLISHER', 'Test subject');
    return {
        dir: '',
        urls: [] as string[],
        headers: [] as Array<Record<string, string>>,
        channel: 'latest',
        rollout: 100,
        version: '1.13.0',
        badSignature: false,
        osCalls: 0,
        files: undefined as Array<{ url: string; sha512?: string; sha2?: string }> | undefined,
    };
});
vi.mock('node:child_process', async () => {
    const { promisify } = await import('node:util');
    return {
        execFile: Object.assign(vi.fn(), {
            [promisify.custom]: async () => {
                fx.osCalls += 1;
                return { stdout: 'OK' };
            },
        }),
    };
});
vi.mock('electron-updater', async () => {
    const actual = await vi.importActual<typeof Updater>('electron-updater');
    return {
        NsisUpdater: class extends actual.NsisUpdater {
            constructor() {
                super(undefined, {
                    name: 'test',
                    version: '1.12.0',
                    isPackaged: true,
                    baseCachePath: fx.dir,
                    userDataPath: fx.dir,
                    appUpdateConfigPath: path.join(fx.dir, 'app-update.yml'),
                    whenReady: async () => {},
                    quit: vi.fn(),
                    relaunch: vi.fn(),
                    onQuit: vi.fn(),
                });
                Object.assign(this, {
                    _testOnlyOptions: { platform: 'win32', isUseDifferentialDownload: false },
                    httpExecutor: {
                        createRequest: vi.fn(),
                        request: async (o: { path: string; headers: Record<string, string> }) => {
                            fx.urls.push(o.path);
                            fx.headers.push(o.headers);
                            const tag = `v${fx.version}`;
                            if (o.path.endsWith('.atom'))
                                return `<feed><entry><link href="https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/${
                                    tag
                                }"/><title>demo</title></entry></feed>`;
                            if (o.path.endsWith('/latest'))
                                return JSON.stringify({ tag_name: tag });
                            if (!o.path.endsWith(`/${fx.channel}.yml`))
                                throw new Error(`Unexpected metadata request ${o.path}`);
                            const file = `OWA-Widget-Setup-${fx.version}${
                                fx.channel === 'arm64' ? '-arm64' : ''
                            }.exe`;
                            return JSON.stringify({
                                version: fx.version,
                                stagingPercentage: fx.rollout,
                                releaseDate: '2026-12-01',
                                files: fx.files ?? [{ url: file, sha512: sum }],
                                path: file,
                                sha512: sum,
                            });
                        },
                        download: async (url: URL, dest: string) => {
                            fx.urls.push(url.pathname);
                            writeFileSync(dest, 'fixture only');
                            return dest;
                        },
                    },
                });
                this.verifyUpdateCodeSignature = async () =>
                    fx.badSignature ? 'untrusted publisher' : null;
            }
            quitAndInstall = vi.fn(() => {
                throw new Error('This fixture never starts installers');
            });
        },
    };
});

beforeEach(() => {
    fx.files = undefined;
    fx.dir = mkdtempSync(path.join(tmpdir(), 'owa-check-'));
    fx.urls = [];
    fx.headers = [];
    fx.version = '1.13.0';
    fx.rollout = 100;
    fx.channel = 'latest';
    fx.badSignature = false;
    fx.osCalls = 0;
});
afterEach(() => rmSync(fx.dir, { recursive: true, force: true }));
function driver() {
    writeFileSync(
        path.join(fx.dir, 'app-update.yml'),
        `provider: github\nowner: dmitrbrvsk\nrepo: win-owa-widget\npublisherName: Test subject\nupdaterCacheDirName: test-cache\n${
            fx.channel === 'arm64' ? 'channel: arm64\n' : ''
        }`,
    );
    return createElectronUpdaterInstaller(fx.channel === 'latest' ? 'x64' : 'arm64');
}
it.each(['latest', 'arm64'])(
    'resolves %s Windows channel, does not create persistent UUID, verifies on download and before install',
    async (channel) => {
        fx.channel = channel;
        const d = driver();
        await d.download('1.13.0');
        await d.verify('f0fce4c4b7a93190210cf71dfe9225a62d468b76a268df42f0447b12390802ae');
        expect(fx.osCalls).toBe(2);
        expect(fx.urls.at(-1)).toBe(
            `/dmitrbrvsk/win-owa-widget/releases/download/v1.13.0/OWA-Widget-Setup-1.13.0${
                channel === 'arm64' ? '-arm64' : ''
            }.exe`,
        );
        expect(fx.headers.some((h) => !!h?.['x-user-staging-id'])).toBe(false);
        expect(existsSync(path.join(fx.dir, '.updaterId'))).toBe(false);
    },
);
it('does not request an installer for a partial rollout', async () => {
    fx.rollout = 15;
    await expect(driver().download('1.13.0')).rejects.toThrow(/другая версия/);
    expect(fx.urls.at(-1)).toMatch(/latest.yml$/);
});
it('rejects a signature failure from the NSIS driver', async () => {
    fx.badSignature = true;
    await expect(driver().download('1.13.0')).rejects.toThrow(/подпись/);
    expect(fx.osCalls).toBe(0);
});
it('rejects a different version before downloading the file', async () => {
    fx.version = '1.14.0';
    await expect(driver().download('1.13.0')).rejects.toThrow(/другая версия/);
    expect(fx.urls.at(-1)).toMatch(/latest.yml$/);
});
it('requires a sibling uninstaller in a build with configured publisher', () => {
    const exe = path.join(fx.dir, 'OWA Widget.exe');
    expect(isInstalledWindowsCopy('win32', true, exe)).toBe(false);
    writeFileSync(path.join(fx.dir, 'Uninstall OWA Widget.exe'), 'fixture only');
    expect(isInstalledWindowsCopy('win32', true, exe)).toBe(true);
    expect(isInstalledWindowsCopy('win32', false, exe)).toBe(false);
});

it('the pinned BaseUpdater suppresses a second immediate launch after accepting the first', async () => {
    const { BaseUpdater } = await import('electron-updater/out/BaseUpdater');
    const launch = vi.fn(() => true);
    // Exercise the guard from the library without running a process or quitting Electron.
    const stub = {
        quitAndInstallCalled: false,
        installerPath: 'fixture.exe',
        downloadedUpdateHelper: { downloadedFileInfo: { isAdminRightsRequired: false } },
        _logger: { info: vi.fn(), warn: vi.fn() },
        doInstall: launch,
    };
    const install = Reflect.get(BaseUpdater.prototype, 'install');
    expect(Reflect.apply(install, stub, [true, true])).toBe(true);
    expect(Reflect.apply(install, stub, [true, true])).toBe(false);
    expect(launch).toHaveBeenCalledOnce();
});

it.each([undefined, 'a'.repeat(64)])(
    'discards a signed file without a matching fresh digest (%s)',
    async (digest) => {
        const installer = driver();
        await installer.download('1.13.0');
        await expect(installer.verify(digest)).rejects.toThrow();
        await installer.download('1.13.0');
        expect(fx.urls.filter((url) => url.endsWith('.exe'))).toHaveLength(2);
    },
);

const exe = 'OWA-Widget-Setup-1.13.0.exe';
it.each([
    {
        reason: 'wrong architecture',
        files: [{ url: 'OWA-Widget-Setup-1.13.0-arm64.exe', sha512: sum }],
    },
    { reason: 'sha2 only', files: [{ url: exe, sha2: 'a'.repeat(64) }] },
    { reason: 'malformed digest', files: [{ url: exe, sha512: 'A'.repeat(88) }] },
    { reason: 'missing files', files: [] },
    {
        reason: 'duplicate installer',
        files: [
            { url: exe, sha512: sum },
            { url: exe, sha512: sum },
        ],
    },
    {
        reason: 'other EXE preferred by provider',
        files: [
            { url: 'other-x64.exe', sha512: sum },
            { url: exe, sha512: sum },
        ],
    },
    { reason: 'digest only on ZIP', files: [{ url: 'portable.zip', sha512: sum }, { url: exe }] },
])('ignores a valid top-level digest when the EXE is invalid ($reason)', async ({ files }) => {
    fx.files = files;
    await expect(driver().download('1.13.0')).rejects.toMatchObject({ phase: 'replaced' });
    expect(fx.urls.at(-1)).toMatch(/latest.yml$/);
});
it('accepts an installer with a portable ZIP on the same channel', async () => {
    fx.files = [
        { url: 'portable.zip', sha512: sum },
        { url: exe, sha512: sum },
    ];
    await driver().download('1.13.0');
    expect(fx.urls.at(-1)).toMatch(/1.13.0.exe$/);
});
it('discards the pending file if fresh SHA-256 changes during verification', async () => {
    const installer = driver();
    const sw = new SoftwareUpdater(installer, () => {});
    await sw.download('1.13.0');
    const before = 'f0fce4c4b7a93190210cf71dfe9225a62d468b76a268df42f0447b12390802ae';
    let digest = before;
    const pending = sw.verify('1.13.0', () => digest);
    digest = 'c'.repeat(64);
    await expect(pending).rejects.toMatchObject({ phase: 'replaced' });
    expect(sw.ready('1.13.0')).toBe(false);
    expect(
        readdirSync(path.join(fx.dir, 'test-cache', 'pending')).filter((f) => f.endsWith('.exe')),
    ).toEqual([]);
});
