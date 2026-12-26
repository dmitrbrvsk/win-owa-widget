import { existsSync, rmdirSync, rmSync } from 'node:fs';
import nodePath from 'node:path';

import { accountOwner } from '../shared/account-owner';
import { type AppSettings } from '../shared/types';

import { removeMigratedAccountData } from './account-migration';
import {
    accountFolder,
    discardLegacyArtifact,
    MIGRATED_ACCOUNT_ID,
    removeAccountPasswordFiles,
    removeAccountPrivateFiles,
    type SavedAccount,
} from './account-profiles';
import { log } from './log';
import { removeMeetingExtras } from './meeting-extras-store';
import { removeRecent } from './recent-storage';
import { removeReminderState } from './reminder-storage';
import { saveSettings } from './store';
import { removeTemplates } from './template-storage';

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
