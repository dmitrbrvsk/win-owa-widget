import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { MeetingExtrasStore } from '../src/main/meeting-extras-store';
import { DEFAULT_PREFERENCES, EMPTY_MEETING } from '../src/shared/meeting-extras';

const OWNER = 'calendar-owner';
const FAVORITE = { ...EMPTY_MEETING, favorite: true };
const WARNING_BYTES = Math.ceil(16 * 1024 * 1024 * 0.9);
const profile = vi.hoisted(() => ({ path: '' }));

vi.mock('electron', () => ({
    app: { getPath: () => profile.path, isPackaged: true },
    safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (text: string) => Buffer.from(text),
        decryptString: (bytes: Buffer) => bytes.toString('utf8'),
    },
}));

beforeEach(() => {
    profile.path = mkdtempSync(nodePath.join(tmpdir(), 'owa-extras-capacity-'));
});
afterEach(() => rmSync(profile.path, { recursive: true, force: true }));

function seedProfile(count: number, fileBytes?: number) {
    const text = JSON.stringify({
        version: 1,
        preferences: DEFAULT_PREFERENCES,
        meetings: Array.from({ length: count }, (_, index) => [String(index), FAVORITE]),
        history: [],
    });
    const ownerHash = createHash('sha256').update(OWNER).digest('hex');
    const file = nodePath.join(profile.path, `extras-${ownerHash}.bin`);
    // JSON permits trailing whitespace, so the file can hit the byte boundary with zero meetings.
    writeFileSync(file, fileBytes === undefined ? text : text.padEnd(fileBytes, ' '));
}

it('warns at 3600 saved meetings and clears the warning when the count falls to 3599', () => {
    seedProfile(3599);
    const store = new MeetingExtrasStore(false);
    expect(store.storageStatus(OWNER).nearLimit).toBe(false);

    store.update(OWNER, 'new', FAVORITE, EMPTY_MEETING);
    expect(store.storageStatus(OWNER).nearLimit).toBe(true);

    store.update(OWNER, 'new', EMPTY_MEETING, FAVORITE);
    expect(store.storageStatus(OWNER).nearLimit).toBe(false);
});

it.each([
    { size: WARNING_BYTES - 1, nearLimit: false },
    { size: WARNING_BYTES, nearLimit: true },
])('reports nearLimit=$nearLimit for a $size-byte file', ({ size, nearLimit }) => {
    seedProfile(0, size);

    expect(new MeetingExtrasStore(false).storageStatus(OWNER).nearLimit).toBe(nearLimit);
});

it('keeps existing metadata editable when the 4000-meeting capacity is reached', () => {
    seedProfile(4000);
    const store = new MeetingExtrasStore(false);
    expect(() => store.update(OWNER, 'new', FAVORITE, EMPTY_MEETING)).toThrow(
        'Слишком много записей о встречах',
    );

    const edited = { ...FAVORITE, important: true };
    expect(store.update(OWNER, '0', edited, FAVORITE)).toEqual(edited);
    const reopened = new MeetingExtrasStore(false);
    expect(reopened.get(OWNER, '0')).toEqual(edited);
    expect(reopened.get(OWNER, '3999')).toEqual(FAVORITE);
    expect(reopened.get(OWNER, 'new')).toEqual(EMPTY_MEETING);
});
