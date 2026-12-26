import { MAX_PEOPLE, MAX_RANGE_DAYS } from './availability';
import { isEmail, normalizeEmail } from './email';
import { MAX_STATS_DAYS } from './stats';
import { type AvailabilityRequest, type StatsRequest } from './types';
import { isObj } from './validation-fields';

// ---------- Free time search ----------

/** An instant with an explicit zone ("…Z" or "…+03:00"), the way `Date#toISOString` writes it. */
const ISO_INSTANT_LOOSE =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** A window further than this from today is not something the screen can ask for. */
const MAX_DISTANCE_DAYS = 3 * 366;

function instant(v: unknown, what: string): number {
    if (typeof v !== 'string' || v.length > 40 || !ISO_INSTANT_LOOSE.test(v))
        throw new Error(`Недопустимая дата (${what})`);
    const t = Date.parse(v);
    if (Number.isNaN(t)) throw new TypeError(`Недопустимая дата (${what})`);
    return t;
}

/**
 * The request of the free time search, checked before anything leaves for the server: at most 20
 * plain e-mail addresses (a whole list is refused if one is bad, never silently trimmed), a window
 * of at most 14 days with the start before the end, and not further than three years from today.
 */
export function parseAvailabilityRequest(v: unknown, now = new Date()): AvailabilityRequest {
    if (!isObj(v)) throw new Error('Недопустимый запрос');
    const raw = v.emails;
    if (!Array.isArray(raw) || raw.length > MAX_PEOPLE)
        throw new Error(`Можно указать не больше ${MAX_PEOPLE} адресов`);
    const emails: string[] = [];
    for (const e of raw) {
        if (typeof e !== 'string' || !isEmail(e))
            throw new Error('Недопустимый адрес электронной почты');
        const n = normalizeEmail(e);
        if (!emails.includes(n)) emails.push(n);
    }
    const start = instant(v.start, 'начало');
    const end = instant(v.end, 'конец');
    if (!(end > start)) throw new Error('Конец периода раньше начала');
    if (end - start > MAX_RANGE_DAYS * 86_400_000)
        throw new Error(`Период не может быть длиннее ${MAX_RANGE_DAYS} дней`);
    if (Math.abs(start - now.getTime()) > MAX_DISTANCE_DAYS * 86_400_000)
        throw new Error('Период слишком далеко от сегодняшнего дня');
    return { emails, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

// ---------- Meeting statistics ----------

/** Two years, as everywhere else a date from a window is checked against today. */
const MAX_STATS_DISTANCE_DAYS = 731;

/**
 * The period the statistics window asks for, checked before a calendar view is requested: real
 * instants, the start before the end, at most 60 days (one request carries the whole period) and
 * not further than two years from today. Nothing else about the request reaches the server.
 */
export function parseStatsRequest(v: unknown, now = new Date()): StatsRequest {
    if (!isObj(v)) throw new Error('Недопустимый запрос');
    const start = instant(v.start, 'начало');
    const end = instant(v.end, 'конец');
    if (!(end > start)) throw new Error('Конец периода раньше начала');
    if (end - start > MAX_STATS_DAYS * 86_400_000)
        throw new Error(`Период не может быть длиннее ${MAX_STATS_DAYS} дней`);
    if (Math.abs(start - now.getTime()) > MAX_STATS_DISTANCE_DAYS * 86_400_000)
        throw new Error('Период слишком далеко от сегодняшнего дня');
    return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}
