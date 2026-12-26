// Small rules about meetings shared by the tray status, reminders and the UI.
import { type CalendarEvent, type RsvpAction } from './types';

const CANCEL_PREFIXES = ['отменено:', 'cancelled:', 'canceled:'];

export const startOf = (e: CalendarEvent) => new Date(e.start);
export const endOf = (e: CalendarEvent) => new Date(e.end);

export function isEffectivelyCancelled(e: CalendarEvent): boolean {
    if (e.isCancelled) return true;
    const t = e.title.trim().toLowerCase();
    return CANCEL_PREFIXES.some((p) => t.startsWith(p));
}

/** Subject without Exchange's "Canceled:" prefix; the UI strikes the title through instead. */
export function displayTitle(e: CalendarEvent): string {
    const trimmed = e.title.trim();
    const lower = trimmed.toLowerCase();
    for (const p of CANCEL_PREFIXES) {
        if (lower.startsWith(p)) {
            const rest = trimmed.slice(p.length).trim();
            return rest || trimmed;
        }
    }
    return trimmed;
}

/** Some Exchange responses omit the flag but still identify the organizer by response. */
export function organizedByMe(event: CalendarEvent) {
    return event.isOrganizer || event.responseType === 'organizer';
}

/** A meeting the person has said yes to (or runs), as opposed to an invitation nobody has answered. */
export function isEngaged(e: CalendarEvent): boolean {
    return (
        e.responseType === 'accepted' ||
        e.responseType === 'tentative' ||
        e.responseType === 'organizer'
    );
}

/** Link for Join / Copy; cancelled meetings hide actions even if a link remains. */
export function joinUrlForActions(e: CalendarEvent): string | undefined {
    return isEffectivelyCancelled(e) ? undefined : e.joinUrl;
}

/** An invitation someone else sent that is still waiting for my answer. */
export function isAwaitingResponse(e: CalendarEvent, now: Date): boolean {
    return (
        !!e.changeKey &&
        !e.isOrganizer &&
        e.responseType === 'notResponded' &&
        !isEffectivelyCancelled(e) &&
        endOf(e) > now
    );
}

export function pendingInvitations(events: CalendarEvent[], now: Date): CalendarEvent[] {
    return events
        .filter((e) => isAwaitingResponse(e, now))
        .toSorted((a, b) => a.start.localeCompare(b.start));
}

/** Timed meetings that matter for status, reminders and join. */
export function relevantTimed(events: CalendarEvent[]): CalendarEvent[] {
    return events.filter(
        (e) => !e.isAllDay && !isEffectivelyCancelled(e) && e.responseType !== 'declined',
    );
}

/** Re-resolve the exact occurrence before displaying or acknowledging a delayed reminder. */
export function currentReminder(shown: CalendarEvent, events: CalendarEvent[]) {
    return events.find(
        (e) =>
            e.id === shown.id &&
            e.start === shown.start &&
            !isEffectivelyCancelled(e) &&
            e.responseType !== 'declined',
    );
}

/** Meetings running now, soonest-ending first. */
export function activeMeetings(events: CalendarEvent[], now: Date): CalendarEvent[] {
    return relevantTimed(events)
        .filter((e) => startOf(e) <= now && endOf(e) > now)
        .toSorted((a, b) => a.end.localeCompare(b.end));
}

/** Next meetings that start at the earliest upcoming start time (several may start together). */
export function nextMeetingGroup(events: CalendarEvent[], now: Date): CalendarEvent[] {
    const upcoming = relevantTimed(events)
        .filter((e) => startOf(e) > now)
        .toSorted((a, b) => a.start.localeCompare(b.start));
    if (!upcoming.length) return [];
    const first = startOf(upcoming[0]).getTime();
    return upcoming.filter((e) => startOf(e).getTime() === first);
}

/**
 * The meeting a "Join" banner should act on: one in progress with a link, otherwise
 * one starting within the next `leadMinutes` with a link.
 */
export function joinCandidates(
    events: CalendarEvent[],
    now: Date,
    leadMinutes = 10,
): CalendarEvent[] {
    const withLink = relevantTimed(events).filter((e) => joinUrlForActions(e));
    const active = withLink.filter((e) => startOf(e) <= now && endOf(e) > now);
    const soon = withLink.filter((e) => {
        const diff = startOf(e).getTime() - now.getTime();
        return diff > 0 && diff <= leadMinutes * 60_000;
    });
    return [...soon, ...active].toSorted((a, b) => a.start.localeCompare(b.start));
}

export function eventsOnDay(events: CalendarEvent[], day: Date): CalendarEvent[] {
    const dayStart = startOfDay(day);
    const dayEnd = startOfDay(day, 1);
    return events.filter((e) => startOf(e) < dayEnd && endOf(e) > dayStart);
}

export function minutesBetween(from: Date, to: Date): number {
    return Math.max(0, Math.ceil((to.getTime() - from.getTime()) / 60_000));
}

export function sameDay(a: Date, b: Date): boolean {
    return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
    );
}

// Construct each local boundary independently. A skipped midnight can normalize to 01:00.
export function startOfDay(d: Date, offset = 0): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
}

export function addDays(d: Date, n: number): Date {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
}

/** Only propagate a series answer when Exchange gave us a stable series id in this account. */
export function applyResponse(
    events: CalendarEvent[],
    source: CalendarEvent,
    action: RsvpAction,
    series = false,
    onChange?: (event: CalendarEvent) => void,
) {
    const responseType = (
        { accept: 'accepted', tentative: 'tentative', decline: 'declined' } as const
    )[action];
    return events.map((event) => {
        const sameSeries =
            series &&
            source.seriesId &&
            source.seriesId === event.seriesId &&
            source.accountId === event.accountId &&
            !event.isOrganizer &&
            !isEffectivelyCancelled(event);
        if (event.id !== source.id && !sameSeries) return event;
        const updated = { ...event, responseType };
        onChange?.(updated);
        return updated;
    });
}

/** A wrap-up only belongs to a day with at least one completed timed meeting. */
export function dayWrapUp(events: CalendarEvent[], now: Date) {
    let finished = false;
    let next: CalendarEvent | undefined;
    const midnight = startOfDay(now);
    const tomorrow = startOfDay(now, 1);
    for (const event of relevantTimed(events)) {
        const start = startOf(event);
        const end = endOf(event);
        if (end <= midnight || end <= start) continue;
        if (start < tomorrow) {
            if (end > now) return;
            finished = true;
        } else if (!next || start < startOf(next)) next = event;
    }
    return finished ? { next } : undefined;
}
