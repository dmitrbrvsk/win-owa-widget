import { isEffectivelyCancelled, organizedByMe } from './events';
import { type CalendarEvent, type EventAttendee, type StatsRequest } from './types';

export interface TeamStats {
    hours: number;
    meetings: number;
    checked: number;
    total: number;
}

function teamSize(event: CalendarEvent, attendees: EventAttendee[]) {
    const people = new Set<string>();
    const me = event.organizerEmail?.toLowerCase();
    for (const person of attendees) {
        if (person.response === 'organizer' || person.response === 'declined') continue;
        const email = person.email?.toLowerCase();
        if (email && email === me) continue;
        people.add(email || person.name.trim().toLowerCase());
    }
    // A personal appointment does not consume any team time.
    return people.size ? people.size + 1 : 0;
}

export async function teamStats(
    events: CalendarEvent[],
    range: StatsRequest,
    lookup: (e: CalendarEvent) => Promise<EventAttendee[]>,
    check: () => void,
) {
    const from = Date.parse(range.start);
    const until = Date.parse(range.end);
    const owned = events.filter(
        (e) =>
            organizedByMe(e) &&
            !e.isAllDay &&
            !isEffectivelyCancelled(e) &&
            e.showAs !== 'free' &&
            e.responseType !== 'declined' &&
            Date.parse(e.start) < until &&
            Date.parse(e.end) > from,
    );
    const result: TeamStats = { hours: 0, meetings: 0, checked: 0, total: owned.length };
    let failed = 0;
    for (const event of owned.slice(0, 100)) {
        check();
        let size: number;
        try {
            // eslint-disable-next-line no-await-in-loop -- Fetch just one attendee list at a time.
            const attendees = await lookup(event);
            check();
            size = teamSize(event, attendees);
            failed = 0;
        } catch {
            check();
            failed += 1;
            if (failed >= 3) break;
            continue;
        }
        result.checked += 1;
        const length =
            Math.min(until, Date.parse(event.end)) - Math.max(from, Date.parse(event.start));
        if (!size || length <= 0) continue;
        result.meetings += 1;
        result.hours += (length * size) / 3_600_000;
    }
    return result;
}
