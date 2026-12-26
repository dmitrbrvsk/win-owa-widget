// Free/busy over EWS: the GetUserAvailability request and its answer. Pure functions, unit-tested.
//
// The answer is the server's to write: it is read with one linear pass (indexOf, no backtracking
// patterns), the number of people, events and characters is capped, and every text that comes out
// is cleaned and clipped before it can reach the window.
import {
    MAX_DIGITS,
    MAX_EVENTS_PER_PERSON,
    MAX_SUBJECT,
    slotCount,
} from '../../shared/availability';
import { isEmail, normalizeEmail } from '../../shared/email';
import { oneLine } from '../../shared/text';
import {
    type AvailabilityEvent,
    type AvailabilityStatus,
    type PersonAvailability,
} from '../../shared/types';

import { MAX_MAILBOXES } from './availability-soap';
import { MAX_DEPTH, MAX_SUBJECT_SOURCE, tokens } from './availability-xml';
import { walkJson } from './bounded-json';
import { parseOwaDate } from './parse';

export {
    type TimeZoneTime,
    type AvailabilityTimeZone,
    MAX_MAILBOXES,
    availabilityTimeZone,
    userAvailabilitySoap,
} from './availability-soap';

// ---------- XML text ----------

// One implementation for every request that carries text: see ews-meeting.ts.
export { xmlText } from './ews-meeting';

const BUSY_TYPES: Record<string, AvailabilityStatus> = {
    Free: 'free',
    Tentative: 'tentative',
    Busy: 'busy',
    OOF: 'oof',
    NoData: 'nodata',
};

/** Only plain characters of an error code survive: it is shown, and the server wrote it. */
const plainCode = (s: string) => s.replaceAll(/[^A-Za-z0-9_.-]/g, '').slice(0, 80);

/** The value of an attribute in a tag's text, found with indexOf (the tag is already cut to one tag). */
function attribute(attrs: string, name: string): string | undefined {
    const at = attrs.indexOf(`${name}=`);
    if (at === -1) return undefined;
    const q = attrs[at + name.length + 1];
    if (q !== '"' && q !== "'") return undefined;
    const end = attrs.indexOf(q, at + name.length + 2);
    return end === -1 ? undefined : attrs.slice(at + name.length + 2, end);
}

interface Response {
    responseClass?: string;
    code?: string;
    merged: string;
    events: AvailabilityEvent[];
}

interface Draft {
    start?: string;
    end?: string;
    busy?: string;
    subject?: string;
    isPrivate?: boolean;
}

export interface ParsedAvailability {
    /** One entry per requested address, in order. */
    people: PersonAvailability[];
    /** Set when the answer held no per-mailbox answers at all and named an error (a SOAP fault). */
    fault?: string;
    /** How many mailboxes the server answered for. */
    answered: number;
}

/**
 * Reads a GetUserAvailabilityResponse. The server answers in the order of the request, so entry
 * `i` is for `emails[i]`. A mailbox without an answer, with an error (no permission, not found) or
 * without a usable string becomes "no data" for that person only; nothing here fails the call.
 */
