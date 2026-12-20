// Input validation for everything that crosses the IPC boundary. The renderer is our own code,
// but it also shows text written by strangers (meeting titles, bodies), so the main process never
// trusts what it receives: values are checked, clamped or dropped here.
import { MAX_PEOPLE, MAX_RANGE_DAYS } from './availability';
import { dedupeEmails, emailKey, isEmail, normalizeEmail } from './email';
import { sanitizeHotkeys } from './hotkeys';
import { MAX_CALENDAR_EVENTS, MAX_REPLY_COMMENT } from './limits';
import { allDayLength, parseMeetingOptions, readShowAs } from './meetingOptions';
import { safeUrl } from './meetingUrl';
import { MAX_SERVER_URL_LENGTH, serverKey } from './serverUrl';
import { MAX_STATS_DAYS } from './stats';
import { clean, oneLine } from './text';
import {
    type AppSettings,
    type AvailabilityRequest,
    type CalendarEvent,
    type CreateMeetingInput,
    type CreateMeetingPrefill,
    type EditMeetingInput,
    type MeetingPlatform,
    type MeetingReplyInput,
    type Recurrence,
    type RecurrenceEnd,
    type RecurrenceKind,
    type ResponseType,
    type RsvpAction,
    type SettingsUpdate,
    type StatsRequest,
} from './types';

const THEMES = ['system', 'light', 'dark'] as const;
const LANGS = ['system', 'ru', 'en'] as const;
const SIZES = ['compact', 'regular', 'large'] as const;
const REMINDER_STYLES = ['auto', 'system', 'window'] as const;
const RSVP: ReadonlySet<RsvpAction> = new Set(['accept', 'tentative', 'decline']);

/** Chromium's certificate fingerprint: "sha256/" + base64 of 32 bytes. */
export const FINGERPRINT_RE = /^sha256\/[A-Za-z0-9+/]{43}=$/;

const MAX_URL = 4096;
const MAX_CLIPBOARD = 64 * 1024;

const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number, fallback = ''): string =>
    typeof v === 'string' ? v.slice(0, max) : fallback;
// A truncated server address could identify a different host or port.
const serverText = (v: unknown) =>
    typeof v === 'string' && v.length <= MAX_SERVER_URL_LENGTH ? v.trim() : '';
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
    list.includes(v as T) ? (v as T) : fallback;
const intIn = (v: unknown, min: number, max: number, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v)
        ? Math.min(max, Math.max(min, Math.round(v)))
        : fallback;

export function isFingerprint(v: unknown): v is string {
    return typeof v === 'string' && FINGERPRINT_RE.test(v);
}

/** Rebuilds settings from untrusted input: unknown keys vanish, numbers are clamped. */
export function sanitizeSettings(raw: unknown, base: AppSettings): AppSettings {
    const r = isObj(raw) ? raw : {};
    const a = isObj(r.account) ? r.account : {};
    return {
        account: {
            serverUrl: serverText(a.serverUrl),
            useWindowsAuth: true, // recomputed by the main process from login + password
            username: text(a.username, 256).trim(),
            // Decided by the main process, never by the renderer.
            hasPassword: base.account.hasPassword,
            trustedCertFingerprint: base.account.trustedCertFingerprint,
            trustedCertHost: base.account.trustedCertHost,
        },
        // A 1 ms or NaN interval would hammer the server and lock the domain account.
        syncIntervalMinutes: intIn(r.syncIntervalMinutes, 1, 24 * 60, base.syncIntervalMinutes),
        reminderMinutes: intIn(r.reminderMinutes, -1, 60, base.reminderMinutes),
        ...workday(r, base),
        notifyChanges: bool(r.notifyChanges, base.notifyChanges),
        reminderStyle: oneOf(r.reminderStyle, REMINDER_STYLES, base.reminderStyle),
        privacyMode: bool(r.privacyMode, base.privacyMode),
        hotkeys: sanitizeHotkeys(r.hotkeys, base.hotkeys),
        showFreeTime: bool(r.showFreeTime, base.showFreeTime),
        welcomeDone: bool(r.welcomeDone, base.welcomeDone),
        launchAtLogin: bool(r.launchAtLogin, base.launchAtLogin),
        theme: oneOf(r.theme, THEMES, base.theme),
        language: oneOf(r.language, LANGS, base.language),
        popupSize: oneOf(r.popupSize, SIZES, base.popupSize),
        showSearchButton: bool(r.showSearchButton, base.showSearchButton),
        showCreateMeetingButton: bool(r.showCreateMeetingButton, base.showCreateMeetingButton),
        showFindTimeButton: bool(r.showFindTimeButton, base.showFindTimeButton),
        showRefreshButton: bool(r.showRefreshButton, base.showRefreshButton),
        showStatsButton: bool(r.showStatsButton, base.showStatsButton),
    };
}

