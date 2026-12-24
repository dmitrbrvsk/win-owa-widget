import nodePath from 'node:path';

import { releaseVersion } from '../shared/whatsNew';

import { profileDir, readBounded } from './profileStorage';

// Either file ends first-run detection. If the dedicated state could not be
// created, carry the initial version with whichever file gets saved next.
let initialVersion: string | undefined;

export function rememberInitialVersion(version?: string) {
    initialVersion = version;
}

export function profileJson(data: object) {
    return JSON.stringify({ ...data, initialVersion }, null, 2);
}

export function readInitialVersion() {
    for (const name of ['accounts.json', 'settings.json']) {
        try {
            const path = nodePath.join(profileDir(), name);
            const raw = JSON.parse(readBounded(path, 256 * 1024).toString('utf8')) as {
                initialVersion?: unknown;
            };
            if (releaseVersion(raw.initialVersion)) return raw.initialVersion;
        } catch {
            // Legacy profiles can have only one of these files.
        }
    }
}
