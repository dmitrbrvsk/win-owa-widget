import { emailKey } from './email';
import { type CreateMeetingInput } from './types';

/** Creating "the meeting that has just begun" is ordinary; anything older is worth a second look. */
const GRACE_MS = 5 * 60_000;

/** A warning line when the meeting starts in the past, for the invitation review and the native dialogs. */
export function pastStartNotice(
    meeting: CreateMeetingInput,
    ru: boolean,
    original?: { start: string; emails: readonly string[] },
): string[] {
    const start = Date.parse(meeting.start);
    if (start >= Date.now() - GRACE_MS) return [];
    if (original && start === Date.parse(original.start)) {
        const previous = new Set(original.emails.map(emailKey));
        const guests = meeting.requiredAttendees.concat(meeting.optionalAttendees);
        if (guests.every((email) => previous.has(emailKey(email)))) return [];
    }
    return [ru ? 'Время начала встречи уже прошло' : 'The meeting start time has already passed'];
}
