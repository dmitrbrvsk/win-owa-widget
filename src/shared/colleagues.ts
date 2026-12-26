import { MAX_PEOPLE } from './availability-slots';
import { isEmail, normalizeEmail } from './email';
import { safeUrl } from './meeting-url';
import { oneLine } from './text';

function string(value: unknown, max: number) {
    if (typeof value !== 'string' || value.length > max) throw new Error('Invalid colleague field');
    return value;
}

export interface Colleague {
    email: string;
    name?: string;
    room?: string;
}

export function assertSavedRoom(
    list: readonly Colleague[] | undefined,
    email: string,
    url: string,
) {
    if (!url || !list?.some((p) => p.email === email && p.room === url))
        throw new Error('Room not saved');
}

export function personalRoom(value: string) {
    const safe = /^https:\/\//i.test(value.trim()) ? safeUrl(value) : null;
    return safe && safe.length <= 2048 ? safe : null;
}

export function parseColleagues(raw: unknown): Colleague[] {
    if (!Array.isArray(raw) || raw.length > MAX_PEOPLE) throw new Error('Invalid favorites');
    const seen = new Set<string>();
    return raw.map((entry: unknown) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry))
            throw new Error('Invalid colleague');
        const item = entry as Record<string, unknown>;
        const email = normalizeEmail(string(item.email, 320));
        if (!isEmail(email) || seen.has(email)) throw new Error('Invalid or duplicate email');
        seen.add(email);
        const name = item.name === undefined ? '' : oneLine(string(item.name, 160), 160);
        const room = item.room === undefined ? undefined : personalRoom(string(item.room, 2048));
        if (room === null) throw new Error('Invalid HTTPS room');
        return { email, ...(name ? { name } : {}), ...(room ? { room } : {}) };
    });
}
