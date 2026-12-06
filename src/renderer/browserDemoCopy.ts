import { type Lang } from '../shared/i18n';
import { type CalendarEvent, type PersonAvailability } from '../shared/types';

// These labels belong to fictional fixtures, rather than the customer's meetings or notes.
const english = new Map([
    ['Дежурство по релизу', 'Release on-call'],
    ['Отпуск: Павел Никитин', 'On vacation: Paul Nikitin'],
    ['Стендап команды', 'Team stand-up'],
    ['Планирование спринта', 'Sprint planning'],
    ['Архитектурный комитет', 'Architecture committee'],
    ['Дизайн-ревью: новый онбординг', 'Design review: new onboarding'],
    ['Интервью: iOS-разработчик', 'Interview: iOS developer'],
    ['Синк с мобильной командой', 'Mobile team sync'],
    ['Демо релиза 1.2', 'Release 1.2 demo'],
    ['Красная категория', 'Red category'],
    ['Кофе с Анной', 'Coffee with Anna'],
    ['Отменено: Ретро', 'Canceled: retrospective'],
    ['Квартальное планирование', 'Quarterly planning'],
    ['Синк по бюджету', 'Budget sync'],
    ['Воркшоп: целевая архитектура', 'Target architecture workshop'],
    ['Обзор метрик воронки', 'Funnel metrics review'],
    ['Иван Иванов', 'Ivan Ivanov'],
    ['Иван Петров', 'Ivan Petrov'],
    ['Мария Соколова', 'Maria Sokolova'],
    ['Алексей Петров', 'Alex Petrov'],
    ['Никита Фролов', 'Nikita Frolov'],
    ['Ольга Васильева', 'Olga Vasilieva'],
    ['Екатерина Белова', 'Kate Belova'],
    ['Сергей Морозов', 'Sergei Morozov'],
    ['Павел Никитин', 'Paul Nikitin'],
    ['Анна Лебедева', 'Anna Lebedeva'],
    ['Дмитрий Орлов', 'Dmitry Orlov'],
    ['Игорь Иванченко', 'Igor Ivanchenko'],
    ['Дмитрий Боровский', 'Dmitry Borovsky'],
    ['Переговорная «Байкал» / Teams', 'Baikal meeting room / Teams'],
    ['Переговорная «Байкал», 5 этаж', 'Baikal meeting room, fifth floor'],
    ['Переговорная «Ладога», 3 этаж', 'Ladoga meeting room, third floor'],
    ['Кофепоинт у лифтов', 'Coffee station by the elevators'],
    [
        'Смотрим макеты нового онбординга, решаем по экрану выбора тарифа.',
        'Review the new onboarding mockups and make decisions about the plan selection screen.',
    ],
    ['Повестка встречи.', 'Meeting agenda.'],
    ['Повестка:', 'Agenda:'],
    ['Статус по задачам', 'Task updates'],
    ['Риски релиза', 'Release risks'],
    ['Следующие шаги', 'Next steps'],
    ['Ссылка:', 'Link:'],
    ['Планерка', 'Team planning'],
    ['Ревью дизайна', 'Design review'],
    ['Созвон с заказчиком', 'Client call'],
    ['Синк по релизу', 'Release sync'],
    ['Собеседование', 'Interview'],
    ['Обучение', 'Training'],
    ['Демо', 'Demo'],
    ['Бюджет', 'Budget'],
    ['Ретроспектива', 'Retrospective'],
    ['Разбор инцидента', 'Incident review'],
    ['Отпуск', 'Vacation'],
    ['Обзор метрик', 'Metrics review'],
    ['Бюджет направления', 'Department budget'],
    ['Интервью: фронтенд-разработчик', 'Interview: front-end developer'],
    ['Продуктовый комитет', 'Product committee'],
    ['Обучение: доступность интерфейсов', 'Training: interface accessibility'],
    ['Отменено: Ретроспектива', 'Canceled: retrospective'],
    ['Открытый разговор', 'Open discussion'],
    ['Дизайн', 'Design'],
    ['Проверить макеты онбординга', 'Review the onboarding mockups'],
    ['Согласовать текст на экране тарифа', 'Approve the plan selection copy'],
    ['Обсудить цели спринта и распределить задачи.', 'Discuss sprint goals and assign tasks.'],
    [
        'Сервер недоступен — возможно, выключен VPN',
        'The server is unreachable. Check whether your VPN is connected.',
    ],
    ['Демо-режим: подключение не проверялось', 'Demo mode: the connection was not tested'],
    [
        'Exchange не принял адреса получателей. Проверьте их',
        'Exchange did not accept the recipient addresses. Check the addresses and try again.',
    ],
]);

export type DemoText = (text: string) => string;

export function demoText(lang: Lang): DemoText {
    return lang === 'en' ? (text) => english.get(text) ?? text : (text) => text;
}

/** Apply translated labels only while these fields still match the original fixture. */
export function localizedEvent(
    event: CalendarEvent,
    fixture: CalendarEvent | undefined,
    text: DemoText,
): CalendarEvent {
    if (!fixture) return event;
    const label = (value: string | undefined, source: string | undefined) =>
        value !== undefined && value === source ? text(value) : value;
    return {
        ...event,
        title: event.title === fixture.title ? text(event.title) : event.title,
        organizer: label(event.organizer, fixture.organizer),
        location: label(event.location, fixture.location),
        bodyPreview: label(event.bodyPreview, fixture.bodyPreview),
        categories: event.categories.map((category) =>
            fixture.categories.includes(category) ? text(category) : category,
        ),
    };
}

export function localizedAvailability(
    person: PersonAvailability,
    text: DemoText,
): PersonAvailability {
    return {
        ...person,
        events: person.events?.map((event) => ({
            ...event,
            subject: event.subject === undefined ? undefined : text(event.subject),
        })),
    };
}
