import { isEmail } from './email';
import { MAX_CALENDAR_EVENTS } from './limits';
import { readShowAs } from './meeting-options';
import { safeUrl } from './meeting-url';
import { clean } from './text';
import { type CalendarEvent, type MeetingPlatform, type ResponseType } from './types';
import { isObj, oneOf } from './validation-fields';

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
        ...(raw.hasAttachments === true ? { hasAttachments: true } : {}),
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
        ...(Array.isArray(raw.categoryPresets)
            ? {
                  categoryPresets: raw.categoryPresets
                      .slice(0, 20)
                      .map((value) =>
                          typeof value === 'number' &&
                          Number.isInteger(value) &&
                          value >= 0 &&
                          value < 25
                              ? value
                              : -1,
                      ),
              }
            : {}),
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
