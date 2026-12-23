import { existsSync, rmdirSync, rmSync } from 'node:fs';
import nodePath from 'node:path';

import { accountOwner } from '../shared/accountOwner';
import { type AppSettings } from '../shared/types';

import { removeMigratedAccountData } from './accountMigration';
import {
    accountFolder,
    discardLegacyArtifact,
    MIGRATED_ACCOUNT_ID,
    removeAccountPasswordFiles,
    removeAccountPrivateFiles,
    type SavedAccount,
} from './accountProfiles';
import { log } from './log';
import { removeMeetingExtras } from './meetingExtrasStore';
import { removeRecent } from './recentStorage';
import { removeReminderState } from './reminderStorage';
import { saveSettings } from './store';
import { removeTemplates } from './templateStorage';

export function prunePasswords(profile: SavedAccount, legacyPending?: boolean) {
    try {
        removeAccountPasswordFiles(profile.id, profile);
        if (
            profile.id === MIGRATED_ACCOUNT_ID &&
            profile.passwordFile !== undefined &&
            legacyPending
        )
            discardLegacyArtifact('secret.bin');
    } catch {
        log.warn('accounts: unused password file cleanup will retry on restart');
    }
}

export function removeProfileFiles(profile: SavedAccount, settings: AppSettings) {
    const owner = accountOwner(profile.settings);
    const folder = accountFolder(profile.id);
    removeAccountPasswordFiles(profile.id);
    for (const name of ['cache.bin', 'cache.bin.tmp']) {
        rmSync(nodePath.join(folder, name), { force: true });
    }
    removeAccountPrivateFiles(profile.id);
    if (profile.id === MIGRATED_ACCOUNT_ID) {
        saveSettings(settings);
        discardLegacyArtifact('secret.bin');
        discardLegacyArtifact('cache.bin');
    }
    if (existsSync(folder)) rmdirSync(folder);
    removeMigratedAccountData(owner);
    removeRecent(owner);
    removeMeetingExtras(owner);
    removeTemplates(owner);
    removeReminderState(owner);
}
