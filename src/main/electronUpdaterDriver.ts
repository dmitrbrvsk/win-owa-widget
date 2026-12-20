// Only builds pinned to a Windows signing identity can run an installer.
import { NsisUpdater } from 'electron-updater';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import nodePath from 'node:path';
import { promisify } from 'node:util';

import { UpdateFailure } from '../shared/updateNotice';

import { log } from './log';
import { canSelfUpdate, type UpdateInstaller } from './softwareUpdate';

declare const OWA_UPDATE_PUBLISHER: string;
const publisher = typeof OWA_UPDATE_PUBLISHER === 'string' ? OWA_UPDATE_PUBLISHER : '';

class WidgetUpdater extends NsisUpdater {
    constructor() {
        super();
        // No per-installation UUID on disk or in requests. Wait for a full rollout.
        this.stagingUserIdPromise.value = Promise.resolve('');
        this.isUserWithinRollout = ({ stagingPercentage }) =>
            stagingPercentage === undefined || stagingPercentage === 100;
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
            if (this.installerPath === path) await this.downloadedUpdateHelper?.clear();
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

export function createElectronUpdaterInstaller(): UpdateInstaller {
    const updater = new WidgetUpdater();
    // Library diagnostics may include request URLs, headers and response bodies.
    updater.logger = null;
    // Download and install only after an explicit click and a native confirmation in the main process.
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.autoRunAppAfterInstall = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    return {
        async download(version: string) {
            const result = await updater.checkForUpdates();
            if (!result?.isUpdateAvailable || result.updateInfo.version !== version) {
                throw new UpdateFailure('changed');
            }
            try {
                await updater.downloadUpdate();
            } catch (error) {
                if (
                    (error as NodeJS.ErrnoException | null)?.code ===
                    'ERR_UPDATER_INVALID_SIGNATURE'
                )
                    throw new UpdateFailure('signature');
                throw error;
            }
            await updater.verifyInstaller();
        },
        verify: (sha256) => updater.verifyInstaller({ sha256 }),
        install() {
            // Silent NSIS install, then start the new version again.
            updater.quitAndInstall(true, true);
        },
        onProgress(listener) {
            const handler = (info: { percent: number }) => {
                try {
                    listener(info.percent);
                } catch {
                    log.warn('update: progress listener failed');
                }
            };
            updater.on('download-progress', handler);
            return () => updater.off('download-progress', handler);
        },
        onError(listener) {
            const handler = (error: Error & { statusCode?: number }) => {
                const status = error.statusCode;
                const http =
                    status !== undefined &&
                    Number.isInteger(status) &&
                    status >= 400 &&
                    status <= 599;
                log.warn(http ? `update: HTTP ${status}` : 'update: updater failed');
                try {
                    listener();
                } catch {
                    log.warn('update: error listener failed');
                }
            };
            updater.on('error', handler);
            return () => updater.off('error', handler);
        },
    };
}
