// Browser demo stand-in for the update API: no network, no installer.
import { type OwaApi } from '../shared/types';
import { type UpdateInstallState, type UpdateNoticeState } from '../shared/updateNotice';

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
    const state = (enabled: boolean): UpdateNoticeState => ({
        enabled,
        canInstall: notice().canInstall,
        availableVersion: enabled ? checked : undefined,
    });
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
            update({ ...state(enabled), install: undefined });
        },
        deferUpdate: async (value) => {
            const current = notice();
            if (current.availableVersion === value) {
                update({ enabled: current.enabled, canInstall: current.canInstall });
            }
        },
        downloadUpdate: async (value) => {
            const current = notice();
            if (checked !== value) {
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
            if (current.install?.version !== value) {
                throw new Error('Обновление еще не загружено');
            }
            update({
                ...current,
                install: { phase: 'downloaded', percent: 100, version: value },
            });
        },
    };
}
