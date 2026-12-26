import { criticalList } from './attendance';
import { type Colleague, parseColleagues } from './colleagues';
import { copiedGuests } from './copied-guests';
import { parseRules, type Rules } from './invitation-checks';
import { defaultSlot, localDate, type WorkHours } from './meeting-form';
import { safeUrl } from './meeting-url';
import { fold } from './search';
import { clean } from './text';
import { type CalendarEvent, type CreateMeetingPrefill, type EventDetails } from './types';
import { MAX_MEETING_BODY } from './validate';

export const COLORS = {
    blue: '#3979cc',
    green: '#23865e',
    purple: '#9464c9',
    orange: '#c47727',
    red: '#c64f62',
    teal: '#168b93',
} as const;
export const PROFILES = ['work', 'vacation', 'presentation', 'quiet'] as const;
export interface ExtraPreferences {
    colleagues?: Colleague[];
    checks?: Rules;
    focusMinutes?: number;
    focusCount?: number;
    smart: boolean;
    normal: number;
    important: number;
    recurring: number;
    profile: (typeof PROFILES)[number];
    mini: boolean;
}
export interface MeetingExtras {
    trackReplies?: string[];
    favorite: boolean;
    important: boolean;
    category: string;
    color: keyof typeof COLORS;
    tasks: Array<{ id: string; text: string; done: boolean }>;
    links?: Array<{ title: string; url: string }>;
}
function object(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new Error('Invalid meeting data');
    return raw as Record<string, unknown>;
}
function bool(value: unknown): boolean {
    if (typeof value !== 'boolean') throw new TypeError('Invalid boolean');
    return value;
}
function string(value: unknown, max: number): string {
    if (typeof value !== 'string' || value.length > max) throw new Error('Invalid text');
    return value;
}
function minutes(value: unknown): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < -1 || value > 60)
        throw new Error('Invalid reminder time');
    return value;
}
function choice<T extends string>(value: unknown, values: readonly T[]): T {
    if (!values.includes(value as T)) throw new Error('Invalid choice');
    return value as T;
}
function numericChoice(value: unknown, values: readonly number[]): number {
    if (typeof value !== 'number' || !values.includes(value))
        throw new Error('Invalid focus preference');
    return value;
}
export function parsePreferences(raw: unknown): ExtraPreferences {
    const p = object(raw);
    return {
        ...(p.colleagues === undefined ? {} : { colleagues: parseColleagues(p.colleagues) }),
        ...(p.checks === undefined ? {} : { checks: parseRules(p.checks) }),
        smart: bool(p.smart),
        normal: minutes(p.normal),
        important: minutes(p.important),
        recurring: minutes(p.recurring),
        profile: choice(p.profile, PROFILES),
        mini: bool(p.mini),
        ...(p.focusMinutes === undefined
            ? {}
            : { focusMinutes: numericChoice(p.focusMinutes, [30, 60, 90, 120]) }),
        ...(p.focusCount === undefined
            ? {}
            : { focusCount: numericChoice(p.focusCount, [1, 2, 3, 4, 5]) }),
    };
}
export function mergeExtraPreferences(current: ExtraPreferences, patch: unknown): ExtraPreferences {
    return parsePreferences({ ...current, ...object(patch) });
}

export function parseMeetingExtras(raw: unknown): MeetingExtras {
    const m = object(raw);
    if (!Array.isArray(m.tasks) || m.tasks.length > 30) throw new Error('Invalid checklist');
    const tasks = m.tasks.map((rawTask: unknown) => {
        const t = object(rawTask);
        const id = string(t.id, 80);
        const text = string(t.text, 200).trim();
        if (!id || !text) throw new Error('Invalid task');
        return { id, text, done: bool(t.done) };
    });
    if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw new Error('Duplicate task');
    return {
        ...(m.trackReplies === undefined ? {} : { trackReplies: criticalList(m.trackReplies) }),
        favorite: bool(m.favorite),
        important: bool(m.important),
        category: string(m.category, 40).trim(),
        color: choice(m.color, Object.keys(COLORS) as Array<keyof typeof COLORS>),
        tasks,
        ...(m.links === undefined ? {} : { links: parsePreparationLinks(m.links) }),
    };
}
function parsePreparationLinks(raw: unknown) {
    if (!Array.isArray(raw) || raw.length > 10) throw new Error('Не больше 10 ссылок');
    const links = raw.map((entry: unknown) => {
        const link = object(entry);
        const url = safeUrl(string(link.url, 2048));
        if (!url?.startsWith('https://')) throw new Error('Нужна ссылка HTTPS');
        return { title: string(link.title, 100).trim(), url };
    });
    if (new Set(links.map((link) => link.url)).size !== links.length)
        throw new Error('Ссылка уже закреплена');
    return links;
}

/** Apply only this editor's changes. Reject conflicting edits to the same field. */
export function mergeMeetingExtras(
    current: MeetingExtras,
    base: unknown,
    draft: unknown,
): MeetingExtras {
    const original = parseMeetingExtras(base);
    const next = parseMeetingExtras(draft);
    const field = <K extends keyof MeetingExtras>(key: K): MeetingExtras[K] => {
        const before = JSON.stringify(original[key]);
        const after = JSON.stringify(next[key]);
        if (before === after) return current[key];
        const stored = JSON.stringify(current[key]);
        if (stored !== before && stored !== after)
            throw new Error('Локальные данные встречи изменились. Откройте карточку заново.');
        return next[key];
    };
    const trackReplies = field('trackReplies');
    return {
        ...(trackReplies ? { trackReplies } : {}),
        favorite: field('favorite'),
        important: field('important'),
        category: field('category'),
        color: field('color'),
        tasks: field('tasks'),
        ...(current.links || original.links || next.links ? { links: field('links') } : {}),
    };
}

