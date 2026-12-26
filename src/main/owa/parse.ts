// Parsing of OWA HTML pages and JSON responses. Pure functions, unit-tested.
import { isEmail } from '../../shared/email';
import { readShowAs } from '../../shared/meeting-options';
import { detectMeetingUrl, detectPlatform, safeUrl, stripHtml } from '../../shared/meeting-url';
import { clean, clip } from '../../shared/text';
import { type CalendarEvent, type EventAttendee, type EventDetails } from '../../shared/types';

import { isHtmlBody, readAgenda } from './agenda';
import { jsonObject as obj, walkJson } from './bounded-json';
import { mapResponseType, parseOwaDate } from './calendar-values';
import { htmlToText } from './html-text';
import { meetingAttachments } from './meeting-attachments';
import { type FolderIdentifier } from './payloads';

export {
    extractCanaryFromHtml,
    validCanary,
    type LoginForm,
    fallbackLoginForm,
    parseLoginForm,
    owaLoginForm,
    formActionOf,
    loginFormBody,
    looksLikeOwaLogon,
    isSessionStaleStatus,
} from './login-forms';
export { htmlToText } from './html-text';
export { mapResponseType, parseOwaDate } from './calendar-values';
type Json = Record<string, unknown>;

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

// Exchange enforces its own limits, but a server (or whatever answers in its place) is not trusted
// to: every text that reaches the window, the tray or the cache is cut to a sane size and stripped
// of control and bidi-override characters.
const MAX_TITLE = 500;

const MAX_LOCATION = 500;

const MAX_PERSON = 200;

const MAX_PREVIEW = 600;

const MAX_CATEGORIES = 20;

const MAX_ID = 2048;

const MAX_ATTENDEES = 500;

const MAX_BODY_TEXT = 100_000;

/** Text from a body that is scanned for a preview: the beginning is all that is shown. */
const PREVIEW_SOURCE = 20_000;

const text = (v: unknown, max: number): string | undefined => {
    const s = str(v);
    return s === undefined ? undefined : clean(s, max);
};

/** A mailbox's SMTP address, when the server gave one (an X.500 / legacy address cannot go into an invitation). */
function mailboxEmail(box: Json | undefined): string | undefined {
    const email = str(box?.EmailAddress)?.trim();
    const routing = str(box?.RoutingType)?.trim().toUpperCase();
    return email && isEmail(email) && (!routing || routing === 'SMTP') ? email : undefined;
}

function bodyValue(v: unknown): string | undefined {
    if (typeof v === 'string') return v;
    return str(obj(v)?.Value);
}

function bodyTexts(item: Json): string[] {
    return [item.TextBody, item.UniqueBody, item.Body, item.NormalizedBody, item.Preview]
        .map(bodyValue)
        .map((s) => s?.trim())
        .filter((s): s is string => !!s);
}

function categories(raw: unknown): string[] {
    let list: unknown[] = [];
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'string') list = [raw];
    return list
        .slice(0, MAX_CATEGORIES)
        .map((c) => {
            let category: string | undefined;
            if (typeof c === 'string') category = c;
            else {
                const o = obj(c);
                if (o) {
                    for (const k of [
                        'Name',
                        'DisplayName',
                        'Value',
                        'CategoryName',
                        'name',
                        'displayName',
                        'value',
                    ]) {
                        const s = str(o[k]);
                        if (s) {
                            category = s;
                            break;
                        }
                    }
                }
            }
            return category;
        })
        .map((s) => (s === undefined ? undefined : clean(s, 100).trim()))
        .filter((s): s is string => !!s);
}

function resolveJoin(item: Json): { joinUrl?: string; platform: CalendarEvent['platform'] } {
    const direct = safeUrl(str(item.JoinOnlineMeetingUrl));
    if (direct) return { joinUrl: direct, platform: detectPlatform(direct) };
    const location = str(obj(item.Location)?.DisplayName)?.trim();
    if (location) {
        const d = detectMeetingUrl(location);
        if (d) return { joinUrl: d.url, platform: d.platform };
    }
    for (const body of bodyTexts(item)) {
        const d = detectMeetingUrl(body);
        if (d) return { joinUrl: d.url, platform: d.platform };
    }
    return { platform: 'generic' };
}

export function mapCalendarItem(raw: unknown, timezoneId?: string): CalendarEvent | null {
    const item = obj(raw);
    if (!item) return null;
    const title = text(item.Subject, MAX_TITLE) ?? '';
    const start = parseOwaDate(str(item.Start), timezoneId);
    const end = parseOwaDate(str(item.End), timezoneId);
    if (!start || !end || end < start) return null;

    const itemId = obj(item.ItemId);
    const isOrganizer = item.IsOrganizer === true;
    const preview = bodyTexts(item)[0];
    const { joinUrl, platform } = resolveJoin(item);

    return {
        id: clip(str(itemId?.Id) || `${title}-${start.toISOString()}`, MAX_ID),
        changeKey: str(itemId?.ChangeKey) ? clip(str(itemId?.ChangeKey)!, 512) : undefined,
        title,
        start: start.toISOString(),
        end: end.toISOString(),
        isAllDay: item.IsAllDayEvent === true,
        ...calendarItemOptions(item),
        location: text(obj(item.Location)?.DisplayName, MAX_LOCATION) || undefined,
        organizer: text(obj(obj(item.Organizer)?.Mailbox)?.Name, MAX_PERSON) || undefined,
        organizerEmail: mailboxEmail(obj(obj(item.Organizer)?.Mailbox)),
        bodyPreview: preview
            ? clean(stripHtml(preview.slice(0, PREVIEW_SOURCE)), PREVIEW_SOURCE)
                  .replaceAll(/\s+/g, ' ')
                  .trim()
                  .slice(0, MAX_PREVIEW) || undefined
            : undefined,
        joinUrl,
        platform,
        isCancelled: item.IsCancelled === true,
        isOrganizer,
        responseType: mapResponseType(item.ResponseType, isOrganizer),
        categories: categories(item.Categories),
    };
}

