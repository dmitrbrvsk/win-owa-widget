// Input validation for everything that crosses the IPC boundary. The renderer is our own code,
// but it also shows text written by strangers (meeting titles, bodies), so the main process never
// trusts what it receives: values are checked, clamped or dropped here.
import { intIn, MAX_CLIPBOARD, MAX_URL } from './validationFields';

export {
    FINGERPRINT_RE,
    isFingerprint,
    sanitizeSettings,
    readStoredPin,
    sanitizeUpdate,
} from './validateSettings';
export { parseAvailabilityRequest, parseStatsRequest } from './validateAvailability';
export { sanitizeEvents } from './validateEvents';
export {
    MAX_MEETING_ATTENDEES,
    MAX_MEETING_BODY,
    MAX_MEETING_TITLE,
    MAX_MEETING_LOCATION,
    assertBodyLength,
    parseMeetingRange,
    parseCreateMeeting,
    parseEditMeeting,
    parseCreatePrefill,
} from './validateMeetings';
export {
    RECURRENCE_KINDS,
    parseIsoInstant,
    MAX_OCCURRENCES,
    parseRecurrence,
} from './validateRecurrence';
export { parsePeopleQuery, parseMeetingReply } from './validateReplies';

export { parseId, parseRsvpAction } from './validationFields';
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
