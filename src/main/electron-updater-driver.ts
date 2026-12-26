// Only builds pinned to a Windows signing identity can run an installer.
import {
    type CancellationToken,
    NsisUpdater,
    type ProgressInfo,
    type UpdateInfo,
} from 'electron-updater';
import { type ElectronHttpExecutor } from 'electron-updater/out/electronHttpExecutor';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import nodePath from 'node:path';
import { promisify } from 'node:util';

import { UpdateFailure } from '../shared/update-notice';
import { installerName } from '../shared/updates';

import { log } from './log';
import { canSelfUpdate, type UpdateInstaller } from './software-update';

declare const OWA_UPDATE_PUBLISHER: string;
const publisher = typeof OWA_UPDATE_PUBLISHER === 'string' ? OWA_UPDATE_PUBLISHER : '';

class WidgetUpdater extends NsisUpdater {
    // electron-updater 6.8.11 owns one executor per updater but omits it from the public declarations.
    declare readonly httpExecutor: ElectronHttpExecutor;

    constructor() {
        super();
        // Library diagnostics may include request URLs, headers and response bodies.
        this.logger = null;
        // Download and install only after an explicit click and a native confirmation in the main process.
        this.autoDownload = false;
        this.autoInstallOnAppQuit = false;
        this.autoRunAppAfterInstall = true;
        this.allowPrerelease = false;
        this.allowDowngrade = false;
        this.disableWebInstaller = true;

        // No per-installation UUID on disk or in requests. Wait for a full rollout.
        this.stagingUserIdPromise.value = Promise.resolve('');
        this.isUserWithinRollout = ({ stagingPercentage }) =>
            stagingPercentage === undefined || stagingPercentage === 100;
    }

    async discard() {
        await this.downloadedUpdateHelper?.clear();
    }

    async verifyInstaller(release?: { sha256: string | undefined }) {
        const path = this.installerPath;
        if (!publisher || !path) throw new Error('Missing signed installer');
        try {
            await WidgetUpdater.verifyCachedPublisher(path);
            // A release can be replaced under the same tag by the same publisher.
            if (release) {
                const hash = createHash('sha256');
                for await (const chunk of createReadStream(path)) hash.update(chunk);
                if (hash.digest('hex') !== release.sha256) throw new UpdateFailure('replaced');
            }
        } catch (error) {
            // In one session the updater reuses a known file if it still exists.
            // Forget both the in-memory entry and the pending installer before retry.
            if (this.installerPath === path) await this.discard();
            throw error instanceof UpdateFailure ? error : new UpdateFailure('signature');
        }
    }

    private static async verifyCachedPublisher(path: string) {
        // Check the actual cached file again immediately before installation. No shell
        // interpolation of the filename or certificate, and no fallback if verification fails.
        const powershell = nodePath.join(
            process.env.SystemRoot ?? 'C:\\Windows',
            'System32',
            'WindowsPowerShell',
            'v1.0',
            'powershell.exe',
        );
        const { stdout } = await promisify(execFile)(
            powershell,
            [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                "$ErrorActionPreference = 'Stop'; " +
                    '$s = Get-AuthenticodeSignature -LiteralPath $env:OWA_INSTALLER; ' +
                    "if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -cne $env:OWA_PUBLISHER) { exit 1 }; 'OK'",
            ],
            {
                windowsHide: true,
                timeout: 20_000,
                env: {
                    ...process.env,
                    PSModulePath: '',
                    OWA_INSTALLER: path,
                    OWA_PUBLISHER: publisher,
                },
            },
        );
        if (stdout.trim() !== 'OK') throw new Error('Unverified installer');
    }
}

/** The NSIS uninstaller next to the executable is what separates an installed copy from a portable folder. */
export const UNINSTALLER_NAME = 'Uninstall OWA Widget.exe';

export function isInstalledWindowsCopy(
    platform: NodeJS.Platform,
    packaged: boolean,
    execPath: string,
): boolean {
    if (!publisher || !canSelfUpdate(platform, packaged, true)) return false;
    return existsSync(nodePath.join(nodePath.dirname(execPath), UNINSTALLER_NAME));
}

// The GitHub provider selects an EXE from files[] independently of the legacy top-level
// path and digest. Require one unambiguous installer and its canonical base64 SHA-512.
function checkInstaller(info: UpdateInfo, arch: string) {
    const expected = installerName(info.version, arch);
    if (!expected || !Array.isArray(info.files)) throw new UpdateFailure('replaced');
    const installers = info.files.filter((file) => !/^[\w.-]+\.zip$/i.test(file?.url));
    const file = installers[0];
    if (
        installers.length !== 1 ||
        file?.url !== expected ||
        typeof file.sha512 !== 'string' ||
        !/^[a-zA-Z0-9+/]{85}[AQgw]==$/.test(file.sha512)
    )
        throw new UpdateFailure('replaced');
}