export function parseAvailabilityResponse(
    xml: string,
    emails: readonly string[],
    windowStart: number,
    windowEnd: number,
): ParsedAvailability {
    const expected = slotCount(windowStart, windowEnd);
    const responses: Response[] = [];
    const stack: string[] = [];
    let cur: Response | undefined;
    let ev: Draft | undefined;
    let topCode: string | undefined;

    function readText(text: string) {
        const parent = stack.at(-1);
        const grand = stack.at(-2);
        const value = text.trim();
        if (!value) return;
        if (parent === 'ResponseCode') {
            if (cur) cur.code = plainCode(value);
            else topCode ??= plainCode(value);
        } else if (cur && parent === 'MergedFreeBusy') {
            // Only the first MAX_DIGITS characters are kept; the rest is not even appended.
            if (cur.merged.length < MAX_DIGITS)
                cur.merged = (cur.merged + value).slice(0, MAX_DIGITS);
        } else if (ev && grand === 'CalendarEvent') {
            switch (parent) {
                case 'StartTime': {
                    ev.start = value;
                    break;
                }
                case 'EndTime': {
                    ev.end = value;
                    break;
                }
                case 'BusyType':
                    ev.busy = value;
                    break;
                // No default
            }
        } else if (ev && grand === 'CalendarEventDetails') {
            readEventDetail(ev, parent, text, value);
        }
    }
    for (const tok of tokens(xml)) {
        if (tok.kind === 'open') {
            if (stack.length >= MAX_DEPTH) break;
            if (!tok.selfClosing) stack.push(tok.name);
            if (tok.name === 'FreeBusyResponse') {
                cur = { merged: '', events: [] };
                if (responses.length < MAX_MAILBOXES) responses.push(cur);
            } else if (tok.name === 'ResponseMessage' && cur) {
                cur.responseClass = attribute(tok.attrs, 'ResponseClass');
            } else if (tok.name === 'CalendarEvent' && cur) {
                ev = {};
            }
        } else if (tok.kind === 'close') {
            const at = stack.lastIndexOf(tok.name);
            if (at !== -1) stack.length = at;
            if (tok.name === 'CalendarEvent' && cur && ev) {
                appendEvent(cur, ev);
                ev = undefined;
            } else if (tok.name === 'FreeBusyResponse') {
                cur = undefined;
            }
        } else {
            readText(tok.text);
        }
    }

    const noData = '4'.repeat(expected);
    const people = emails.map((email, i): PersonAvailability => {
        const r = responses[i];
        const code = r?.code && r.code !== 'NoError' ? r.code : undefined;
        const usable = r && r.responseClass !== 'Error' && r.merged.length > 0;
        if (!usable)
            return {
                email,
                digits: noData,
                failed: true,
                error: code ?? (r ? 'NoData' : 'NoResponse'),
            };
        // Unknown characters are "no data"; the string is never longer than the window needs.
        const digits = r.merged.replaceAll(/[^0-4]/g, '4').slice(0, expected || MAX_DIGITS);
        return { email, digits, events: r.events.length ? r.events : undefined };
    });
    return {
        people,
        fault: responses.length === 0 ? topCode : undefined,
        answered: Math.min(responses.length, emails.length),
    };
}

// ---------- A refusal of the whole call ----------

/**
 * The error code of an EWS SOAP fault (an HTTP 500 whose body names the reason), e.g.
 * "ErrorInvalidTimeInterval": the ResponseCode element in the fault's detail, or else the fault
 * code. Plain characters only; the part of the body that is read is bounded by the caller.
 */
export function soapFaultCode(body: string): string | undefined {
    const text = body.length > 8000 ? body.slice(0, 8000) : body;
    // The element carries a namespace declaration before its ">", so a bounded gap is allowed.
    const code =
        /ResponseCode[^<>]{0,200}>\s{0,20}(Error[A-Za-z]{2,70})</.exec(text)?.[1] ??
        /faultcode[^<>]{0,200}>[^<>]{0,40}?(Error[A-Za-z]{2,70})</.exec(text)?.[1];
    return code;
}

// ---------- The user's own address ----------

const OWN_ADDRESS_KEYS = new Set(['UserEmailAddress', 'PrimarySmtpAddress', 'SmtpAddress']);

/**
 * The signed-in user's SMTP address from OWA's own session configuration (the same JSON the OWA
 * page loads at start-up). Searched in a bounded walk; only a plain address is accepted.
 */
export function parseOwnAddress(json: unknown): string | undefined {
    const found: Record<string, string> = {};
    walkJson(
        json,
        (value) => {
            for (const k of OWN_ADDRESS_KEYS) {
                if (!Object.hasOwn(value, k)) continue;
                const x = value[k];
                if (typeof x === 'string' && !found[k] && isEmail(x.trim()))
                    found[k] = normalizeEmail(x);
            }
            return !found.UserEmailAddress;
        },
        { depth: 8, arrayEntries: 50 },
    );
    for (const k of OWN_ADDRESS_KEYS) if (found[k]) return found[k];
    return undefined;
}

function appendEvent(cur: Response, ev: Draft) {
    // hasOwn: a type called "constructor" or "__proto__" must not find anything on the prototype.
    const status =
        ev.busy !== undefined && Object.hasOwn(BUSY_TYPES, ev.busy)
            ? BUSY_TYPES[ev.busy]
            : undefined;
    const s = parseOwaDate(ev.start);
    const f = parseOwaDate(ev.end);
    if (status && s && f && f > s && cur.events.length < MAX_EVENTS_PER_PERSON) {
        const subject = ev.isPrivate
            ? undefined
            : oneLine(ev.subject ?? '', MAX_SUBJECT) || undefined;
        cur.events.push({
            start: s.toISOString(),
            end: f.toISOString(),
            status,
            subject,
        });
    }
}

function readEventDetail(ev: Draft, parent: string | undefined, text: string, value: string) {
    if (parent === 'Subject' && (ev.subject?.length ?? 0) < MAX_SUBJECT_SOURCE)
        ev.subject = ((ev.subject ?? '') + text).slice(0, MAX_SUBJECT_SOURCE);
    else if (parent === 'IsPrivate') ev.isPrivate = value.toLowerCase() === 'true';
}
