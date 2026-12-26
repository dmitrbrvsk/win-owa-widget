import { type Recurrence, type RecurrenceEnd, type RecurrenceKind } from './types';
import { fail, isObj, oneOf } from './validation-fields';

const ISO_INSTANT =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * An ISO 8601 date-time WITH a zone ("Z" or an offset) as epoch milliseconds, or null. A time with no
 * zone is refused (it would mean different instants on different machines), and so is a date that does
 * not exist: `Date.parse` rolls "February 31" over to March, this does not.
 */
export function parseIsoInstant(v: unknown): number | null {
    if (typeof v !== 'string' || v.length > 40) return null;
    const m = ISO_INSTANT.exec(v);
    if (!m) return null;
    const [year, month, day, hour, minute, second] = [
        m[1],
        m[2],
        m[3],
        m[4],
        m[5],
        m[6] ?? '0',
    ].map(Number);
    if (year < 1970 || year > 2200 || hour > 23 || minute > 59 || second > 59) return null;
    const ms = Date.UTC(
        year,
        month - 1,
        day,
        hour,
        minute,
        second,
        Number(`${m[7] ?? ''}00`.slice(0, 3)),
    );
    const check = new Date(ms);
    if (
        check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day
    )
        return null;
    if (m[8] === 'Z') return ms;
    const offHours = Number(m[8].slice(1, 3));
    const offMinutes = Number(m[8].slice(4, 6));
    if (offHours > 23 || offMinutes > 59) return null;
    return ms - (m[8][0] === '-' ? -1 : 1) * (offHours * 60 + offMinutes) * 60_000;
}

export const RECURRENCE_KINDS: readonly RecurrenceKind[] = [
    'none',
    'daily',
    'weekdays',
    'weekly',
    'biweekly',
];

/** A series longer than this is a mistake or an attack: every occurrence is an invitation in someone's mailbox. */
export const MAX_OCCURRENCES = 100;

const MAX_SERIES_END_MS = 731 * 24 * 3_600_000;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * How the meeting repeats, as the window sent it. A repeating meeting always has an end — a count or
 * a date — because that is what the person is shown before invitations go out, and what bounds how
 * many of them there can be.
 */
export function parseRecurrence(v: unknown, startMs: number, now: Date = new Date()): Recurrence {
    if (v === undefined || v === null) return { kind: 'none' };
    if (!isObj(v)) return fail('Недопустимая повторяемость встречи');
    const kind = oneOf(v.kind, RECURRENCE_KINDS, 'none');
    if (kind === 'none') return { kind: 'none' };
    const raw = isObj(v.end) ? v.end : undefined;
    if (!raw) return fail('У повторяющейся встречи должно быть окончание');
    let end: RecurrenceEnd;
    if (raw.kind === 'count') {
        const n =
            typeof raw.count === 'number' && Number.isInteger(raw.count)
                ? raw.count
                : fail('Число повторений: нужно целое число');
        if (n < 1 || n > MAX_OCCURRENCES) fail(`Число повторений: от 1 до ${MAX_OCCURRENCES}`);
        end = { kind: 'count', count: n };
    } else if (raw.kind === 'until') {
        const date = typeof raw.date === 'string' ? raw.date.trim() : '';
        const m = ISO_DATE.exec(date);
        if (!m) return fail('Дата окончания: недопустимое значение');
        // Noon of that local day: a date is a day, and midnight could fall on the day before in another zone.
        const until = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime();
        if (Number.isNaN(until)) return fail('Дата окончания: недопустимое значение');
        const dayEnd = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).getTime();
        if (dayEnd <= startMs) fail('Повторения заканчиваются раньше, чем встреча начинается');
        if (until - now.getTime() > MAX_SERIES_END_MS)
            fail('Повторения не могут идти дальше двух лет от сегодняшнего дня');
        end = { kind: 'until', date };
    } else {
        return fail('Недопустимое окончание повторений');
    }
    return { kind, end };
}
