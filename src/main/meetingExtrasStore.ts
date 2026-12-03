import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import nodePath from 'node:path';

import {
    decorateMeeting,
    DEFAULT_PREFERENCES,
    EMPTY_MEETING,
    type ExtraHistory,
    type ExtraPreferences,
    type MeetingExtras,
    mergeExtraPreferences,
    mergeMeetingExtras,
    parseHistory,
    parseMeetingExtras,
    parsePreferences,
} from '../shared/meetingExtras';
import { type CalendarEvent } from '../shared/types';

import { decrypt, encrypt, profileDir, readBounded, writeAtomic } from './profileStorage';

const MAX_BYTES = 8 * 1024 * 1024;
interface Data {
    version: 1;
    preferences: ExtraPreferences;
    meetings: Array<[string, MeetingExtras]>;
    history: ExtraHistory[];
}
function parseData(raw: unknown): Data {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid meeting file');
    const data = raw as Record<string, unknown>;
    if (
        data.version !== 1 ||
        !Array.isArray(data.meetings) ||
        data.meetings.length > 1000 ||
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
    return {
        version: 1,
        preferences: parsePreferences(data.preferences),
        meetings,
        history: data.history.map(parseHistory),
    };
}
function extrasPath(owner: string) {
    return nodePath.join(
        profileDir(),
        `extras-${createHash('sha256').update(owner).digest('hex')}.bin`,
    );
}
export class MeetingExtrasStore {
    private cache = new Map<string, Data>();
    revision = 0;
    constructor(private readonly demo: boolean) {}
    private load(owner: string): Data {
        const cached = this.cache.get(owner);
        if (cached) return cached;
        let data: Data = {
            version: 1,
            preferences: DEFAULT_PREFERENCES,
            meetings: [],
            history: [],
        };
        if (!this.demo && existsSync(extrasPath(owner))) {
            const raw = decrypt(readBounded(extrasPath(owner), MAX_BYTES));
            if (!raw) throw new Error('Cannot decrypt local meeting data');
            data = parseData(JSON.parse(raw));
        }
        this.cache.set(owner, data);
        return data;
    }
    private save(owner: string, data: Data, project = true) {
        parseData(data);
        if (!this.demo) {
            const encrypted = encrypt(JSON.stringify(data));
            if (!encrypted || encrypted.length > MAX_BYTES)
                throw new Error('Cannot save local meeting data');
            writeAtomic(extrasPath(owner), encrypted);
        }
        this.cache.set(owner, data);
        if (project) this.revision += 1;
    }
    preferences(owner: string) {
        try {
            return this.load(owner).preferences;
        } catch {
            return DEFAULT_PREFERENCES;
        }
    }
    get(owner: string, id: string) {
        return this.load(owner).meetings.find(([key]) => key === id)?.[1] ?? EMPTY_MEETING;
    }
    update(owner: string, id: string, raw: unknown, base: unknown) {
        const data = this.load(owner);
        const saved = mergeMeetingExtras(this.get(owner, id), base, raw);
        this.save(owner, {
            ...data,
            meetings: [...data.meetings.filter(([key]) => key !== id), [id, saved]],
        });
        return saved;
    }
    setPreferences(owner: string, raw: unknown) {
        const data = this.load(owner);
        this.save(owner, { ...data, preferences: mergeExtraPreferences(data.preferences, raw) });
    }
    decorate(owner: string, events: CalendarEvent[]) {
        try {
            const map = new Map(this.load(owner).meetings);
            return events.map((e) => decorateMeeting(e, map.get(e.id)));
        } catch {
            return events;
        }
    }
    history(owner: string) {
        return this.load(owner).history;
    }
    record(owner: string, entries: ExtraHistory[]) {
        try {
            const data = this.load(owner);
            const keys = new Set(data.history.map((h) => h.key));
            const fresh = entries.filter((h) => !keys.has(h.key));
            if (fresh.length)
                this.save(
                    owner,
                    { ...data, history: [...fresh, ...data.history].slice(0, 200) },
                    false,
                );
        } catch {
            /* A failed local write must not prevent a reminder. */
        }
    }
}
