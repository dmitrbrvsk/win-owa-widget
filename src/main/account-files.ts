import { mkdirSync, rmSync } from 'node:fs';
import nodePath from 'node:path';

import { accountOwner } from '../shared/account-owner';
import { openSecret, sealSecret } from '../shared/secret';
import { type AccountSettings, type CalendarEvent } from '../shared/types';
import { sanitizeEvents } from '../shared/validate';

import { type SavedAccount } from './account-profiles';
import { decrypt, encrypt, profileDir, readBounded, writeAtomic } from './profile-storage';

export const MAX_CACHE_BYTES = 16 * 1024 * 1024;

export const PASSWORD_FILES = ['secret.bin', 'secret-next.bin'] as const;

export type PasswordFile = (typeof PASSWORD_FILES)[number];

export function record(input: unknown): Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        throw new Error('Недопустимые данные аккаунта');
    return input as Record<string, unknown>;
}

export function accountFolder(id: string): string {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id))
        throw new Error('Недопустимый идентификатор аккаунта');
    return nodePath.join(profileDir(), 'accounts', id);
}

function activePasswordFile(profile: SavedAccount) {
    return profile.passwordFile === undefined ? PASSWORD_FILES[0] : profile.passwordFile;
}

/** Both secrets and scheduled mail belong only to the original mailbox. */
export function removeAccountPrivateFiles(id: string) {
    const folder = accountFolder(id);
    for (const name of ['conference.bin', 'conference.bin.tmp', 'outbox.bin', 'outbox.bin.tmp'])
        rmSync(nodePath.join(folder, name), { force: true });
}

export function removeAccountPasswordFiles(id: string, keep?: SavedAccount) {
    const folder = accountFolder(id);
    for (const file of PASSWORD_FILES) {
        const path = nodePath.join(folder, file);
        if (!keep || file !== activePasswordFile(keep)) rmSync(path, { force: true });
        rmSync(`${path}.tmp`, { force: true });
    }
}

export function readAccountPassword(
    profile: SavedAccount,
    settings = profile.settings,
): string | undefined {
    const file = activePasswordFile(profile);
    if (!file || settings.useWindowsAuth) return undefined;
    try {
        const plain = decrypt(
            readBounded(nodePath.join(accountFolder(profile.id), file), 16 * 1024),
        );
        const opened = openSecret(plain ?? '', accountOwner(settings));
        return opened.kind === 'ok' ? opened.password : undefined;
    } catch {
        return undefined;
    }
}

export function writeAccountPassword(
    id: string,
    settings: AccountSettings,
    password: string,
    file: PasswordFile = PASSWORD_FILES[0],
) {
    const encrypted = encrypt(sealSecret(password, accountOwner(settings)));
    if (!encrypted) throw new Error('Шифрование Windows недоступно: пароль не сохранён');
    mkdirSync(accountFolder(id), { recursive: true });
    writeAtomic(nodePath.join(accountFolder(id), file), encrypted);
    return true;
}

export function stageAccountPassword(
    profile: SavedAccount,
    settings: AccountSettings,
    password: string,
) {
    if (!password) return null;
    const file =
        activePasswordFile(profile) === PASSWORD_FILES[0] ? PASSWORD_FILES[1] : PASSWORD_FILES[0];
    writeAccountPassword(profile.id, settings, password, file);
    return file;
}

export function readAccountCache(id: string, owner: string): CalendarEvent[] {
    try {
        const raw = decrypt(
            readBounded(nodePath.join(accountFolder(id), 'cache.bin'), MAX_CACHE_BYTES),
        );
        const value = record(JSON.parse(raw ?? 'null'));
        return value.version === 2 && value.account === owner ? sanitizeEvents(value.events) : [];
    } catch {
        return [];
    }
}

export function writeAccountCache(id: string, owner: string, events: CalendarEvent[]) {
    const encrypted = encrypt(JSON.stringify({ version: 2, account: owner, events }));
    if (!encrypted || encrypted.length > MAX_CACHE_BYTES)
        throw new Error('Не удалось сохранить кэш календаря');
    mkdirSync(accountFolder(id), { recursive: true });
    writeAtomic(nodePath.join(accountFolder(id), 'cache.bin'), encrypted);
}

export function clearAccountCache(id: string) {
    rmSync(nodePath.join(accountFolder(id), 'cache.bin'), { force: true });
}
