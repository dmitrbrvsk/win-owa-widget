import nodePath from 'node:path';

import { type UpdatePreferences, updatePreferences } from '../shared/updateNotice';

import { profileDir, readBounded, writeAtomic } from './profileStorage';

const file = () => nodePath.join(profileDir(), 'update-preferences.json');
export function loadUpdatePreferences(): UpdatePreferences {
    try {
        return updatePreferences(JSON.parse(readBounded(file(), 4096).toString('utf8')));
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
            return updatePreferences();
        // An unreadable file may contain an explicit opt-out.
        return updatePreferences({ enabled: false });
    }
}

export function saveUpdatePreferences(prefs: UpdatePreferences) {
    writeAtomic(file(), JSON.stringify(updatePreferences(prefs)));
}