/** The certificate pin as stored on disk: only the main process writes it, so it is read back here, not from the page. */
export function readStoredPin(
    raw: unknown,
): Pick<AppSettings['account'], 'trustedCertFingerprint' | 'trustedCertHost'> {
    const a = isObj(raw) && isObj(raw.account) ? raw.account : {};
    const host = serverText(a.trustedCertHost).toLowerCase();
    // The pin is bound to the exact server origin (`host` or `host:port`), never a bare partial name.
    return isFingerprint(a.trustedCertFingerprint) && host && serverKey(host) === host
        ? { trustedCertFingerprint: a.trustedCertFingerprint, trustedCertHost: host }
        : {};
}

/** Start before end, both on the hour; anything else falls back to the current values. */
function workday(
    r: Record<string, unknown>,
    base: AppSettings,
): Pick<AppSettings, 'workdayStartHour' | 'workdayEndHour'> {
    const start = intIn(r.workdayStartHour, 0, 23, base.workdayStartHour);
    const end = intIn(r.workdayEndHour, 1, 24, base.workdayEndHour);
    return start < end
        ? { workdayStartHour: start, workdayEndHour: end }
        : { workdayStartHour: base.workdayStartHour, workdayEndHour: base.workdayEndHour };
}

export function sanitizeUpdate(raw: unknown, base: AppSettings): SettingsUpdate {
    const r = isObj(raw) ? raw : {};
    const password = typeof r.password === 'string' ? r.password.slice(0, 1024) : undefined;
    return { settings: sanitizeSettings(r.settings, base), password };
}

export function parseRsvpAction(v: unknown): RsvpAction {
    if (!RSVP.has(v as RsvpAction)) throw new Error('Недопустимое действие');
    return v as RsvpAction;
}

export function parseId(v: unknown): string {
    if (typeof v !== 'string' || !v || v.length > 2048)
        throw new Error('Недопустимый идентификатор');
    return v;
}

export function parseUrlArg(v: unknown): string | null {
    return typeof v === 'string' && v.length <= MAX_URL ? v : null;
}

export function parseClipboardText(v: unknown): string {
    if (typeof v !== 'string') throw new TypeError('Нужна строка');
    return v.slice(0, MAX_CLIPBOARD);
}

export function parseMinutes(v: unknown): number {
    return intIn(v, 1, 240, 5);
}

