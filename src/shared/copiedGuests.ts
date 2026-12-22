import { isEmail, normalizeEmail } from './email';
import { type CalendarEvent, type EventDetails } from './types';

/** Whom a copy of the meeting invites: everyone but me, and the organizer when that is someone else. */
export function copiedGuests(e: CalendarEvent, { attendees, self }: EventDetails) {
    const me = self && normalizeEmail(self);
    const addresses = (kind: 'required' | 'optional') =>
        attendees.filter((a) => a.kind === kind && a.response !== 'organizer').map((a) => a.email);
    const list = (emails: Array<string | undefined>) => [
        ...new Set(
            emails
                .filter((email) => isEmail(email))
                .map(normalizeEmail)
                .filter((email) => email !== me),
        ),
    ];
    const required = list([...(e.isOrganizer ? [] : [e.organizerEmail]), ...addresses('required')]);
    return {
        attendees: required,
        optional: list(addresses('optional')).filter((email) => !required.includes(email)),
    };
}
