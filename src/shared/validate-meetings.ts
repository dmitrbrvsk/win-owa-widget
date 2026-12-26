import { agendaText, validateAgenda } from './agenda';
import { dedupeEmails, emailKey, isEmail } from './email';
import { allDayLength, parseMeetingOptions } from './meeting-options';
import { clean, oneLine } from './text';
import { type CreateMeetingInput, type CreateMeetingPrefill, type EditMeetingInput } from './types';
import { parseIsoInstant, parseRecurrence } from './validate-recurrence';
import { fail, isObj, parseId } from './validation-fields';

// ---------- Create a meeting ----------
// Whatever the "Create meeting" window sends is rebuilt here, field by field, before the person is
// asked to confirm and before anything is sent. A page that is not our own code gets nothing through
// that these rules refuse: the limits below also bound what one mistaken or hostile call can send.

export const MAX_MEETING_ATTENDEES = 100;

export const MAX_MEETING_TITLE = 500;

export const MAX_MEETING_LOCATION = 500;

export const MAX_MEETING_BODY = 20_000;

const BODY_TOO_LONG = `Описание: не длиннее ${MAX_MEETING_BODY} символов`;

/** A meeting longer than a week, or one more than two years from now, is a typo or an attack, not a plan. */
const MAX_MEETING_LENGTH_MS = 7 * 24 * 3_600_000;

const MAX_START_DISTANCE_MS = 731 * 24 * 3_600_000;

/** What a prefill from another window may span: the form shows one date, and the end may fall on the next day. */
const MAX_PREFILL_LENGTH_MS = 24 * 3_600_000;

/** An array longer than this is refused before any element is looked at. */
const MAX_RAW_ADDRESSES = 400;

/** One line of text: hidden characters and line breaks go, the length is refused rather than silently cut. */
function lineField(v: unknown, max: number, what: string, required: boolean): string {
    if (v === undefined || v === null) return required ? fail(`${what}: не указано`) : '';
    if (typeof v !== 'string' || v.length > max * 8) return fail(`${what}: недопустимое значение`);
    const t = oneLine(v, max + 1);
    if (t.length > max) fail(`${what}: не длиннее ${max} символов`);
    if (required && !t) fail(`${what}: не указано`);
    return t;
}

/** An untouched description may be longer than the form accepts; the main process checks a changed one. */
const MAX_EXISTING_BODY = 100_000;

function bodyField(v: unknown, max = MAX_MEETING_BODY): string {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string' || v.length > max * 4) return fail('Описание: недопустимое значение');
    const t = clean(v.replaceAll(/\r\n?/g, '\n'), max * 2).trim();
    if (t.length > max) fail(BODY_TOO_LONG);
    return t;
}

/** Rejects a description that was changed and is over the limit of the form. */
export function assertBodyLength(body: string): void {
    if (body.length > MAX_MEETING_BODY) fail(BODY_TOO_LONG);
}

function addressesField(v: unknown, max: number, what: string): string[] {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > Math.max(max, MAX_RAW_ADDRESSES))
        return fail(`${what}: слишком много адресов (не больше ${MAX_MEETING_ATTENDEES})`);
    return v.map((x) => {
        const e = typeof x === 'string' ? x.trim() : '';
        return isEmail(e)
            ? e
            : fail(`${what}: некорректный адрес «${oneLine(typeof x === 'string' ? x : '?', 60)}»`);
    });
}

export function parseMeetingRange(from: unknown, to: unknown, allDay = false, now = new Date()) {
    const start = parseIsoInstant(from);
    const end = parseIsoInstant(to);
    if (start === null || end === null) return fail('Недопустимые дата или время встречи');
    if (end <= start) fail('Встреча должна заканчиваться позже, чем начинается');
    if (allDay) {
        const midnight = (ms: number) => {
            const d = new Date(ms);
            return (
                d.getHours() === 0 &&
                d.getMinutes() === 0 &&
                d.getSeconds() === 0 &&
                d.getMilliseconds() === 0
            );
        };
        if (!midnight(start) || !midnight(end))
            fail('Событие на весь день должно начинаться и заканчиваться в полночь');
        if (allDayLength(start, end) > 366) fail('Событие на весь день не может быть длиннее года');
    } else if (end - start > MAX_MEETING_LENGTH_MS) fail('Встреча не может быть длиннее 7 суток');
    if (Math.abs(start - now.getTime()) > MAX_START_DISTANCE_MS)
        fail('Дата встречи должна быть не дальше двух лет от сегодняшней');

    return { start, end };
}

/**
 * Normalize text and recipients and validate the event range before confirmation.
 * Time-only changes use parseMeetingRange without reprocessing Exchange content.
 */