export function parseHeight(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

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

// ---------- The event cache ----------

const RESPONSES: readonly ResponseType[] = [
    'accepted',
    'tentative',
    'declined',
    'organizer',
    'notResponded',
];
const PLATFORMS: readonly MeetingPlatform[] = [
    'teams',
    'zoom',
    'webex',
    'googleMeet',
    'ktalk',
    'generic',
];

const iso = (v: unknown): string | undefined => {
    if (typeof v !== 'string' || v.length > 40) return undefined;
    const t = Date.parse(v);
    return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};
const opt = (v: unknown, max: number): string | undefined =>
    typeof v === 'string' && v ? clean(v, max) : undefined;

function sanitizeEvent(raw: unknown): CalendarEvent | null {
    if (!isObj(raw)) return null;
    const start = iso(raw.start);
    const end = iso(raw.end);
    if (typeof raw.id !== 'string' || !raw.id || typeof raw.title !== 'string' || !start || !end)
        return null;
    const joinUrl =
        typeof raw.joinUrl === 'string' ? (safeUrl(raw.joinUrl) ?? undefined) : undefined;
    return {
        id: raw.id.slice(0, 2048),
        changeKey: opt(raw.changeKey, 512),
        title: clean(raw.title, 500),
        start,
        end,
        isAllDay: raw.isAllDay === true,
        showAs: readShowAs(raw.showAs),
        isPrivate: raw.isPrivate === true,
        seriesId: opt(raw.seriesId, 2048),
        location: opt(raw.location, 500),
        organizer: opt(raw.organizer, 200),
        organizerEmail: isEmail(raw.organizerEmail) ? raw.organizerEmail : undefined,
        bodyPreview: opt(raw.bodyPreview, 600),
        joinUrl,
        platform: joinUrl ? oneOf(raw.platform, PLATFORMS, 'generic') : 'generic',
        isCancelled: raw.isCancelled === true,
        isOrganizer: raw.isOrganizer === true,
        responseType: oneOf(raw.responseType, RESPONSES, 'notResponded'),
        categories: Array.isArray(raw.categories)
            ? raw.categories
                  .filter((c): c is string => typeof c === 'string')
                  .slice(0, 20)
                  .map((c) => clean(c, 100))
            : [],
        isRecurring: raw.isRecurring === true,
    };
}

/** The cache is a file on disk: whatever it holds is rebuilt field by field, and a broken file gives an empty list. */
export function sanitizeEvents(raw: unknown): CalendarEvent[] {
    if (!Array.isArray(raw)) return [];
    const out: CalendarEvent[] = [];
    for (const item of raw.slice(0, MAX_CALENDAR_EVENTS)) {
        const e = sanitizeEvent(item);
        if (e) out.push(e);
    }
    return out;
}

// ---------- Create a meeting ----------
// Whatever the "Create meeting" window sends is rebuilt here, field by field, before the person is
// asked to confirm and before anything is sent. A page that is not our own code gets nothing through
// that these rules refuse: the limits below also bound what one mistaken or hostile call can send.

export const MAX_MEETING_ATTENDEES = 100;
export const MAX_MEETING_TITLE = 500;
export const MAX_MEETING_LOCATION = 500;
export const MAX_MEETING_BODY = 20_000;
/** A meeting longer than a week, or one more than two years from now, is a typo or an attack, not a plan. */
const MAX_MEETING_LENGTH_MS = 7 * 24 * 3_600_000;
const MAX_START_DISTANCE_MS = 731 * 24 * 3_600_000;
/** What a prefill from another window may span: the form shows one date, and the end may fall on the next day. */
const MAX_PREFILL_LENGTH_MS = 24 * 3_600_000;
/** An array longer than this is refused before any element is looked at. */
const MAX_RAW_ADDRESSES = 400;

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

const fail = (message: string): never => {
    throw new Error(message);
};

/** One line of text: hidden characters and line breaks go, the length is refused rather than silently cut. */
function lineField(v: unknown, max: number, what: string, required: boolean): string {
    if (v === undefined || v === null) return required ? fail(`${what}: не указано`) : '';
    if (typeof v !== 'string' || v.length > max * 8) return fail(`${what}: недопустимое значение`);
    const t = oneLine(v, max + 1);
    if (t.length > max) fail(`${what}: не длиннее ${max} символов`);
    if (required && !t) fail(`${what}: не указано`);
    return t;
}

function bodyField(v: unknown): string {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string' || v.length > MAX_MEETING_BODY * 4)
        return fail('Описание: недопустимое значение');
    const t = clean(v.replaceAll(/\r\n?/g, '\n'), MAX_MEETING_BODY * 2).trim();
    if (t.length > MAX_MEETING_BODY) fail(`Описание: не длиннее ${MAX_MEETING_BODY} символов`);
    return t;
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
        if (until < startMs) fail('Повторения заканчиваются раньше, чем встреча начинается');
        if (until - now.getTime() > MAX_SERIES_END_MS)
            fail('Повторения не могут идти дальше двух лет от сегодняшнего дня');
        end = { kind: 'until', date };
    } else {
        return fail('Недопустимое окончание повторений');
    }
    return { kind, end };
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
export function parseCreateMeeting(raw: unknown, now: Date = new Date()): CreateMeetingInput {
    if (!isObj(raw)) return fail('Недопустимые данные встречи');
    const title = lineField(raw.title, MAX_MEETING_TITLE, 'Тема', true);
    const location = lineField(raw.location, MAX_MEETING_LOCATION, 'Место', false);
    const body = bodyField(raw.body);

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
    return { id: parseId(raw.id), ...parseCreateMeeting(raw, now) };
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
    return out;
}

/** The text typed into the recipients field, for a directory lookup: one clean line of 2–100 characters, or null when it is too short. */
export function parsePeopleQuery(v: unknown): string | null {
    if (typeof v !== 'string' || v.length > 2000) return fail('Недопустимый запрос');
    const q = oneLine(v, 100);
    return q.length >= 2 ? q : null;
}

// ---------- Reply to an invitation ----------

/** A proposed time is a slot in a day, not a trip: at most this long, and not further than a year away. */
const MAX_PROPOSAL_LENGTH_MS = 12 * 3_600_000;
const MAX_PROPOSAL_DISTANCE_MS = 366 * 24 * 3_600_000;
/** A proposal for a slot that began a few minutes ago is still a proposal made now. */
const PROPOSAL_GRACE_MS = 5 * 60_000;

/**
 * The answer to an invitation that carries words. Strict, like the other mail-sending requests: a bad
 * value is an error for the caller, never something quietly trimmed. The meeting itself is looked up
 * by the main process from the id, so a window cannot say who the organizer is or what the meeting was.
 */
export function parseMeetingReply(raw: unknown, now: Date = new Date()): MeetingReplyInput {
    if (!isObj(raw)) return fail('Недопустимые данные ответа');
    const eventId = parseId(raw.eventId);
    const action = parseRsvpAction(raw.action);
    const comment =
        raw.comment === undefined || raw.comment === null ? '' : replyComment(raw.comment);
    let proposal: MeetingReplyInput['proposal'];
    if (raw.proposal !== undefined && raw.proposal !== null) {
        if (!isObj(raw.proposal)) return fail('Недопустимое время');
        const start = parseIsoInstant(raw.proposal.start);
        const end = parseIsoInstant(raw.proposal.end);
        if (start === null || end === null) return fail('Недопустимые дата или время');
        if (end <= start) fail('Предложенное время должно заканчиваться позже, чем начинается');
        if (end - start > MAX_PROPOSAL_LENGTH_MS)
            fail('Предложенное время не может быть длиннее 12 часов');
        if (start < now.getTime() - PROPOSAL_GRACE_MS) fail('Предложенное время уже прошло');
        if (start - now.getTime() > MAX_PROPOSAL_DISTANCE_MS)
            fail('Предложенное время должно быть не дальше года от сегодняшнего дня');
        proposal = { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
    }
    if (!comment && !proposal) fail('Напишите комментарий или предложите время');
    return proposal ? { eventId, action, comment, proposal } : { eventId, action, comment };
}

function replyComment(v: unknown): string {
    if (typeof v !== 'string' || v.length > MAX_REPLY_COMMENT * 4)
        return fail('Комментарий: недопустимое значение');
    const t = clean(v.replaceAll(/\r\n?/g, '\n'), MAX_REPLY_COMMENT * 2).trim();
    if (t.length > MAX_REPLY_COMMENT) fail(`Комментарий: не длиннее ${MAX_REPLY_COMMENT} символов`);
    return t;
}
