import { dict, type Lang } from '../shared/i18n-common';
import { canPostponeUpdate, UpdateFailure, updatePreferences } from '../shared/update-notice';

import { appWindows } from './app-windows';
import { createElectronUpdaterInstaller, isInstalledWindowsCopy } from './electron-updater-driver';
import { SoftwareUpdater } from './software-update';
import { dismissToastGroup, showToast } from './toasts';
import { UpdateNotifications } from './update-notifications';
import { loadUpdatePreferences, saveUpdatePreferences } from './update-preference-store';
import { UpdateChecker } from './updates';

interface Options {
    demo: boolean;
    demoVersion?: string;
    currentVersion: string;
    language: () => Lang;
    changed: () => void;
    openFailed: () => void;
    /** Replaces the running Windows copy; null in the browser demo, portable and development builds. */
    installer?: SoftwareUpdater;
}

export type AppUpdates = ReturnType<typeof createAppUpdates>;

export function createAppUpdates({
    demo,
    demoVersion,
    currentVersion,
    language,
    changed,
    openFailed,
    installer,
}: Options) {
    const checker = new UpdateChecker();
    const software = installer ?? new SoftwareUpdater(null, changed);
    const canPostpone = (version: string) => canPostponeUpdate(version, software.state(version));
    const notifications = new UpdateNotifications(
        demo ? updatePreferences({ enabled: !!demoVersion }) : loadUpdatePreferences(),
        {
            check: () =>
                demo
                    ? Promise.resolve({
                          status: demoVersion ? 'available' : 'current',
                          currentVersion,
                          latestVersion: demoVersion ?? currentVersion,
                      })
                    : checker.check(currentVersion),
            save: (prefs) => {
                if (!demo) saveUpdatePreferences(prefs);
            },
            changed,
            dismiss: () => dismissToastGroup('update'),
            notify: (version, onShown) => {
                if (demo || !canPostpone(version)) return;
                const t = dict(language());
                // The notification can sit in the Windows history until a newer version is known.
                const open = () => {
                    if (notifications.matches(version)) void checker.open().catch(openFailed);
                };
                showToast(
                    {
                        title: `OWA Widget · ${t.updatesAvailable(version)}`,
                        body: t.updatesNoticeBody,
                        buttons: [
                            { id: 'open', text: t.updatesInstall },
                            { id: 'snooze', text: t.updatesLater },
                        ],
                    },
                    {
                        onShown,
                        onClick: open,
                        onAction: (id) => {
                            if (id === 'open') open();
                            else if (id === 'snooze' && canPostpone(version))
                                notifications.defer(version, false);
                        },
                    },
                    { group: 'update' },
                );
            },
        },
    );
    return {
        notifications,
        installer: software,
        /** Why the built-in installer is unavailable, for the settings page. */
        canInstall: software.supported,
        state() {
            const notice = notifications.state();
            const offered = notice.availableVersion ?? notifications.lastChecked();
            return {
                ...notice,
                manualVersion: notice.availableVersion ? undefined : offered,
                canInstall: software.supported,
                install: software.state(offered),
            };
        },
        text() {
            return dict(language());
        },
        open: (
            version: unknown = notifications.state().availableVersion ??
                notifications.lastChecked(),
        ) => {
            if (!notifications.matches(version)) throw new Error(dict(language()).updatesChanged);
            return demo && demoVersion ? Promise.resolve() : checker.open();
        },
        download(version: unknown) {
            if (!notifications.confirmed(version)) throw new Error(dict(language()).updatesChanged);
            const download = software.download(version);
            notifications.keepDownload(version);
            // Retire the native offer as soon as the user starts downloading.
            dismissToastGroup('update');
            return download.catch((error: unknown) => {
                if (error instanceof UpdateFailure && error.phase === 'changed') {
                    if (notifications.matches(version)) notifications.invalidate();
                    throw new Error(dict(language()).updatesChanged);
                }
                throw error;
            });
        },
        ready: (version: unknown) => notifications.confirmed(version) && software.ready(version),
        async install(version: unknown) {
            const ensureCurrent = () => {
                if (!notifications.confirmed(version) || !software.ready(version))
                    throw new Error(dict(language()).updatesChanged);
            };
            ensureCurrent();
            // The release may have been withdrawn while the native prompt was open.
            await notifications.recheckForInstall(version);
            ensureCurrent();
            await software.verify(
                version,
                () => checker.installerSha256,
                () => notifications.settleCheck(),
            );
            ensureCurrent();
            // Approved and checked: the installer would not wait for a question about unsaved input.
            const { settingsWin, createWin, calendarWin, popup } = appWindows;
            for (const win of [settingsWin, createWin, calendarWin, popup]) win?.destroy();
            software.install(version);
        },
        stop() {
            notifications.stop();
            software.stop();
        },
    };
}

/** The built-in installer is only for an NSIS-installed Windows copy. */
export function createWindowsInstaller(
    platform: NodeJS.Platform,
    packaged: boolean,
    execPath: string,
    changed: () => void,
): SoftwareUpdater {
    const available = isInstalledWindowsCopy(platform, packaged, execPath);
    return new SoftwareUpdater(available ? createElectronUpdaterInstaller() : null, changed);
}
