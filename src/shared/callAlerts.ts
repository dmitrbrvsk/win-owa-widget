import { isEmail } from './email';
import { activeMeetings, isEffectivelyCancelled, isEngaged, relevantTimed } from './events';
import { detectMeetingUrl } from './meetingUrl';
import { type CalendarEvent, type EventDetails } from './types';

export type CallAlert = 'switch' | 'missing';
export function callAlerts(events: CalendarEvent[], now: Date) {
    const active = activeMeetings(events, now).some((e) => isEngaged(e) && e.showAs !== 'free');
    const due: Array<{ event: CalendarEvent; kind: CallAlert }> = [];
    for (const event of relevantTimed(events)) {
        const left = Date.parse(event.start) - now.getTime();
        if (left <= 0 || !isEngaged(event) || event.showAs === 'free') continue;
        if (active && left <= 120_000) due.push({ event, kind: 'switch' });
        else if (!event.joinUrl && left <= 600_000) due.push({ event, kind: 'missing' });
    }
    return due;
}

export function linkMissing(event: CalendarEvent, details: EventDetails) {
    if (event.isOrganizer && !details.attendees.length) return false;
    return !event.joinUrl && !detectMeetingUrl(details.bodyText ?? '');
}

export function canWarnOrganizer(event: CalendarEvent, now: number) {
    return (
        isEmail(event.organizerEmail) &&
        !event.isOrganizer &&
        !event.isAllDay &&
        !isEffectivelyCancelled(event) &&
        event.responseType !== 'declined' &&
        Date.parse(event.end) > now
    );
}
