import { MAX_PEOPLE } from './availability';
import { dedupeEmails, isEmail } from './email';
import { isEffectivelyCancelled, startOfDay } from './events';
import { shareRequest } from './share-time';
import { confirmedSlots } from './slot-watch';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
    type EventAttendee,
    type ReplyProposal,
} from './types';
import { parseIsoInstant } from './validate';

export function shorter(event: CalendarEvent, blockers: CalendarEvent[]) {
    const end = Date.parse(event.end) - 15 * 60_000;
    if (!event.isOrganizer || !blockers.length || end - Date.parse(event.start) < 15 * 60_000)
        return;
    if (
        blockers.some(
            (e) => Date.parse(e.start) < end && Date.parse(e.end) > Date.parse(event.start),
        )
    )
        return;
    return { start: event.start, end: new Date(end).toISOString() };
}

export interface AlternativeQuery {
    event: CalendarEvent;
    attendees: EventAttendee[];
    events: CalendarEvent[];
    now: Date;
    from: number;
    until: number;
    load: (request: AvailabilityRequest) => Promise<AvailabilityResult>;
}

export async function alternatives({
    event,
    attendees,
    events,
    now,
    from,
    until,
    load,
}: AlternativeQuery) {
    const minutes = Math.round((Date.parse(event.end) - Date.parse(event.start)) / 60_000);
    if (minutes < 15 || minutes > 240 || event.isAllDay || isEffectivelyCancelled(event))
        throw new Error('Встреча недоступна / Unsupported meeting');
    const required = attendees
        .filter((p) => p.kind === 'required' && p.response !== 'organizer')
        .map((p) => p.email);
    if (!event.isOrganizer) required.push(event.organizerEmail);
    const emails = dedupeEmails(required.filter(isEmail));
    if (emails.length > MAX_PEOPLE)
        throw new Error('Больше 20 обязательных участников / Too many attendees');
    const request = {
        ...shareRequest(startOfDay(new Date(Math.max(now.getTime(), Date.parse(event.start)))), 7),
        emails,
    };
    const result = await load(request);
    const times = confirmedSlots(
        { ...request, minutes, from, until, buffer: 0, weekends: false, skipLunch: true },
        result,
        now,
    );
    const choices: ReplyProposal[] = [];
    for (const start of times) {
        const end = start + minutes * 60_000;
        if (choices.some((p) => Date.parse(p.end) > start)) continue;
        if (
            events.some(
                (e) =>
                    !e.isAllDay &&
                    !isEffectivelyCancelled(e) &&
                    e.responseType !== 'declined' &&
                    Date.parse(e.start) < end &&
                    Date.parse(e.end) > start,
            )
        )
            continue;
        choices.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
        if (choices.length === 3) break;
    }
    return { choices, partial: !required.every(isEmail) };
}

export function checkedTime(raw: unknown) {
    if (!raw || typeof raw !== 'object' || !('start' in raw) || !('end' in raw))
        throw new Error('Invalid slot');
    const start = parseIsoInstant(raw.start);
    const end = parseIsoInstant(raw.end);
    if (!start || !end || end <= start || end - start > 240 * 60_000 || start < Date.now())
        throw new Error('Окно устарело / Invalid slot');
    return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}
