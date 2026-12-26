import { createHash } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import nodePath from 'node:path';

import { MAX_CALENDAR_EVENTS } from '../shared/limits';

import { log } from './log';
import { decrypt, encrypt, profileDir, readBounded, writeAtomic } from './profile-storage';
import { type ReminderState } from './reminders';

const MAX_BYTES = 4 * 1024 * 1024;

function reminderPath(owner: string) {
    return nodePath.join(
        profileDir(),
        `reminders-${createHash('sha256').update(owner).digest('hex')}.bin`,
    );
}

export function removeReminderState(owner: string) {
    const path = reminderPath(owner);
    rmSync(path, { force: true });
    rmSync(`${path}.tmp`, { force: true });
}

export function loadReminderState(owner: string): ReminderState {
    const state: ReminderState = new Map();
    try {
        const path = reminderPath(owner);
        if (!existsSync(path)) return state;
        const raw = decrypt(readBounded(path, MAX_BYTES));
        if (!raw) throw new Error('Reminder state unavailable');
        const data: unknown = JSON.parse(raw);
        if (!Array.isArray(data) || data.length > MAX_CALENDAR_EVENTS)
            throw new Error('Invalid reminder state');

        for (const entry of data) {
            if (!Array.isArray(entry)) continue;
            const fields: unknown[] = entry;
            const [key, expiresAt, snoozedUntil] = fields;
            if (
                typeof key !== 'string' ||
                !/^[a-f\d]{64}$/.test(key) ||
                typeof expiresAt !== 'number' ||
                !Number.isSafeInteger(expiresAt)
            )
                continue;
            state.set(key, {
                expiresAt,
                snoozedUntil:
                    typeof snoozedUntil === 'number' &&
                    Number.isSafeInteger(snoozedUntil) &&
                    snoozedUntil < expiresAt
                        ? snoozedUntil
                        : undefined,
            });
        }
    } catch {
        log.warn('reminders: could not read local state');
    }
    return state;
}

export function saveReminderState(owner: string, state: ReminderState) {
    try {
        const buffer = encrypt(
            JSON.stringify(
                [...state].map(([key, { expiresAt, snoozedUntil }]) => [
                    key,
                    expiresAt,
                    snoozedUntil,
                ]),
            ),
        );
        if (!buffer || buffer.length > MAX_BYTES) throw new Error('Reminder state cannot be saved');
        writeAtomic(reminderPath(owner), buffer);
    } catch {
        log.warn('reminders: could not save local state');
    }
}
