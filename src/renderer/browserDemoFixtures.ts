import { demoDetails } from '../main/demo';
import { DEFAULT_HOTKEYS } from '../shared/hotkeys';
import { EMPTY_MEETING, type ExtraHistory, type MeetingExtras } from '../shared/meetingExtras';
import { type MeetingTemplate } from '../shared/meetingTemplates';
import {
    type AppSettings,
    type AttendeeKind,
    type CalendarEvent,
    type CreateMeetingPrefill,
    type EditMeetingInput,
} from '../shared/types';

export function demoSettings(params: URLSearchParams): AppSettings {
    return {
        account: {
            serverUrl: 'mail.example.ru',
            useWindowsAuth: true,
            username: '',
            hasPassword: false,
        },
        syncIntervalMinutes: 5,
        reminderMinutes: 1,
        workdayStartHour: 8,
        workdayEndHour: 20,
        notifyChanges: true,
        reminderStyle: 'auto',
        launchAtLogin: true,
        theme: (params.get('theme') as AppSettings['theme']) ?? 'system',
        language: (params.get('lang') as AppSettings['language']) ?? 'ru',
        popupSize: 'regular',
        welcomeDone: true,
        privacyMode: false,
        hotkeys: { ...DEFAULT_HOTKEYS },
        showFreeTime: params.get('free') !== 'off',
    };
}

/** A concrete example for search, categories, favorites and checklist in the browser demo. */
export function demoExtras(account: string, events: CalendarEvent[]): Map<string, MeetingExtras> {
    const meeting = events.find((e) => e.title.startsWith('Дизайн-ревью'));
    return new Map(
        meeting
            ? [
                  [
                      account + meeting.id,
                      {
                          ...EMPTY_MEETING,
                          category: 'Дизайн',
                          color: 'purple',
                          favorite: true,
                          important: true,
                          tasks: [
                              {
                                  id: 'demo-task-1',
                                  text: 'Проверить макеты онбординга',
                                  done: true,
                              },
                              {
                                  id: 'demo-task-2',
                                  text: 'Согласовать текст на экране тарифа',
                                  done: false,
                              },
                          ],
                      },
                  ],
              ]
            : [],
    );
}

export function demoHistory(now: Date): ExtraHistory[] {
    return [
        {
            key: 'demo-moved',
            title: 'Планирование спринта',
            at: now.toISOString(),
            kind: 'moved',
            status: 'detected',
        },
        {
            key: 'demo-reminder',
            title: 'Дизайн-ревью: новый онбординг',
            at: new Date(now.getTime() - 10 * 60_000).toISOString(),
            kind: 'reminder',
            status: 'shown',
        },
    ];
}

export const demoTemplate: MeetingTemplate = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Планирование спринта',
    title: 'Планирование спринта',
    duration: 45,
    requiredAttendees: ['m.sokolova@example.com'],
    optionalAttendees: ['a.petrov@example.com'],
    location: 'Teams',
    body: 'Обсудить цели спринта и распределить задачи.',
};

export function demoEditPrefill(event: CalendarEvent): CreateMeetingPrefill {
    const details = demoDetails(event);
    const addresses = (kind: AttendeeKind) =>
        details.attendees.flatMap((attendee) =>
            attendee.kind === kind && attendee.email ? [attendee.email] : [],
        );
    return {
        editId: event.id,
        editRecurring: event.isRecurring,
        editChangeKey: event.changeKey,
        title: event.title,
        start: event.start,
        end: event.end,
        location: event.location,
        body: details.bodyText,
        attendees: addresses('required'),
        optional: addresses('optional'),
    };
}

export function demoMeetingChange(
    events: CalendarEvent[],
    { id, title, start, end, location, requiredAttendees, optionalAttendees }: EditMeetingInput,
) {
    return {
        events: events.map((event) =>
            event.id === id ? { ...event, title, start, end, location } : event,
        ),
        result: {
            status: 'updated' as const,
            invited: requiredAttendees.length + optionalAttendees.length,
        },
    };
}
