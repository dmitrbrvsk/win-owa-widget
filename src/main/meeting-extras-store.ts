import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import nodePath from 'node:path';

import {
    decorateMeeting,
    DEFAULT_PREFERENCES,
    EMPTY_MEETING,
    type ExtraHistory,
    type ExtraPreferences,
    type ExtrasStorageStatus,
    type MeetingExtras,
    mergeExtraPreferences,
    mergeMeetingExtras,
    parseHistory,
    parseMeetingExtras,
    parsePreferences,
} from '../shared/meeting-extras';
import { type CalendarEvent } from '../shared/types';

import { decrypt, encrypt, profileDir, readBounded, writeAtomic } from './profile-storage';

const MAX_BYTES = 16 * 1024 * 1024;
const MAX_MEETINGS = 4000;

interface Loaded {
    data: Data;
    bytes: number;
    recovered: boolean;
}

function hasExtras(extras: MeetingExtras) {
    return (
        !!extras.trackReplies ||
        extras.favorite ||
        extras.important ||
        !!extras.category ||
        extras.color !== EMPTY_MEETING.color ||
        extras.tasks.length > 0 ||
        (extras.links?.length ?? 0) > 0
    );
}

interface Data {
    version: 1;
    preferences: ExtraPreferences;
    meetings: Array<[string, MeetingExtras]>;
    colleagueNotes?: Record<string, string>;
    history: ExtraHistory[];
}
function filteredNotes(raw: unknown, preferences: ExtraPreferences) {
    if (raw === undefined) return;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid notes');
    const notes: Record<string, string> = {};
    for (const { email } of preferences.colleagues ?? []) {
        const value = (raw as Record<string, unknown>)[email];
        if (value === undefined || value === '') continue;
        if (typeof value !== 'string' || value.length > 2000) throw new Error('Invalid note');
        notes[email] = value;
    }
    return notes;
}

function parseData(raw: unknown): Data {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid meeting file');
    const data = raw as Record<string, unknown>;
    if (
        data.version !== 1 ||
        !Array.isArray(data.meetings) ||
        data.meetings.length > MAX_MEETINGS ||
        !Array.isArray(data.history) ||
        data.history.length > 200
    )
        throw new Error('Invalid meeting file');
    const meetings: Data['meetings'] = data.meetings.map((entry: unknown) => {
        if (
            !Array.isArray(entry) ||
            entry.length !== 2 ||
            typeof entry[0] !== 'string' ||
            !entry[0] ||
            entry[0].length > 2048
        )
            throw new Error('Invalid meeting id');
        return [entry[0], parseMeetingExtras(entry[1])];
    });
    if (new Set(meetings.map(([id]) => id)).size !== meetings.length)
        throw new Error('Duplicate meeting');
    const preferences = parsePreferences(data.preferences);
    return {
        version: 1,
        preferences,
        colleagueNotes: filteredNotes(data.colleagueNotes, preferences),
        meetings: meetings.filter(([, extras]) => hasExtras(extras)),
        history: data.history.map(parseHistory),
    };
}
function extrasPath(owner: string) {
    return nodePath.join(
        profileDir(),
        `extras-${createHash('sha256').update(owner).digest('hex')}.bin`,
    );
}

export function removeMeetingExtras(owner: string) {
    const path = extrasPath(owner);
    for (const suffix of ['', '.tmp', '.bak', '.bak.tmp']) rmSync(path + suffix, { force: true });
    const dir = nodePath.dirname(path);
    const recoveryPrefix = `${nodePath.basename(path)}.corrupt-`;
    for (const file of readdirSync(dir)) {
        if (file.startsWith(recoveryPrefix)) rmSync(nodePath.join(dir, file), { force: true });
    }
}
function readData(path: string, recovered = false): Loaded {
    const buffer = readBounded(path, MAX_BYTES);
    const raw = decrypt(buffer);
    if (raw === null) throw new Error('Cannot decrypt local meeting data');
    return { data: parseData(JSON.parse(raw)), bytes: buffer.length, recovered };
}

export class MeetingExtrasStore {
    private cache = new Map<string, Loaded>();
    revision = 0;
    constructor(private readonly demo: boolean) {}

    forget(owner: string) {
        if (this.cache.delete(owner)) this.revision += 1;
    }
    private load(owner: string): Loaded {
        const cached = this.cache.get(owner);
        if (cached) return cached;
        let loaded: Loaded = {
            data: { version: 1, preferences: DEFAULT_PREFERENCES, meetings: [], history: [] },
            bytes: 0,
            recovered: false,
        };
        if (!this.demo) {
            const path = extrasPath(owner);
            try {
                if (existsSync(path)) loaded = readData(path);
                else if (existsSync(`${path}.bak`)) loaded = readData(`${path}.bak`, true);
            } catch {
                try {
                    loaded = readData(`${path}.bak`, true);
                } catch {
                    throw new Error(
                        'Не удалось открыть локальные данные встреч или их резервную копию',
                    );
                }
            }
        }
        this.cache.set(owner, loaded);
        return loaded;
    }

