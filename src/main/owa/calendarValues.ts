import { type ResponseType } from '../../shared/types';
// ---------- Dates ----------

export function parseOwaDate(s: string | undefined | null, timezoneId?: string): Date | null {
    if (!s) return null;
    const ms = /^\/Date\((-?\d+)/.exec(s);
    // A number outside the range a Date can hold ("/Date(99999999999999999)/") makes an Invalid Date,
    // whose toISOString() throws: one such item would otherwise fail the whole calendar answer.
    if (ms) {
        const d = new Date(Number(ms[1]));
        return Number.isNaN(d.getTime()) ? null : d;
    }
    // With an offset or Z: an absolute instant.
    if (/(?:Z|[+-]\d{2}:?\d{2})$/.test(s)) {
        const d = new Date(s);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    // No offset: wall-clock time in the requested zone, including the UTC read fallback.
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(s);
    if (!m) return null;
    if (timezoneId === 'UTC') {
        const utc = new Date(`${s}Z`);
        return Number.isNaN(utc.getTime()) ? null : utc;
    }
    const local = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
    return Number.isNaN(local.getTime()) ? null : local;
}

// ---------- Calendar items ----------

export function mapResponseType(raw: unknown, isOrganizer: boolean): ResponseType {
    if (isOrganizer) return 'organizer';
    switch (raw) {
        case 'Accept':
            return 'accepted';
        case 'Tentative':
            return 'tentative';
        case 'Decline':
            return 'declined';
        case 'Organizer':
            return 'organizer';
        default:
            return 'notResponded';
    }
}
