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
    const available = () => {
        const current = notice();
        return current.enabled ? current.availableVersion : undefined;
    };
    return {
        checkForUpdates: async () => ({
            status: available() ? 'available' : 'current',
            currentVersion: version(),
            latestVersion: available() ?? version(),
        }),
        openUpdatePage: async () => {},
        setUpdateNotifications: async (enabled) => {
            const current = notice();
            update({
                ...current,
                enabled,
                availableVersion: enabled ? current.availableVersion : undefined,
                install: undefined,
            });
        },
        deferUpdate: async (value) => {
            const current = notice();
            if (current.availableVersion === value) {
                update({ enabled: current.enabled, canInstall: current.canInstall });
            }
        },
        downloadUpdate: async (value) => {
            const current = notice();
            if (current.availableVersion !== value) {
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
                throw new Error('Обновление ещё не загружено');
            }
            update({
                ...current,
                install: { phase: 'downloaded', percent: 100, version: value },
            });
        },
    };
}
