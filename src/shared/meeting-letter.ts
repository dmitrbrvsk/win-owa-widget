// A new letter to the people of a meeting.
import { organizedByMe } from './events';
import { pickInvitees } from './invitees';
import { MAIL_WINDOW_SUBJECT, validMailText } from './mail-fields';
import { type MailPrefill } from './mail-target';
import { type AttendeeKind, type CalendarEvent, type EventDetails } from './types';

/** The organizer and required guests in "To", optional ones in "Cc"; nothing when nobody is left. */
export function meetingLetter(
    event: CalendarEvent,
    { attendees, self }: Pick<EventDetails, 'attendees' | 'self'>,
): MailPrefill | undefined {
    const mine = organizedByMe(event);
    // Exchange may list the organizer among the guests, and may not tell the user's own address.
    const guests = (kind: AttendeeKind) =>
        attendees
            .filter((a) => a.kind === kind && (!mine || a.response !== 'organizer'))
            .map(({ name, email = '' }) => ({ name, address: email }));
    const organizer = mine
        ? []
        : [{ name: event.organizer ?? '', address: event.organizerEmail ?? '' }];
    const { required, optional, left } = pickInvitees(
        [...organizer, ...guests('required')],
        guests('optional'),
        self,
    );
    if (!required.length && !optional.length) return undefined;
    const subject = event.title.slice(0, MAIL_WINDOW_SUBJECT);
    return {
        to: required,
        cc: optional,
        subject: validMailText(subject) && !/[\r\n\t]/.test(subject) ? subject : '',
        ...(left && { left }),
    };
}