export const DEFAULT_PREFERENCES: ExtraPreferences = {
    smart: false,
    normal: 5,
    important: 15,
    recurring: 2,
    profile: 'work',
    mini: false,
};
export const EMPTY_MEETING: MeetingExtras = {
    favorite: false,
    important: false,
    category: '',
    color: 'blue',
    tasks: [],
};
export interface ExtraHistory {
    key: string;
    title: string;
    at: string;
    kind: 'reminder' | 'invited' | 'moved' | 'cancelled' | 'venue';
    status: 'shown' | 'suppressed' | 'missed' | 'detected';
    /** Older records marked as shown only indicated a delivery attempt. */
    displayConfirmed?: true;
}
export function parseHistory(raw: unknown): ExtraHistory {
    const h = object(raw);
    const at = string(h.at, 40);
    if (!Number.isFinite(Date.parse(at))) throw new TypeError('Invalid date');
    return {
        key: string(h.key, 4096),
        title: string(h.title, 500),
        at,
        kind: choice(h.kind, ['reminder', 'invited', 'moved', 'cancelled', 'venue'] as const),
        status: choice(h.status, ['shown', 'suppressed', 'missed', 'detected'] as const),
        ...(h.kind === 'reminder' && h.status === 'shown' && h.displayConfirmed === true
            ? { displayConfirmed: true }
            : {}),
    };
}
export interface ExtrasStorageStatus {
    nearLimit?: boolean;
    recovery?: 'restored' | 'unavailable';
}

export interface ExtrasApi {
    getMeetingExtras(account: string, id: string): Promise<MeetingExtras>;
    saveMeetingExtras(
        account: string,
        id: string,
        value: MeetingExtras,
        base: MeetingExtras,
    ): Promise<MeetingExtras>;
    openColleagueRoom(account: string, email: string, url: string): Promise<void>;
    saveExtraPreferences(account: string, value: Partial<ExtraPreferences>): Promise<void>;
    getExtraHistory(account: string): Promise<ExtraHistory[]>;
    hideMini(): Promise<void>;
}
export function reminderLead(e: CalendarEvent, p: ExtraPreferences, fallback: number): number {
    if (fallback < 0) return -1;
    if (!p.smart) return fallback;
    if (e.important) return p.important;
    return e.isRecurring ? p.recurring : p.normal;
}
export function profileAllows(e: CalendarEvent, p: ExtraPreferences): boolean {
    return p.profile === 'work' || (p.profile === 'quiet' && e.important === true);
}
export function decorateMeeting(e: CalendarEvent, m: MeetingExtras | undefined): CalendarEvent {
    return m
        ? {
              ...e,
              favorite: m.favorite,
              important: m.important,
              localCategory: m.category,
              localColor: m.category ? m.color : undefined,
          }
        : e;
}
export function duplicateDraft(
    e: CalendarEvent,
    details: EventDetails,
    now: Date,
    hours?: WorkHours,
): CreateMeetingPrefill {
    const length = Date.parse(e.end) - Date.parse(e.start);
    if (e.isAllDay || length <= 0 || length >= 86_400_000)
        throw new Error('Unsupported meeting duration');
    const slot = defaultSlot(now, hours, Math.ceil(length / 60_000));
    const start = localDate(slot.date, slot.start)!.getTime();
    const { attendees, optional } = copiedGuests(e, details);
    const sourceBody = details.bodyText?.replaceAll(/\r\n?/g, '\n');
    const body = sourceBody === undefined ? undefined : clean(sourceBody, sourceBody.length).trim();
    const bodyTruncated = body !== undefined && body.length > MAX_MEETING_BODY;
    // A pasted emoji can straddle the form's UTF-16 limit.
    const limit =
        (body?.codePointAt(MAX_MEETING_BODY - 1) ?? 0) > 65_535
            ? MAX_MEETING_BODY - 1
            : MAX_MEETING_BODY;
    return {
        title: e.title,
        location: e.location,
        body: bodyTruncated ? body.slice(0, limit) : body,
        bodyTruncated,
        start: new Date(start).toISOString(),
        end: new Date(start + length).toISOString(),
        attendees,
        optional,
    };
}
export interface SearchFilters {
    organizer: string;
    category: string;
    from: string;
    to: string;
    attendee: string;
}
export function filterMeetings(events: CalendarEvent[], f: SearchFilters): CalendarEvent[] {
    const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : -Infinity;
    const end = f.to ? new Date(`${f.to}T00:00:00`) : undefined;
    if (end) end.setDate(end.getDate() + 1);
    const until = end?.getTime() ?? Infinity;
    return events.filter(
        (e) =>
            Date.parse(e.end) > from &&
            Date.parse(e.start) < until &&
            fold([e.organizer, e.organizerEmail].join(' ')).includes(fold(f.organizer.trim())) &&
            (!f.category.trim() ||
                [...e.categories, e.localCategory ?? ''].some((c) =>
                    fold(c).includes(fold(f.category.trim())),
                )),
    );
}