// Cancelling the updater promise alone leaves the underlying Chromium request open.
// Track only this attempt, including redirects and differential block ranges.
function trackRequests(executor: ElectronHttpExecutor, received: () => void) {
    const pending = new Set<Electron.ClientRequest>();
    const create = executor.createRequest.bind(executor);
    let stopped = false;
    executor.createRequest = (options, callback) => {
        if (stopped) throw new UpdateFailure('error');
        const request = create(options, callback);
        pending.add(request);
        const done = () => pending.delete(request);
        request.once('abort', done);
        request.once('error', done);
        // Electron can emit request.close before the response body has finished.
        request.once('response', (response) => {
            // The updater registers its response callback first. Only observe streams it
            // already consumes, so our listener never starts a paused response.
            if (response.listenerCount('data') > 0) response.on('data', received);
            response.once('end', done);
            response.once('error', done);
        });
        return request;
    };
    return () => {
        stopped = true;
        for (const request of pending) request.abort();
        pending.clear();
    };
}

const IDLE_TIMEOUT = 60_000;

async function fetchInstaller(
    updater: WidgetUpdater,
    version: string,
    arch: string,
    progress: (percent: number) => void,
) {
    const timeout = Promise.withResolvers<never>();
    const timer = setTimeout(() => timeout.reject(new UpdateFailure('error')), IDLE_TIMEOUT);
    const abort = trackRequests(updater.httpExecutor, () => timer.refresh());
    const onProgress = (info: ProgressInfo) => {
        if (info.delta > 0) timer.refresh();
        progress(info.percent);
    };
    updater.on('download-progress', onProgress);
    let token: CancellationToken | undefined;
    let download: Promise<string[]> | undefined;
    try {
        const result = await Promise.race([updater.checkForUpdates(), timeout.promise]);
        if (!result?.isUpdateAvailable || result.updateInfo.version !== version) {
            throw new UpdateFailure('changed');
        }
        checkInstaller(result.updateInfo, arch);
        token = result.cancellationToken;
        timer.refresh();
        download = updater.downloadUpdate(token);
        await Promise.race([download, timeout.promise]);
    } catch (error) {
        if (error instanceof UpdateFailure && error.phase === 'error') {
            token?.cancel();
            abort();
            if (download) {
                // Let electron-updater finish clearing the shared pending cache before retry.
                const cleanup = Promise.withResolvers<void>();
                const deadline = setTimeout(cleanup.resolve, 2000);
                await Promise.race([download.catch(() => {}), cleanup.promise]);
                clearTimeout(deadline);
            }
        }
        if ((error as NodeJS.ErrnoException | null)?.code === 'ERR_UPDATER_INVALID_SIGNATURE')
            throw new UpdateFailure('signature');
        throw error;
    } finally {
        clearTimeout(timer);
        updater.off('download-progress', onProgress);
    }
}

export function createElectronUpdaterInstaller(arch: string = process.arch): UpdateInstaller {
    const errors = new Set<() => void>();
    const progress = new Set<(percent: number) => void>();
    let active: WidgetUpdater | undefined;
    const onProgress = (percent: number) => {
        for (const listener of progress) {
            try {
                listener(percent);
            } catch {
                log.warn('update: progress listener failed');
            }
        }
    };
    return {
        async download(version) {
            // Never join an old driver's pending promise or forward late events to a retry.
            const updater = new WidgetUpdater();
            active = updater;
            updater.on('error', (error: Error & { statusCode?: number }) => {
                if (active !== updater) return;
                const status = error.statusCode;
                const http =
                    status !== undefined &&
                    Number.isInteger(status) &&
                    status >= 400 &&
                    status <= 599;
                log.warn(http ? `update: HTTP ${status}` : 'update: updater failed');
                for (const listener of errors) {
                    try {
                        listener();
                    } catch {
                        log.warn('update: error listener failed');
                    }
                }
            });
            try {
                await fetchInstaller(updater, version, arch, onProgress);
                await updater.verifyInstaller();
            } catch (error) {
                if (active === updater) active = undefined;
                throw error;
            }
        },
        async discard() {
            await active?.discard();
        },
        async verify(sha256) {
            if (!active) throw new Error('Missing signed installer');
            await active.verifyInstaller({ sha256 });
        },
        install() {
            if (!active) throw new Error('Missing signed installer');
            // Silent NSIS install, then start the new version again.
            active.quitAndInstall(true, true);
        },
        onProgress(listener) {
            progress.add(listener);
            return () => progress.delete(listener);
        },
        onError(listener) {
            errors.add(listener);
            return () => errors.delete(listener);
        },
    };
}
