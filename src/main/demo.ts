// Fictional meetings for `yarn dev:demo` and screenshots. No Exchange needed.
import { type CalendarEvent, type EventDetails, type PersonSuggestion } from '../shared/types';

import { DEMO_PEOPLE } from './demo-directory';
import { ktalk, teams, zoom } from './demo-links';

export { demoAvailability } from './demo-availability';
export { demoStatsEvents } from './demo-statistics';

function at(dayOffset: number, hhmm: string): string {
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date();
    d.setDate(d.getDate() + dayOffset);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
}

let n = 0;

function ev(
    day: number,
    s: string | Date,
    e: string | Date,
    title: string,
    extra: Partial<CalendarEvent> = {},
): CalendarEvent {
    n += 1;
    return {
        id: `demo-${n}`,
        changeKey: `ck-${n}`,
        title,
        start: typeof s === 'string' ? at(day, s) : s.toISOString(),
        end: typeof e === 'string' ? at(day, e) : e.toISOString(),
        isAllDay: false,
        platform: 'generic',
        isCancelled: false,
        isOrganizer: false,
        responseType: 'accepted',
        categories: [],
        isRecurring: false,
        ...extra,
    };
}

export function demoEvents(): CalendarEvent[] {
    n = 0;
    const now = new Date();
    const soon = new Date(now.getTime() + 12 * 60_000);
    soon.setSeconds(0, 0);
    const soonEnd = new Date(soon.getTime() + 45 * 60_000);

    return [
        {
            ...ev(0, '00:00', '23:59', 'Дежурство по релизу'),
            isAllDay: true,
            showAs: 'free',
            start: at(0, '00:00'),
            end: at(1, '00:00'),
        },
        {
            ...ev(0, '00:00', '23:59', 'Отпуск: Павел Никитин'),
            isAllDay: true,
            showAs: 'free',
            start: at(0, '00:00'),
            end: at(3, '00:00'),
        },
        ev(0, '09:00', '09:30', 'Стендап команды', {
            organizer: 'Мария Соколова',
            joinUrl: teams,
            platform: 'teams',
            isRecurring: true,
        }),
        ev(0, '09:30', '10:30', 'Планирование спринта', {
            organizer: 'Алексей Петров',
            joinUrl: teams,
            platform: 'teams',
        }),
        ev(0, '10:00', '11:00', 'Архитектурный комитет', {
            organizer: 'Дмитрий Орлов',
            joinUrl: zoom,
            platform: 'zoom',
            responseType: 'tentative',
        }),
        ev(0, soon, soonEnd, 'Дизайн-ревью: новый онбординг', {
            organizer: 'Иван Иванов',
            organizerEmail: 'ivan@example.com',
            hasAttachments: true,
            joinUrl: teams,
            platform: 'teams',
            location: 'Переговорная «Байкал» / Teams',
            bodyPreview: 'Смотрим макеты нового онбординга, решаем по экрану выбора тарифа.',
        }),
        ev(0, '12:00', '13:00', 'Интервью: iOS-разработчик', {
            isOrganizer: true,
            responseType: 'organizer',
            joinUrl: ktalk,
            platform: 'ktalk',
        }),
        ev(0, '12:00', '12:30', 'Синк с мобильной командой', {
            organizer: 'Сергей Морозов',
            joinUrl: zoom,
            platform: 'zoom',
        }),
        ev(0, '13:30', '14:30', 'Демо релиза 1.2', {
            organizer: 'Павел Никитин',
            joinUrl: ktalk,
            platform: 'ktalk',
            categories: ['Красная категория', 'Product'],
            categoryPresets: [0, 7],
        }),
        ev(0, '14:30', '15:00', 'Кофе с Анной', { organizer: 'Анна Лебедева' }),
        ev(0, '16:00', '16:30', 'Отменено: Ретро', {
            organizer: 'Мария Соколова',
            isCancelled: true,
        }),
        ev(1, '11:00', '12:00', 'Квартальное планирование', {
            organizer: 'Ольга Васильева',
            joinUrl: teams,
            platform: 'teams',
            responseType: 'notResponded',
        }),
        ev(1, '11:30', '12:30', 'Синк по бюджету', {
            organizer: 'Сергей Морозов',
            joinUrl: zoom,
            platform: 'zoom',
        }),
        ev(1, '12:30', '14:00', 'Воркшоп: целевая архитектура', { organizer: 'Дмитрий Орлов' }),
        ev(2, '15:00', '15:45', 'Обзор метрик воронки', {
            organizer: 'Екатерина Белова',
            joinUrl: zoom,
            platform: 'zoom',
            responseType: 'notResponded',
        }),
        ev(1, '10:00', '10:15', 'Стендап команды', {
            isOrganizer: true,
            responseType: 'organizer',
            joinUrl: teams,
            platform: 'teams',
            isRecurring: true,
        }),
        ev(-1, '10:00', '10:15', 'Стендап команды', {
            organizer: 'Мария Соколова',
            joinUrl: teams,
            platform: 'teams',
            isRecurring: true,
        }),
    ];
}

