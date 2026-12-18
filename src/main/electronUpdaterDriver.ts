// electron-updater driver for the installed Windows copy. It reads app-update.yml from the
// package resources (written by electron-builder from electron-builder.yml) and the release
// channel file (latest.yml or arm64.yml) from GitHub Releases. The installer is unsigned:
// electron-updater skips the Authenticode check when app-update.yml has no publisherName,
// but it still checks the installer's SHA-512 against the channel file.
import { NsisUpdater } from 'electron-updater';
import { existsSync } from 'node:fs';
import nodePath from 'node:path';

import { describeError, log } from './log';
import { canSelfUpdate, type UpdateInstaller } from './softwareUpdate';

/** The NSIS uninstaller next to the executable is what separates an installed copy from a portable folder. */
export const UNINSTALLER_NAME = 'Uninstall OWA Widget.exe';

export function isInstalledWindowsCopy(
    platform: NodeJS.Platform,
    packaged: boolean,
    execPath: string,
): boolean {
    if (!canSelfUpdate(platform, packaged, true)) return false;
    return existsSync(nodePath.join(nodePath.dirname(execPath), UNINSTALLER_NAME));
}

export function createElectronUpdaterInstaller(): UpdateInstaller {
    const updater = new NsisUpdater();
    const silentLogger = (write: (line: string) => void) => (message?: unknown) => {
        if (typeof message === 'string') write(`update: ${message}`);
        else if (message !== undefined && message !== null)
            write(`update: ${describeError(message)}`);
    };
    updater.logger = {
        info: silentLogger(log.info),
        warn: silentLogger(log.warn),
        error: silentLogger(log.error),
    };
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
            if (!result?.isUpdateAvailable) throw new Error('Обновление не найдено');
            if (result.updateInfo.version !== version) {
                throw new Error('Вышла другая версия обновления. Проверьте обновления ещё раз');
            }
            await updater.downloadUpdate();
        },
        install() {
            // Silent NSIS install, then start the new version again.
            updater.quitAndInstall(true, true);
        },
        onProgress(listener) {
            const handler = (info: { percent: number }) => {
                try {
                    listener(info.percent);
                } catch (e) {
                    log.warn(`update: progress listener failed: ${describeError(e)}`);
                }
            };
            updater.on('download-progress', handler);
            return () => updater.off('download-progress', handler);
        },
        onDownloaded(listener) {
            const handler = () => {
                try {
                    listener();
                } catch (e) {
                    log.warn(`update: downloaded listener failed: ${describeError(e)}`);
                }
            };
            updater.on('update-downloaded', handler);
            return () => updater.off('update-downloaded', handler);
        },
        onError(listener) {
            const handler = (error: Error) => {
                log.warn(`update: ${describeError(error)}`);
                try {
                    listener(error.message);
                } catch (e) {
                    log.warn(`update: error listener failed: ${describeError(e)}`);
                }
            };
            updater.on('error', handler);
            return () => updater.off('error', handler);
        },
    };
}
