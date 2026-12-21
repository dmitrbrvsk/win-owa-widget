import { isEmail } from '../../shared/email';
import { type Recurrence } from '../../shared/types';
import { parseIsoInstant } from '../../shared/validate';

import { OwaError } from './errors';
import { escapeXml } from './payloads';

export const SOAP_NS =
    'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"';

export const CREATE_ITEM_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/CreateItem"';

export const RESOLVE_NAMES_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/ResolveNames"';

export const UPDATE_ITEM_ACTION =
    '"http://schemas.microsoft.com/exchange/services/2006/messages/UpdateItem"';

// ---------- XML text ----------

/** Characters XML 1.0 cannot carry (controls other than tab, CR, LF; U+FFFE/U+FFFF) and unpaired surrogates, which would break the request. */
const NOT_XML =
    // eslint-disable-next-line no-control-regex -- // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Text for an element or attribute: characters XML cannot carry are dropped, then `& < > " '` are escaped. */
export function xmlText(s: string): string {
    return escapeXml(s.replaceAll(NOT_XML, ''));
}

// ---------- CreateItem ----------

/** A Windows time zone id ("Russian Standard Time", "Russia TZ 2 Standard Time"): letters, digits, spaces and a few marks. */
const TIME_ZONE_ID = /^[A-Za-z0-9 .,()'+_/-]{1,100}$/;

export function timeZoneContext(id: string | undefined, required = false): string {
    if (id?.trim() && TIME_ZONE_ID.test(id))
        return `\n    <t:TimeZoneContext><t:TimeZoneDefinition Id="${xmlText(id)}"/></t:TimeZoneContext>`;
    if (required)
        throw new OwaError('server', 'Для события на весь день нужен часовой пояс Windows');
    return '';
}

/** `2026-10-07T07:00:00Z`: the instant in UTC to the second, from a value that is checked here again. */
export function soapInstant(iso: string): string {
    const ms = parseIsoInstant(iso);
    if (ms === null) throw new Error('Недопустимое время встречи');
    return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function attendees(
    tag: 'RequiredAttendees' | 'OptionalAttendees',
    list: readonly string[],
): string {
    if (!list.length) return '';
    const items = list
        .map((a) => {
            // The builder does not rely on its caller having validated: only a plain address is ever put into the request.
            if (!isEmail(a)) throw new Error('Недопустимый адрес получателя');
            return `<t:Attendee><t:Mailbox><t:EmailAddress>${xmlText(a)}</t:EmailAddress></t:Mailbox></t:Attendee>`;
        })
        .join('');
    return `<t:${tag}>${items}</t:${tag}>`;
}

/** The local calendar day of an instant, as EWS wants a recurrence to start: the day the first occurrence falls on here. */
function localDay(iso: string): string {
    const d = new Date(iso);
    const p2 = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

const WEEKDAY_NAMES = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
];

/**
 * `<t:Recurrence>`: one pattern element and one range element, in that order, as the schema wants.
 * "weekdays" is a weekly pattern over Monday-Friday rather than a daily one, because a daily pattern
 * would also put the meeting in people's calendars on Saturday and Sunday.
 */
export function recurrenceXml(r: Recurrence | undefined, startIso: string): string {
    // Tolerates a missing recurrence: an older caller (or a test) that knows nothing about series
    // means "does not repeat", which is the one answer that cannot surprise anyone's calendar.
    if (!r || r.kind === 'none' || !r.end) return '';
    let pattern: string;
    if (r.kind === 'daily') {
        pattern = '<t:DailyRecurrence><t:Interval>1</t:Interval></t:DailyRecurrence>';
    } else if (r.kind === 'weekdays') {
        pattern =
            '<t:WeeklyRecurrence><t:Interval>1</t:Interval><t:DaysOfWeek>Monday Tuesday Wednesday Thursday Friday</t:DaysOfWeek></t:WeeklyRecurrence>';
    } else {
        pattern = `<t:WeeklyRecurrence><t:Interval>${r.kind === 'biweekly' ? 2 : 1}</t:Interval><t:DaysOfWeek>${WEEKDAY_NAMES[new Date(startIso).getDay()]}</t:DaysOfWeek></t:WeeklyRecurrence>`;
    }
    const from = localDay(startIso);
    const range =
        r.end.kind === 'count'
            ? `<t:NumberedRecurrence><t:StartDate>${from}</t:StartDate><t:NumberOfOccurrences>${Math.trunc(r.end.count)}</t:NumberOfOccurrences></t:NumberedRecurrence>`
            : `<t:EndDateRecurrence><t:StartDate>${from}</t:StartDate><t:EndDate>${xmlText(r.end.date)}</t:EndDate></t:EndDateRecurrence>`;
    return `<t:Recurrence>${pattern}${range}</t:Recurrence>`;
}
