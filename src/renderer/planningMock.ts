import { previousOccurrence } from '../shared/calendarPlanning';
import { parseFocusPlan } from '../shared/focusPlan';
import { type MeetingExtras } from '../shared/meetingExtras';
import { type CalendarEvent, type OwaApi, type Snapshot } from '../shared/types';

interface PlanningMock {
    snapshot: () => Snapshot;
    accountCheck: (account: string) => unknown;
    extrasFor: (account: string, id: string) => MeetingExtras;
    notes: Map<string, string>;
    setEvents: (events: CalendarEvent[]) => void;
}
export function mockPlanningApi({
    snapshot,
    accountCheck,
    extrasFor,
    notes,
    setEvents,
}: PlanningMock): Pick<
    OwaApi,
    | 'getPreparation'
    | 'openColleagueRoom'
    | 'openPreparationLink'
    | 'reserveFocusPlan'
    | 'rescheduleMeeting'
> {
    return {
        getPreparation: async (account, id) => {
            accountCheck(account);
            const event = snapshot().events.find((item) => item.id === id);
            if (!event) throw new Error('Meeting not loaded');
            const previous = previousOccurrence(event, snapshot().events);
            return {
                note: notes.get(id) ?? '',
                extras: extrasFor(account, id),
                ...(previous
                    ? {
                          previous: {
                              start: previous.start,
                              note: notes.get(previous.id) ?? '',
                              tasks: extrasFor(account, previous.id).tasks.filter(
                                  (task) => !task.done,
                              ),
                          },
                      }
                    : {}),
            };
        },
        openColleagueRoom: async (account, email, url) => {
            accountCheck(account);
            if (
                snapshot().extraPreferences?.colleagues?.some(
                    (p) => p.email === email && p.room === url && p.room,
                )
            ) {
                window.open(url, '_blank', 'noopener,noreferrer');
            }
        },
        openPreparationLink: async (account, id, url) => {
            accountCheck(account);
            if ((extrasFor(account, id).links ?? []).some((link) => link.url === url))
                window.open(url, '_blank', 'noopener,noreferrer');
        },
        reserveFocusPlan: async (input) => {
            if (snapshot().settings.privacyMode) throw new Error('Privacy mode');
            const plan = parseFocusPlan(input);
            const events = plan.map((meeting) => ({
                id: crypto.randomUUID(),
                changeKey: crypto.randomUUID(),
                ...meeting,
                isAllDay: false,
                isOrganizer: true,
                isCancelled: false,
                isRecurring: false,
                responseType: 'organizer' as const,
                platform: 'generic' as const,
                categories: [],
            }));
            setEvents([...snapshot().events, ...events]);
            return {
                status: 'created',
                created: events.length,
                attempted: events.length,
                total: events.length,
            };
        },
        rescheduleMeeting: async (input) => {
            if (snapshot().settings.privacyMode) throw new Error('Privacy mode');
            const event = snapshot().events.find((item) => item.id === input.id);
            if (!event?.isOrganizer || event.changeKey !== input.expectedChangeKey)
                throw new Error('Meeting changed');
            setEvents(
                snapshot().events.map((item) =>
                    item === event
                        ? {
                              ...item,
                              start: input.start,
                              end: input.end,
                              changeKey: crypto.randomUUID(),
                          }
                        : item,
                ),
            );
            return { status: 'updated', invited: 0 };
        },
    };
}