    storageStatus(owner: string): ExtrasStorageStatus {
        try {
            const { data, bytes, recovered } = this.load(owner);
            return {
                nearLimit: data.meetings.length >= MAX_MEETINGS * 0.9 || bytes >= MAX_BYTES * 0.9,
                recovery: recovered ? 'restored' : undefined,
            };
        } catch {
            return { recovery: 'unavailable' };
        }
    }

    private save(owner: string, next: Data, project = true) {
        const data = parseData(next);
        const previous = this.load(owner);
        let bytes = 0;
        if (!this.demo) {
            const encrypted = encrypt(JSON.stringify(data));
            if (!encrypted) throw new Error('Шифрование локальных данных недоступно');
            if (encrypted.length > MAX_BYTES)
                throw new Error(
                    'Хранилище данных встреч заполнено. Уберите ненужные данные из карточек встреч',
                );
            bytes = encrypted.length;
            const path = extrasPath(owner);
            if (previous.recovered) {
                // Keep the damaged file for manual recovery, if it still exists.
                if (existsSync(path)) renameSync(path, `${path}.corrupt-${randomUUID()}`);
            } else if (previous.bytes > 0) {
                const backup = encrypt(JSON.stringify(previous.data));
                if (!backup || backup.length > MAX_BYTES)
                    throw new Error('Не удалось создать резервную копию данных встреч');
                writeAtomic(`${path}.bak`, backup);
            }
            writeAtomic(path, encrypted);
        }
        this.cache.set(owner, { data, bytes, recovered: false });
        if (project) this.revision += 1;
    }

    preferences(owner: string) {
        try {
            return this.load(owner).data.preferences;
        } catch {
            return DEFAULT_PREFERENCES;
        }
    }
    get(owner: string, id: string) {
        return this.load(owner).data.meetings.find(([key]) => key === id)?.[1] ?? EMPTY_MEETING;
    }
    update(owner: string, id: string, raw: unknown, base: unknown) {
        const { data } = this.load(owner);
        const current = this.get(owner, id);
        const saved = mergeMeetingExtras(current, base, raw);
        if (JSON.stringify(current) === JSON.stringify(saved)) return saved;
        const meetings = data.meetings.filter(([key]) => key !== id);
        if (hasExtras(saved)) meetings.push([id, saved]);
        if (meetings.length > MAX_MEETINGS)
            throw new Error(
                'Слишком много записей о встречах. Уберите ненужные данные из карточек встреч',
            );
        this.save(owner, { ...data, meetings });
        return saved;
    }
    colleagueNote(owner: string, email: string) {
        return this.load(owner).data.colleagueNotes?.[email] ?? '';
    }

    saveColleagueNote(owner: string, email: string, base: string, note: string) {
        const { data } = this.load(owner);
        if (
            !data.preferences.colleagues?.some((p) => p.email === email) ||
            typeof note !== 'string' ||
            note.length > 2000
        )
            throw new Error('Invalid favorite or note');
        if (this.colleagueNote(owner, email) !== base)
            throw new Error('Заметка изменилась / Note changed');
        this.save(
            owner,
            { ...data, colleagueNotes: { ...data.colleagueNotes, [email]: note } },
            false,
        );
        return note;
    }

    setPreferences(owner: string, raw: unknown) {
        const { data } = this.load(owner);
        this.save(owner, { ...data, preferences: mergeExtraPreferences(data.preferences, raw) });
    }
    decorate(
        owner: string,
        events: CalendarEvent[],
        sourceId: (event: CalendarEvent) => string = (event) => event.id,
    ) {
        try {
            const map = new Map(this.load(owner).data.meetings);
            return events.map((e) => decorateMeeting(e, map.get(sourceId(e))));
        } catch {
            return events;
        }
    }
    history(owner: string) {
        return this.load(owner).data.history;
    }
    reminderKeys(owner: string) {
        const prefix = 'reminder|';
        try {
            const reminders = this.history(owner).filter(
                (h) => h.kind === 'reminder' && h.key.startsWith(prefix),
            );
            return new Set(reminders.map((h) => h.key.slice(prefix.length)));
        } catch {
            return new Set<string>();
        }
    }

    record(owner: string, entries: ExtraHistory[]) {
        try {
            const { data } = this.load(owner);
            const existing = new Map(data.history.map((h) => [h.key, h]));
            const fresh = new Map<string, ExtraHistory>();
            for (const entry of entries) {
                const previous = existing.get(entry.key);
                if (!previous || (entry.displayConfirmed && !previous.displayConfirmed))
                    fresh.set(entry.key, entry);
            }
            if (fresh.size) {
                const history = data.history.filter((h) => !fresh.has(h.key));
                this.save(
                    owner,
                    { ...data, history: [...fresh.values(), ...history].slice(0, 200) },
                    false,
                );
            }
        } catch {
            /* A failed local write must not prevent a reminder. */
        }
    }
}
