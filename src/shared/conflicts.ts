// Which meetings of mine a given time collides with. Pure arithmetic over the list the widget already
// holds: nothing is asked of the server and nothing is sent.
import { isEffectivelyCancelled, isEngaged } from './events';
import { seriesKey } from './invitation-groups';
import { type CalendarEvent } from './types';

/** At most this many collisions are listed; the rest is a count. */
export const MAX_CONFLICTS_SHOWN = 4;

export function blocksMeeting(e: CalendarEvent) {
    return (
        e.showAs !== 'free' &&
        (!e.isAllDay || e.showAs !== undefined) &&
        !isEffectivelyCancelled(e) &&
        isEngaged(e)
    );
}

/**
 * Meetings the person is going to (accepted, maybe, or their own) that overlap the span [start, end).
 * All-day entries block time only with an explicit non-free status.
 * Meetings that merely touch (one ends when the other starts) do not collide.
 */
export function conflictsInRange(
    start: Date,
    end: Date,
    events: CalendarEvent[],
    exceptId?: string,
): CalendarEvent[] {
    const from = start.getTime();
    const to = end.getTime();
    if (!(to > from)) return [];
    return events
        .filter((e) => {
            if (e.id === exceptId || !blocksMeeting(e)) return false;
            const eventStart = Date.parse(e.start);
            if (eventStart >= to) return false;
            const eventEnd = Date.parse(e.end);
            return eventEnd > eventStart && eventEnd > from;
        })
        .toSorted((a, b) => a.start.localeCompare(b.start));
}

/** The collisions of one meeting with the rest of the calendar. */
export function conflictsOf(target: CalendarEvent, events: CalendarEvent[]): CalendarEvent[] {
    if (target.isAllDay || isEffectivelyCancelled(target)) return [];
    const key = seriesKey(target);
    const matches = conflictsInRange(
        new Date(target.start),
        new Date(target.end),
        events,
        target.id,
    );
    return key ? matches.filter((e) => seriesKey(e) !== key) : matches;
}

/** Whether `other` can be declined from here: someone else's meeting that still takes an answer. */
export function canDecline(other: CalendarEvent): boolean {
    return (
        !!other.changeKey &&
        !other.isOrganizer &&
        other.responseType !== 'declined' &&
        !isEffectivelyCancelled(other)
    );
}

/** One vote per live occurrence, even if several meetings clash with it. */
export function seriesConflicts(source: CalendarEvent, events: CalendarEvent[], now: Date) {
    const key = seriesKey(source);
    if (!key || isEffectivelyCancelled(source)) return;
    const occurrences = events
        .filter(
            (e) =>
                seriesKey(e) === key &&
                !e.isAllDay &&
                !isEffectivelyCancelled(e) &&
                e.responseType !== 'declined' &&
                Date.parse(e.end) > now.getTime(),
        )
        .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
    if (!occurrences.length) return;
    const collisions = occurrences.flatMap((event) => {
        const conflicts = conflictsOf(event, events);
        return conflicts.length ? [{ event, conflicts }] : [];
    });
    return { total: occurrences.length, collisions };
}