export function parseCreateMeeting(
    raw: unknown,
    now: Date = new Date(),
    maxBody = MAX_MEETING_BODY,
): CreateMeetingInput {
    if (!isObj(raw)) return fail('Недопустимые данные встречи');
    const title = lineField(raw.title, MAX_MEETING_TITLE, 'Тема', true);
    const location = lineField(raw.location, MAX_MEETING_LOCATION, 'Место', false);
    const agenda = raw.agenda === undefined ? undefined : validateAgenda(raw.agenda);
    const body = bodyField(
        agenda ? agendaText(agenda) : raw.body,
        agenda ? MAX_MEETING_BODY : maxBody,
    );

    const required = dedupeEmails(
        addressesField(raw.requiredAttendees, MAX_MEETING_ATTENDEES, 'Обязательные'),
    );
    const requiredKeys = new Set(required.map(emailKey));
    // Someone listed as both is a required attendee.
    const optional = dedupeEmails(
        addressesField(raw.optionalAttendees, MAX_MEETING_ATTENDEES, 'Необязательные'),
    ).filter((e) => !requiredKeys.has(emailKey(e)));
    if (required.length + optional.length > MAX_MEETING_ATTENDEES)
        fail(`Слишком много получателей: не больше ${MAX_MEETING_ATTENDEES}`);

    const options = parseMeetingOptions(raw);
    const { start, end } = parseMeetingRange(raw.start, raw.end, options.isAllDay, now);

    return {
        title,
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
        requiredAttendees: required,
        optionalAttendees: optional,
        location,
        body,
        ...(agenda && body ? { agenda } : {}),
        recurrence: parseRecurrence(raw.recurrence, start, now),
        ...options,
    };
}

/**
 * A change to a meeting that already exists. The id is checked the way every other meeting id is; what
 * the meeting looked like BEFORE is not taken from the window — the main process looks that up itself,
 * so a window cannot describe a change that was never made.
 */
export function parseEditMeeting(raw: unknown, now: Date = new Date()): EditMeetingInput {
    if (!isObj(raw)) return fail('Недопустимые данные встречи');
    return { id: parseId(raw.id), ...parseCreateMeeting(raw, now, MAX_EXISTING_BODY) };
}

/**
 * What another window may ask the form to start with: ISO instants, up to 100 valid addresses, a title.
 * Strict: a wrong value is an error for the caller (a bug to fix), not something quietly dropped.
 * `undefined` / `null` is an empty prefill.
 */
export function parseCreatePrefill(raw: unknown): CreateMeetingPrefill {
    if (raw === undefined || raw === null) return {};
    if (!isObj(raw)) return fail('Недопустимые данные для новой встречи');
    const out: CreateMeetingPrefill = { ...parseMeetingOptions(raw) };
    if (raw.repeat === 'weekdays' && raw.editId === undefined && !out.isAllDay)
        out.repeat = 'weekdays';
    if (raw.title !== undefined) out.title = lineField(raw.title, MAX_MEETING_TITLE, 'Тема', false);
    if (raw.location !== undefined)
        out.location = lineField(raw.location, MAX_MEETING_LOCATION, 'Место', false);
    if (raw.body !== undefined) out.body = bodyField(raw.body);
    if (raw.bodyTruncated === true) out.bodyTruncated = true;
    if (raw.editId !== undefined) out.editId = parseId(raw.editId);
    if (raw.editRecurring !== undefined) out.editRecurring = raw.editRecurring === true;
    for (const [key, what] of [
        ['attendees', 'Участники'],
        ['optional', 'Необязательные'],
    ] as const) {
        const v = raw[key];
        if (v === undefined) continue;
        if (Array.isArray(v) && v.length > MAX_MEETING_ATTENDEES)
            fail(`Слишком много адресов: не больше ${MAX_MEETING_ATTENDEES}`);
        out[key] = dedupeEmails(addressesField(v, MAX_MEETING_ATTENDEES, what));
    }
    applyPrefillTimes(raw, out);
    return out;
}

function applyPrefillTimes(raw: Record<string, unknown>, out: CreateMeetingPrefill) {
    let start: number | undefined;
    let end: number | undefined;
    if (raw.start !== undefined)
        start = parseIsoInstant(raw.start) ?? fail('Недопустимое время начала');
    if (raw.end !== undefined)
        end = parseIsoInstant(raw.end) ?? fail('Недопустимое время окончания');
    if (start !== undefined && end !== undefined) {
        if (end <= start) fail('Встреча должна заканчиваться позже, чем начинается');
        if (out.isAllDay ? end - start > 367 * 86_400_000 : end - start >= MAX_PREFILL_LENGTH_MS)
            fail('Недопустимая длительность встречи');
    }
    if (start !== undefined) out.start = new Date(start).toISOString();
    if (end !== undefined) out.end = new Date(end).toISOString();
}
