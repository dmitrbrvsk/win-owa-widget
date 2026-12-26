import { randomUUID } from 'node:crypto';

import { accountOwner } from '../shared/account-owner';
import { ACCOUNT_COLORS, accountDraft } from '../shared/accounts';
import { type AppSettings, type SyncState } from '../shared/types';

import {
    type AccountProfiles,
    MIGRATED_ACCOUNT_ID,
    removeAccountPrivateFiles,
    type SavedAccount,
} from './account-profiles';
import { removeProfileFiles } from './account-removal';
import { type CalendarService } from './calendar-service';
import { log } from './log';

export function prepareAccount(profiles: AccountProfiles, raw: unknown) {
    const draft = accountDraft(raw);
    const owner = accountOwner(draft.settings);
    if (
        [...profiles.accounts, ...profiles.deleting].some(
            (entry) => accountOwner(entry.settings) === owner,
        )
    )
        throw new Error('Этот аккаунт уже добавлен или ещё удаляется');
    const id = randomUUID();
    const used = new Set(profiles.accounts.map((profile) => profile.color));
    const profile: SavedAccount = {
        id,
        label: draft.label,
        color:
            draft.color ??
            ACCOUNT_COLORS.find((color) => !used.has(color)) ??
            ACCOUNT_COLORS[profiles.accounts.length % ACCOUNT_COLORS.length],
        visible: true,
        settings: draft.settings,
    };
    return { profile, password: draft.password };
}

export function finishRemovals(
    initial: AccountProfiles,
    shared: AppSettings,
    commit: (value: AccountProfiles) => void,
) {
    let profiles = initial;
    let done = true;
    for (const profile of profiles.deleting) {
        try {
            removeProfileFiles(profile, shared);
            const next = {
                ...profiles,
                legacyPending: profile.id === MIGRATED_ACCOUNT_ID ? false : profiles.legacyPending,
                deleting: profiles.deleting.filter((entry) => entry !== profile),
            };
            commit(next);
            profiles = next;
        } catch {
            done = false;
            log.warn('accounts: pending account data cleanup');
        }
    }
    return done;
}

export function validateConnection(
    profiles: AccountProfiles,
    current: SavedAccount,
    settings: AppSettings['account'],
) {
    const { id } = current;
    const owner = accountOwner(settings);
    if (owner === accountOwner(current.settings)) return;
    if (profiles.legacyPending && id === MIGRATED_ACCOUNT_ID)
        throw new Error('Завершите перенос данных при перезапуске виджета перед сменой аккаунта');
    if (
        [...profiles.accounts, ...profiles.deleting].some(
            (entry) => entry.id !== id && accountOwner(entry.settings) === owner,
        )
    )
        throw new Error('Этот аккаунт уже добавлен или ещё удаляется');
}

export function aggregateSync(
    runtimes: ReadonlyMap<string, CalendarService>,
    primary: CalendarService,
    primaryId?: string,
): { sync: SyncState; accountId?: string } {
    const calendars = [...runtimes];
    const cacheWriteFailed =
        calendars.some(([, calendar]) => calendar.sync.cacheWriteFailed) || undefined;
    const error = calendars.find(([, calendar]) => calendar.sync.phase === 'error');
    if (error) return { sync: { ...error[1].sync, cacheWriteFailed }, accountId: error[0] };
    if (calendars.some(([, calendar]) => calendar.sync.phase === 'syncing'))
        return { sync: { phase: 'syncing', cacheWriteFailed } };
    return { sync: { ...primary.sync, cacheWriteFailed }, accountId: primaryId };
}

// Keep the persisted flag name for profiles written before the outbox existed.
export function cleanConference(profile: SavedAccount, save: (next: SavedAccount) => void) {
    const { id } = profile;
    if (!profile.conferenceCleanupPending) return true;
    try {
        removeAccountPrivateFiles(id);
        save({ ...profile, conferenceCleanupPending: undefined });
        return true;
    } catch {
        log.warn('accounts: conference and outbox cleanup pending until retry or restart');
        return false;
    }
}
