// Demo mode only: meetings "created" or edited in the form live in memory, without Exchange.
import { updatedMeeting } from '../shared/meeting-edit';
import {
    type CalendarEvent,
    type CreateMeetingInput,
    type EditMeetingInput,
    type EventAttendee,
    type EventDetails,
} from '../shared/types';

function attendeesOf(required: readonly string[], optional: readonly string[]): EventAttendee[] {
    return [
        ...required.map((email) => ({
            name: email,
            email,
            kind: 'required' as const,
            response: 'notResponded' as const,
        })),
        ...optional.map((email) => ({
            name: email,
            email,
            kind: 'optional' as const,
            response: 'notResponded' as const,
        })),
    ];
}

export function applyDemoEdit(
    events: readonly CalendarEvent[],
    created: readonly CalendarEvent[],
    after: EditMeetingInput,
): { events: CalendarEvent[]; created: CalendarEvent[] } {
    const apply = (event: CalendarEvent) => updatedMeeting(event, after);
    return {
        events: events.map(apply).toSorted((a, b) => a.start.localeCompare(b.start)),
        created: created.map(apply),
    };
}

export function demoDetailsAfterEdit(
    after: EditMeetingInput,
    unchanged?: EventDetails,
): EventDetails {
    return {
        bodyText: after.body || undefined,
        ...(unchanged ?? (after.agenda ? { agenda: after.agenda } : {})),
        attendees: attendeesOf(after.requiredAttendees, after.optionalAttendees),
    };
}

export function demoMeetingFromInput(m: CreateMeetingInput, id: string): CalendarEvent {
    return {
        id,
        changeKey: `ck-${id}`,
        title: m.title,
        start: m.start,
        end: m.end,
        isAllDay: m.isAllDay === true,
        showAs: m.showAs,
        isPrivate: m.isPrivate,
        location: m.location || undefined,
        bodyPreview: m.body ? m.body.replaceAll(/\s+/g, ' ').slice(0, 600) : undefined,
        platform: 'generic',
        isCancelled: false,
        isOrganizer: true,
        responseType: 'organizer',
        categories: [],
        isRecurring: false,
    };
}

export function demoDetailsAfterCreate(m: CreateMeetingInput): EventDetails {
    return {
        attendees: attendeesOf(m.requiredAttendees, m.optionalAttendees),
        bodyText: m.body || undefined,
        ...(m.agenda ? { agenda: m.agenda } : {}),
    };
}