// ---------- GetCalendarFolders ----------

export function defaultCalendarFolder(json: unknown): FolderIdentifier | undefined {
    interface Candidate {
        id: FolderIdentifier;
        name?: string;
        distinguished?: string;
        isDefaultFolder: boolean;
        isDefaultCalendar: boolean;
    }
    const out: Candidate[] = [];
    walkJson(json, (o) => {
        const fid = obj(o.FolderId);
        const id = str(fid?.Id);
        if (id) {
            out.push({
                // The folder id travels back in a request header, so the server cannot make it arbitrarily long.
                id: {
                    id: clip(id, MAX_ID),
                    changeKey: str(fid?.ChangeKey) ? clip(str(fid?.ChangeKey)!, 512) : undefined,
                },
                name: str(o.DisplayName),
                distinguished: str(o.DistinguishedFolderId),
                isDefaultFolder: o.IsDefaultFolder === true,
                isDefaultCalendar: o.IsDefaultCalendar === true,
            });
            if (o.IsDefaultCalendar === true) return false;
        }
        return true;
    });
    return (
        out.find((c) => c.isDefaultCalendar)?.id ??
        out.find(
            (c) =>
                c.distinguished === 'calendar' ||
                c.name?.trim().toLowerCase() === 'calendar' ||
                c.isDefaultFolder,
        )?.id ??
        out[0]?.id
    );
}

// ---------- GetCalendarEvent ----------

function parseAttendee(v: unknown, kind: EventAttendee['kind']): EventAttendee | null {
    const o = obj(v);
    if (!o) return null;
    const mailbox = obj(o.Mailbox);
    const name = clean(str(mailbox?.Name) ?? str(o.Name) ?? '', MAX_PERSON).trim();
    const email =
        clean(str(mailbox?.EmailAddress) ?? str(o.EmailAddress) ?? '', 320).trim() || undefined;
    const display = name || email || '';
    if (!display) return null;
    return { name: display, email, kind, response: mapResponseType(o.ResponseType, false) };
}

function parseAttendeeContainer(v: unknown, kind: EventAttendee['kind']): EventAttendee[] {
    const inner = obj(v)?.Attendee ?? v;
    const list = Array.isArray(inner) ? inner : [inner];
    return list
        .slice(0, MAX_ATTENDEES)
        .map((a) => parseAttendee(a, kind))
        .filter((a): a is EventAttendee => !!a);
}

const BODY_FIELDS = ['TextBody', 'UniqueBody', 'Body', 'NormalizedBody'] as const;

const ATTENDEE_FIELDS: ReadonlySet<string> = new Set([
    'RequiredAttendees',
    'OptionalAttendees',
    'Attachments',
]);

export function parseEventDetails(
    json: unknown,
    itemId?: string,
    changeKey?: string,
): EventDetails {
    const attachments: NonNullable<EventDetails['attachments']> = [];
    const attendees: EventAttendee[] = [];
    const bodies: Partial<
        Record<(typeof BODY_FIELDS)[number], { value: string; isHtml: boolean }>
    > = {};

    walkJson(
        json,
        (o) => {
            if (attendees.length >= MAX_ATTENDEES * 2) return false;
            if (!attachments.length) attachments.push(...meetingAttachments(o, itemId, changeKey));
            if (o.RequiredAttendees)
                attendees.push(...parseAttendeeContainer(o.RequiredAttendees, 'required'));
            if (o.OptionalAttendees)
                attendees.push(...parseAttendeeContainer(o.OptionalAttendees, 'optional'));
            for (const f of BODY_FIELDS) {
                const c = obj(o[f]);
                const value = str(c?.Value);
                if (!bodies[f] && value?.trim()) {
                    bodies[f] = { value, isHtml: isHtmlBody(c, value) };
                }
            }
            return true;
        },
        { skip: ATTENDEE_FIELDS },
    );

    const capped = attendees.slice(0, MAX_ATTENDEES * 2);
    const body = BODY_FIELDS.map((f) => bodies[f]).find(Boolean);
    const result = { attendees: capped, ...(attachments.length ? { attachments } : {}) };
    if (!body) return result;
    const isHtml = body.isHtml || isHtmlBody(undefined, body.value);
    const html = [bodies.Body, bodies.NormalizedBody, bodies.UniqueBody].find((b) => b?.isHtml);
    const agenda = html && readAgenda(html.value);
    const readable = isHtml
        ? htmlToText(body.value)
        : body.value.trim().slice(0, MAX_BODY_TEXT * 2);
    return {
        ...result,
        ...(agenda ? { agenda } : {}),
        bodyText: clean(readable, MAX_BODY_TEXT) || undefined,
    };
}

function calendarItemOptions(item: Json) {
    return {
        ...(item.HasAttachments === true ? { hasAttachments: true } : {}),
        isRecurring: item.IsRecurring === true || !!str(item.SeriesId),
        showAs: readShowAs(item.LegacyFreeBusyStatus ?? item.FreeBusyType),
        isPrivate: item.Sensitivity === 'Private',
        seriesId: text(item.SeriesId ?? (item.IsRecurring ? item.UID : undefined), MAX_ID),
    };
}
