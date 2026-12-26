import { type CalendarEvent, type EditMeetingInput } from './types';

export function updatedMeeting(e: CalendarEvent, after: EditMeetingInput): CalendarEvent {
    return e.id === after.id
        ? {
              ...e,
              isAllDay: after.isAllDay === true,
              showAs: after.showAs,
              isPrivate: after.isPrivate,
              title: after.title,
              start: after.start,
              end: after.end,
              location: after.location || undefined,
              bodyPreview: after.body
                  ? after.body.replaceAll(/\s+/g, ' ').slice(0, 600)
                  : undefined,
          }
        : e;
}
