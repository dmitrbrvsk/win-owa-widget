import { demoDetails } from '../main/demo';
import { descriptionChanged } from '../shared/agenda';
import { DEFAULT_HOTKEYS } from '../shared/hotkeys';
import { type Lang } from '../shared/i18n';
import { EMPTY_MEETING, type ExtraHistory, type MeetingExtras } from '../shared/meeting-extras';
import { type MeetingTemplate } from '../shared/meeting-templates';
import { DEFAULT_POPUP_TOOLBAR } from '../shared/popup-toolbar';
import {
    type AppSettings,
    type AttendeeKind,
    type CalendarEvent,
    type CreateMeetingPrefill,
    type EditMeetingInput,
    type Snapshot,
} from '../shared/types';

import { type DemoText, demoText, localizedEvent } from './browser-demo-copy';

export const DESIGN_REVIEW_TITLE = 'Дизайн-ревью: новый онбординг';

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
        launchAtLogin: false,
        theme: (params.get('theme') as AppSettings['theme']) ?? 'system',
        language: (params.get('lang') as AppSettings['language']) ?? 'ru',
        popupSize: 'regular',
        ...DEFAULT_POPUP_TOOLBAR,
        welcomeDone: !params.has('firstRun'),
        privacyMode: false,
        mailEnabled: params.get('mail') === '1',
        mailMarkRead: true,
        mailNotify: true,
        mailTray: true,
        mailSignature: '',
        hotkeys: { ...DEFAULT_HOTKEYS },
        showFreeTime: params.get('free') !== 'off',
    };
}

export function demoSync(params: URLSearchParams): Snapshot['sync'] {
    if (params.get('error') === 'network') {
        return {
            phase: 'error',
            error: 'Сервер недоступен — возможно, выключен VPN',
            errorKind: 'network',
            lastSuccess: new Date(Date.now() - 42 * 60_000).toISOString(),
        };
    }
    return { phase: 'ok', lastSuccess: new Date().toISOString() };
}

/** A concrete example for search, categories, favorites and checklist in the browser demo. */
export function demoExtras(): MeetingExtras {
    return {
        ...EMPTY_MEETING,
        category: 'Дизайн',
        color: 'purple',
        favorite: true,
        important: true,
        tasks: [
            { id: 'demo-task-1', text: 'Проверить макеты онбординга', done: true },
            { id: 'demo-task-2', text: 'Согласовать текст на экране тарифа', done: false },
        ],
    };
}

export function localizedExtras(
    extras: MeetingExtras,
    fixture: MeetingExtras,
    fixtureLabel: (value: string, seed: string) => string,
): MeetingExtras {
    return {
        ...extras,
        category: fixtureLabel(extras.category, fixture.category),
        tasks: extras.tasks.map((task) => {
            const seed = fixture.tasks.find((sample) => sample.id === task.id);
            return seed ? { ...task, text: fixtureLabel(task.text, seed.text) } : task;
        }),
    };
}

