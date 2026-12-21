import { SLOT_MINUTES } from '../../shared/availability';
import { isEmail } from '../../shared/email';

import { xmlText } from './ewsMeeting';
import { owaLocalDate } from './payloads';
/** The user's own mailbox is asked for in addition to the (at most 20) people the user typed. */
export const MAX_MAILBOXES = 21;

// ---------- Time zone ----------

export interface TimeZoneTime {
    /** Minutes added to the zone's base bias while this period lasts. */
    bias: number;
    /** Local wall-clock time of the switch, HH:MM:SS. */
    time: string;
    /** 1-4: first to fourth, 5: last. */
    dayOrder: number;
    /** 1-12. */
    month: number;
    dayOfWeek: string;
}

/** EWS's SerializableTimeZone: UTC = local + bias (a zone east of Greenwich has a negative bias). */
export interface AvailabilityTimeZone {
    bias: number;
    standard: TimeZoneTime;
    daylight: TimeZoneTime;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DAY_MS = 86_400_000;

const MINUTE = 60_000;

const p2 = (n: number) => String(n).padStart(2, '0');

/** No daylight saving: both periods carry no extra bias, so the answer is the same whichever the server picks. */
const NO_SWITCH: TimeZoneTime = {
    bias: 0,
    time: '00:00:00',
    dayOrder: 1,
    month: 1,
    dayOfWeek: 'Sunday',
};

interface Switch {
    at: number;
    before: number;
    after: number;
}

/**
 * The time zone of this computer as EWS wants it: the base bias plus the rule of the two yearly
 * switches, read from the system's own offsets (`offsetAt(ms)` is `Date#getTimezoneOffset`: minutes
 * from local time to UTC). A zone with no switch in the year of `at` (or one with an odd pattern)
 * gets the fixed offset in force at `at`.
 */
export function availabilityTimeZone(
    at: Date,
    offsetAt: (ms: number) => number = (ms) => new Date(ms).getTimezoneOffset(),
): AvailabilityTimeZone {
    const year = at.getFullYear();
    const jan1 = Date.UTC(year, 0, 1);
    const daysInYear = Math.round((Date.UTC(year + 1, 0, 1) - jan1) / DAY_MS);
    const switches: Switch[] = [];
    let prev = offsetAt(jan1);
    for (let k = 1; k <= daysInYear && switches.length < 5; k++) {
        const t = jan1 + k * DAY_MS;
        const cur = offsetAt(t);
        if (cur === prev) continue;
        // One switch in this day: find the minute from which the new offset applies.
        let lo = t - DAY_MS;
        let hi = t;
        while (hi - lo > MINUTE) {
            const mid = lo + Math.floor((hi - lo) / MINUTE / 2) * MINUTE;
            if (offsetAt(mid) === prev) lo = mid;
            else hi = mid;
        }
        switches.push({ at: hi, before: prev, after: cur });
        prev = cur;
    }

    const fixed = (): AvailabilityTimeZone => ({
        bias: offsetAt(at.getTime()),
        standard: NO_SWITCH,
        daylight: NO_SWITCH,
    });
    if (switches.length !== 2) return fixed();
    const toDaylight = switches.find((s) => s.after < s.before); // clocks go forward: the offset to UTC shrinks
    const toStandard = switches.find((s) => s.after > s.before);
    if (!toDaylight || !toStandard) return fixed();

    const describe = (s: Switch, bias: number): TimeZoneTime => {
        // The clock reading at the moment of the switch, before it moves.
        const local = new Date(s.at - s.before * MINUTE);
        const day = local.getUTCDate();
        const daysInMonth = new Date(
            Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0),
        ).getUTCDate();
        return {
            bias,
            time: `${p2(local.getUTCHours())}:${p2(local.getUTCMinutes())}:${p2(local.getUTCSeconds())}`,
            dayOrder: day + 7 > daysInMonth ? 5 : Math.ceil(day / 7),
            month: local.getUTCMonth() + 1,
            dayOfWeek: WEEKDAYS[local.getUTCDay()],
        };
    };
    const standardBias = toDaylight.before; // the larger offset: standard time
    return {
        bias: standardBias,
        standard: describe(toStandard, 0),
        daylight: describe(toDaylight, toDaylight.after - standardBias),
    };
}

function timeZoneXml(tz: AvailabilityTimeZone, tag: string): string {
    const part = (name: string, x: TimeZoneTime) =>
        `<t:${name}><t:Bias>${x.bias}</t:Bias><t:Time>${xmlText(x.time)}</t:Time><t:DayOrder>${x.dayOrder}</t:DayOrder><t:Month>${x.month}</t:Month><t:DayOfWeek>${xmlText(x.dayOfWeek)}</t:DayOfWeek></t:${name}>`;
    return `<t:${tag}><t:Bias>${tz.bias}</t:Bias>${part('StandardTime', tz.standard)}${part('DaylightTime', tz.daylight)}</t:${tag}>`;
}

// ---------- The request ----------

/**
 * GetUserAvailability for `emails`, merged free/busy in `intervalMinutes` steps over [start, end).
 * The window is written as local wall-clock time, which the request's TimeZone element (the same
 * zone the dates were made in) turns back into the right instants. `DetailedMerged` returns the
 * character string for every mailbox, plus subjects where the server lets this user see them.
 */
export function userAvailabilitySoap(
    emails: readonly string[],
    start: Date,
    end: Date,
    tz: AvailabilityTimeZone,
    intervalMinutes = SLOT_MINUTES,
): string {
    if (emails.length > MAX_MAILBOXES) throw new Error('Слишком много адресов');
    if (
        !(end.getTime() > start.getTime()) ||
        !Number.isInteger(intervalMinutes) ||
        intervalMinutes < 5 ||
        intervalMinutes > 1440
    )
        throw new Error('Недопустимый интервал');
    const mailboxes = emails
        .map((e) => {
            // The caller validates too; an address that is not a plain address never reaches the XML.
            if (!isEmail(e)) throw new Error('Недопустимый адрес');
            return `<t:MailboxData><t:Email><t:Address>${xmlText(e)}</t:Address></t:Email><t:AttendeeType>Required</t:AttendeeType><t:ExcludeConflicts>false</t:ExcludeConflicts></t:MailboxData>`;
        })
        .join('');
    return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">
  <soap:Header>
    <t:RequestServerVersion Version="Exchange2013_SP1"/>
  </soap:Header>
  <soap:Body>
    <m:GetUserAvailabilityRequest>
      ${timeZoneXml(tz, 'TimeZone')}
      <m:MailboxDataArray>${mailboxes}</m:MailboxDataArray>
      <t:FreeBusyViewOptions>
        <t:TimeWindow><t:StartTime>${owaLocalDate(start)}</t:StartTime><t:EndTime>${owaLocalDate(end)}</t:EndTime></t:TimeWindow>
        <t:MergedFreeBusyIntervalInMinutes>${intervalMinutes}</t:MergedFreeBusyIntervalInMinutes>
        <t:RequestedView>DetailedMerged</t:RequestedView>
      </t:FreeBusyViewOptions>
    </m:GetUserAvailabilityRequest>
  </soap:Body>
</soap:Envelope>`;
}
