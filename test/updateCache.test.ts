import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { createElectronUpdaterInstaller } from '../src/main/electron-updater-driver';
import { installerName } from '../src/shared/updates';

const fixture = vi.hoisted(() => {
    vi.stubGlobal('OWA_UPDATE_PUBLISHER', 'Test publisher');
    return { dir: '', downloads: 0 };
});

vi.mock('node:child_process', async () => {
    const { promisify } = await import('node:util');
    return {
        execFile: Object.assign(vi.fn(), {
            [promisify.custom]: async (
                _cmd: string,
                _args: string[],
                options: { env: { OWA_INSTALLER: string } },
            ) => {
                if (readFileSync(options.env.OWA_INSTALLER, 'utf8') !== 'signed')
                    throw new Error('Invalid signature');
                return { stdout: 'OK' };
            },
        }),
    };
});

vi.mock('electron-updater', async () => {
    const { DownloadedUpdateHelper } = await import('electron-updater/out/DownloadedUpdateHelper');
    return {
        NsisUpdater: class {
            on = vi.fn();
            off = vi.fn();
            private readonly version = '1.13.0';
            httpExecutor = { createRequest: vi.fn() };
            stagingUserIdPromise = {};
            downloadedUpdateHelper = new DownloadedUpdateHelper(fixture.dir);
            get installerPath() {
                return this.downloadedUpdateHelper.file;
            }
            checkForUpdates = async () => ({
                isUpdateAvailable: true,
                updateInfo: {
                    version: this.version,
                    files: [
                        {
                            url: installerName(this.version, process.arch),
                            sha512: Buffer.alloc(64).toString('base64'),
                        },
                    ],
                },
            });
            async downloadUpdate() {
                const helper = this.downloadedUpdateHelper;
                const name = 'installer.exe';
                const file = nodePath.join(helper.cacheDirForPendingUpdate, name);
                const info = {
                    version: this.version,
                    files: [],
                    path: name,
                    sha512: 'fixture',
                    releaseDate: '2026-12-01',
                };
                const asset = {
                    url: new URL('https://example.invalid/installer.exe'),
                    info: { url: name, sha512: 'fixture' },
                };
                if (
                    await helper.validateDownloadedPath(file, info, asset, {
                        info: vi.fn(),
                        warn: vi.fn(),
                        error: vi.fn(),
                    })
                )
                    return;
                await helper.setDownloadedFile(file, null, info, asset, name, true);
                writeFileSync(file, 'signed');
                fixture.downloads += 1;
            }
        },
    };
});

afterEach(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
    vi.unstubAllGlobals();
});

it('downloads a fresh installer after a cached file fails the final signature check', async () => {
    fixture.dir = mkdtempSync(nodePath.join(tmpdir(), 'owa-update-cache-'));
    const installer = createElectronUpdaterInstaller();
    await installer.download('1.13.0');
    const file = nodePath.join(fixture.dir, 'pending', 'installer.exe');
    writeFileSync(file, 'corrupt');
    await expect(
        installer.verify('4a3cdfae6f291c8f544daea5b72905cf9e74c1ed427d831ad0d7ca00c73c794d'),
    ).rejects.toThrow();
    expect(existsSync(file)).toBe(false);
    await installer.download('1.13.0');
    await installer.verify('4a3cdfae6f291c8f544daea5b72905cf9e74c1ed427d831ad0d7ca00c73c794d');
    expect(fixture.downloads).toBe(2);
});
