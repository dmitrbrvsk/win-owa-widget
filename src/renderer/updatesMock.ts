// Browser demo stand-in for the update API: no network, no installer.
import { type OwaApi, type Snapshot } from '../shared/types';
import { type UpdateInstallState, type UpdateNoticeState } from '../shared/updateNotice';
import { type WhatsNewApi } from '../shared/whatsNew';

interface MockUpdatesOptions {
    version: () => string;
    notice: () => UpdateNoticeState;
    update: (notice: UpdateNoticeState) => void;
}

export function mockUpdatesApi({
    version,
    notice,
    update,
}: MockUpdatesOptions): Pick<
    OwaApi,
    | 'checkForUpdates'
    | 'openUpdatePage'
    | 'setUpdateNotifications'
    | 'deferUpdate'
    | 'downloadUpdate'
    | 'installUpdate'
> {
    // Version found by the last check, kept for a manual check while notifications are off.
    const checked = notice().availableVersion;
    let deferred = false;
    return {
        checkForUpdates: async () => {
            if (!notice().availableVersion) update({ ...notice(), manualVersion: checked });
            return {
                status: checked ? 'available' : 'current',
                currentVersion: version(),
                latestVersion: checked ?? version(),
            };
        },
        openUpdatePage: async () => {},
        setUpdateNotifications: async (enabled) => {
            const current = notice();
            const availableVersion = enabled && !deferred ? checked : undefined;
            update({
                ...current,
                enabled,
                availableVersion,
                manualVersion: availableVersion
                    ? undefined
                    : (current.install?.version ?? current.manualVersion),
            });
        },
        deferUpdate: async (value) => {
            const current = notice();
            if (current.availableVersion === value) {
                deferred = true;
                update({ enabled: current.enabled, canInstall: current.canInstall });
            }
        },
        downloadUpdate: async (value) => {
            const current = notice();
            if ((current.availableVersion ?? current.manualVersion) !== value) {
                throw new Error('Update changed; check again');
            }
            if (current.canInstall !== true) return;
            const downloading: UpdateInstallState = {
                phase: 'downloading',
                percent: 0,
                version: value,
            };
            update({ ...current, install: downloading });
            update({
                ...current,
                install: { phase: 'downloaded', percent: 100, version: value },
            });
        },
        installUpdate: async (value) => {
            const current = notice();
            if (current.install?.phase !== 'downloaded' || current.install.version !== value) {
                throw new Error('Обновление еще не загружено');
            }
            update({
                ...current,
                install: { phase: 'downloaded', percent: 100, version: value },
            });
        },
    };
}

export function mockNews(snapshot: () => Snapshot, emit: () => void): WhatsNewApi {
    return {
        setWhatsNew: async (enabled) => {
            const snap = snapshot();
            snap.whatsNew = { enabled, latest: snap.version, pending: false };
            emit();
        },
        dismissWhatsNew: async (version) => {
            const snap = snapshot();
            if (snap.whatsNew?.latest === version) {
                snap.whatsNew = { ...snap.whatsNew, pending: false };
                emit();
            }
        },
    };
}