export function demoHistory(now: Date, text: DemoText): ExtraHistory[] {
    return [
        {
            key: 'demo-moved',
            title: text('Планирование спринта'),
            at: now.toISOString(),
            kind: 'moved',
            status: 'detected',
        },
        {
            key: 'demo-reminder',
            title: text(DESIGN_REVIEW_TITLE),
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

export function demoEditPrefill(event: CalendarEvent, text: DemoText): CreateMeetingPrefill {
    const details = demoDetails(event, text);
    const addresses = (kind: AttendeeKind) =>
        details.attendees.flatMap((attendee) =>
            attendee.kind === kind && attendee.email ? [attendee.email] : [],
        );
    return {
        isAllDay: event.isAllDay,
        showAs: event.showAs,
        isPrivate: event.isPrivate,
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
    {
        id,
        title,
        start,
        end,
        location,
        requiredAttendees,
        optionalAttendees,
        isAllDay,
        showAs,
        isPrivate,
    }: EditMeetingInput,
) {
    return {
        events: events.map((event) =>
            event.id === id
                ? {
                      ...event,
                      title,
                      start,
                      end,
                      location,
                      isAllDay: isAllDay === true,
                      showAs,
                      isPrivate,
                  }
                : event,
        ),
        result: {
            status: 'updated' as const,
            invited: requiredAttendees.length + optionalAttendees.length,
        },
    };
}

export function createDemoFixtures(events: CalendarEvent[], account: string, lang: () => Lang) {
    const fixturesById = new Map(events.map((event) => [event.id, event]));
    const reviewEventId = events.find((event) => event.title === DESIGN_REVIEW_TITLE)?.id;
    const reminderIds = new Set(
        events
            .filter((event) => event.title.startsWith('Дизайн') || event.title.startsWith('Синк'))
            .map((event) => event.id),
    );
    const english = demoText('en');
    const text = (label: string) => (lang() === 'en' ? english(label) : label);
    const useFixtureLabel = (value: string, seed: string) => (value === seed ? text(seed) : value);
    const retainFixtureLabel = (value: string, seed: string) =>
        value === english(seed) ? seed : value;
    const displayEvent = (event: CalendarEvent) =>
        localizedEvent(event, fixturesById.get(event.id), text);
    const reviewExtras = demoExtras();
    const reviewExtrasKey = reviewEventId ? account + reviewEventId : undefined;
    const extras = new Map(reviewExtrasKey ? [[reviewExtrasKey, reviewExtras]] : []);
    const bodyEdits = new Map<string, Pick<EditMeetingInput, 'body' | 'agenda'>>();
    const detailsFor = (event: CalendarEvent) => {
        const details = demoDetails(displayEvent(event), text);
        const edit = bodyEdits.get(event.id);
        return edit ? { ...details, bodyText: edit.body, agenda: edit.agenda } : details;
    };
    const storeMeetingChanges = (previous: CalendarEvent | undefined, input: EditMeetingInput) => {
        if (!previous) return input;
        const shown = displayEvent(previous);
        const fixture = fixturesById.get(previous.id);
        const canonicalInput = (value: string, original: string, seed?: string) => {
            if (!seed || original !== seed) return value;
            return retainFixtureLabel(value, seed);
        };
        const { bodyText = '', agenda } = detailsFor(previous);
        if (descriptionChanged({ body: bodyText, agenda }, input))
            bodyEdits.set(input.id, { body: input.body, agenda: input.agenda });
        return {
            ...input,
            title:
                input.title === shown.title
                    ? previous.title
                    : canonicalInput(input.title, previous.title, fixture?.title),
            location:
                input.location === shown.location
                    ? (previous.location ?? '')
                    : canonicalInput(input.location, previous.location ?? '', fixture?.location),
        };
    };
    return {
        reviewEventId,
        reminderIds,
        text,
        displayEvent,
        extras,
        displayExtras: (key: string, value: MeetingExtras) =>
            key === reviewExtrasKey ? localizedExtras(value, reviewExtras, useFixtureLabel) : value,
        storeExtras: (key: string, value: MeetingExtras) =>
            key === reviewExtrasKey
                ? localizedExtras(value, reviewExtras, retainFixtureLabel)
                : value,
        displayTemplates: (values: MeetingTemplate[]) =>
            values.map((template) =>
                template === demoTemplate
                    ? {
                          ...template,
                          name: text(template.name),
                          title: text(template.title),
                          body: text(template.body),
                      }
                    : template,
            ),
        detailsFor,
        storeMeetingChanges,
    };
}

export function demoCreatePrefill(
    params: URLSearchParams,
    text: DemoText,
): CreateMeetingPrefill | null {
    if (!params.get('prefill')) return null;
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(14, 0, 0, 0);
    return {
        start: start.toISOString(),
        end: new Date(start.getTime() + 45 * 60_000).toISOString(),
        attendees: ['i.ivanov@example.com', 'm.sokolova@example.com'],
        title: text('Синк по релизу'),
    };
}
