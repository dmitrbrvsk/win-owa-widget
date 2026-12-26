import nodePath from 'node:path';

import { type UpdatePreferences, updatePreferences } from '../shared/update-notice';

import { profileDir, readBounded, writeAtomic } from './profile-storage';

const file = () => nodePath.join(profileDir(), 'update-preferences.json');
export function loadUpdatePreferences(): UpdatePreferences {
    try {
        return updatePreferences(JSON.parse(readBounded(file(), 4096).toString('utf8')));
    } catch {
        // A missing or unreadable preference is never consent.
        return updatePreferences();
    }
}

export function saveUpdatePreferences(prefs: UpdatePreferences) {
    writeAtomic(file(), JSON.stringify(updatePreferences(prefs)));
}
