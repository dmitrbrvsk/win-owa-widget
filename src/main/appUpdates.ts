import { dict, type Lang } from '../shared/i18n';
import { updatePreferences } from '../shared/updateNotice';

import { dismissToastGroup, showToast } from './toasts';
import { UpdateNotifications } from './updateNotifications';
import { loadUpdatePreferences, saveUpdatePreferences } from './updatePreferenceStore';
import { UpdateChecker } from './updates';

interface Options {
    demo: boolean;
    currentVersion: string;
    language: () => Lang;
    changed: () => void;
    openFailed: () => void;
}

export function createAppUpdates({ demo, currentVersion, language, changed, openFailed }: Options) {
    const checker = new UpdateChecker();
    const notifications = new UpdateNotifications(
        demo ? updatePreferences() : loadUpdatePreferences(),
        {
            check: () =>
                demo
                    ? Promise.resolve({
                          status: 'current',
                          currentVersion,
                          latestVersion: currentVersion,
                      })
                    : checker.check(currentVersion),
            save: (prefs) => {
                if (!demo) saveUpdatePreferences(prefs);
            },
            changed,
            dismiss: () => dismissToastGroup('update'),
            notify: (version, onShown) => {
                if (demo) return;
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
                            else if (id === 'snooze') notifications.defer(version, false);
                        },
                    },
                    { group: 'update' },
                );
            },
        },
    );
    return {
        notifications,
        open: (version?: unknown) => {
            if (version !== undefined && !notifications.matches(version))
                throw new Error('Update changed; check again');
            return checker.open();
        },
    };
}