export const demoAttachments = [
    {
        id: 'demo-outline',
        name: 'Review.txt',
        contentType: 'text/plain',
        text: 'Design review\n1. Welcome screen\n2. Plan selection\n3. Next steps',
    },
    {
        id: 'demo-checklist',
        name: 'Checklist.csv',
        contentType: 'text/csv',
        text: 'Screen,Status\nWelcome,Ready\nPlans,Review',
    },
];

export function demoDetails(
    e: CalendarEvent,
    text: (label: string) => string = (label) => label,
): EventDetails {
    return {
        ...(e.hasAttachments
            ? {
                  attachments: demoAttachments.map(({ id, name, contentType, text: contents }) => ({
                      id,
                      name,
                      contentType,
                      size: contents.length,
                  })),
                  agenda: [
                      { tag: 'p' as const, children: [e.bodyPreview ?? ''] },
                      { tag: 'strong' as const, children: [text('Повестка:')] },
                      {
                          tag: 'ul' as const,
                          children: ['Статус по задачам', 'Риски релиза', 'Следующие шаги'].map(
                              (label) => ({ tag: 'li' as const, children: [text(label)] }),
                          ),
                      },
                      { tag: 'p' as const, children: [`${text('Ссылка:')} ${e.joinUrl ?? '—'}`] },
                  ],
              }
            : {}),
        attendees: [
            {
                name: e.organizer ?? text('Дмитрий Боровский'),
                kind: 'required',
                response: 'organizer',
            },
            {
                name: text('Мария Соколова'),
                email: 'm.sokolova@example.com',
                kind: 'required',
                response: 'accepted',
            },
            {
                name: text('Алексей Петров'),
                email: 'a.petrov@example.com',
                kind: 'required',
                response: 'tentative',
            },
            {
                name: text('Никита Фролов'),
                email: 'n.frolov@example.com',
                kind: 'optional',
                response: 'notResponded',
            },
        ],
        bodyText: `${
            e.bodyPreview ?? text('Повестка встречи.')
        }\n\n${text('Повестка:')}\n• ${text('Статус по задачам')}\n• ${text('Риски релиза')}\n• ${text('Следующие шаги')}\n\n${text('Ссылка:')} ${
            e.joinUrl ?? '—'
        }`,
    };
}

/** Fictional directory, organization chart and contact profile live in their own module. */
export { demoOrg, demoProfile } from './demo-directory';

/** The demo people whose name or address contains the query, at most 8. */
export function demoPeople(
    query: string,
    text: (label: string) => string = (label) => label,
): PersonSuggestion[] {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return DEMO_PEOPLE.map((person) => ({ ...person, name: text(person.name) }))
        .filter((person) => `${person.name} ${person.email}`.toLowerCase().includes(q))
        .slice(0, 8);
}
