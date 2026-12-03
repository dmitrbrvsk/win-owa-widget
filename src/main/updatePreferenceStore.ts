import { existsSync } from 'node:fs';
import nodePath from 'node:path';

import { type UpdatePreferences, updatePreferences } from '../shared/updateNotice';

import { profileDir, readBounded, writeAtomic } from './profileStorage';

const file = () => nodePath.join(profileDir(), 'update-preferences.json');
export function loadUpdatePreferences(): UpdatePreferences {
    try {
        const path = file();
        if (existsSync(path))
            return updatePreferences(JSON.parse(readBounded(path, 4096).toString('utf8')));
    } catch {
        // Unreadable settings must never opt the user into background Internet access.
    }
    return updatePreferences();
}

export function saveUpdatePreferences(prefs: UpdatePreferences) {
    writeAtomic(file(), JSON.stringify(updatePreferences(prefs)));
}
