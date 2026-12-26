import { isEmail } from './email';
import {
    activeMeetings,
    isEffectivelyCancelled,
    isEngaged,
    organizedByMe,
    relevantTimed,
} from './events';
import { detectMeetingUrl } from './meeting-url';
import { type CalendarEvent, type EventDetails } from './types';

export type CallAlert = 'switch' | 'missing';
export function attendsCall(event: CalendarEvent) {
    return isEngaged(event) && event.showAs !== 'free';
}

const ONLINE_PLACE =
    /https?:|(?<!\p{L})(?:(?:teams|zoom|skype|webex|google meet|online|virtual|remote|call|link|толк|зум|телемост)(?!\p{L})|онлайн|дистанционн|удал[её]нн|звон|созвон|видео|ссылк)/iu;

/** A room or an address explains a missing link. "Teams" or "online" in the location does not. */
function inPerson(event: CalendarEvent) {
    const place = event.location?.trim();
    return !!place && !ONLINE_PLACE.test(place);
}

export function callAlerts(events: CalendarEvent[], now: Date) {
    const active = activeMeetings(events, now).some(attendsCall);
    const due: Array<{ event: CalendarEvent; kind: CallAlert }> = [];
    for (const event of relevantTimed(events)) {
        const left = Date.parse(event.start) - now.getTime();
        if (left <= 0 || !attendsCall(event)) continue;
        if (active && left <= 120_000) due.push({ event, kind: 'switch' });
        else if (!event.joinUrl && !inPerson(event) && left <= 600_000)
            due.push({ event, kind: 'missing' });
    }
    return due;
}

export function linkMissing(event: CalendarEvent, details: EventDetails) {
    if (organizedByMe(event) && !details.attendees.length) return false;
    return !event.joinUrl && !detectMeetingUrl(details.bodyText ?? '');
}

export function canWarnOrganizer(event: CalendarEvent, now: number) {
    return (
        isEmail(event.organizerEmail) &&
        !organizedByMe(event) &&
        !event.isAllDay &&
        !isEffectivelyCancelled(event) &&
        event.responseType !== 'declined' &&
        Date.parse(event.end) > now
    );
}
