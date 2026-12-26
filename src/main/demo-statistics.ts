import {
    type CalendarEvent,
    type MeetingPlatform,
    type PersonSuggestion,
    type StatsRequest,
} from '../shared/types';

import { fnv } from './demo-availability';
import { ktalk, teams, zoom } from './demo-links';

// ---------- Meeting statistics ----------

/** The fictional colleagues whose meetings fill the statistics period, with their platforms. */
const STATS_CAST: Array<{ who: PersonSuggestion; url?: string; platform: MeetingPlatform }> = [
    {
        who: { name: 'Мария Соколова', email: 'm.sokolova@example.com' },
        url: teams,
        platform: 'teams',
    },
    {
        who: { name: 'Алексей Петров', email: 'a.petrov@example.com' },
        url: teams,
        platform: 'teams',
    },
    {
        who: { name: 'Ольга Васильева', email: 'o.vasilieva@example.com' },
        url: zoom,
        platform: 'zoom',
    },
    {
        who: { name: 'Сергей Морозов', email: 's.morozov@example.com' },
        url: ktalk,
        platform: 'ktalk',
    },
    { who: { name: 'Екатерина Белова', email: 'e.belova@example.com' }, platform: 'generic' },
    { who: { name: 'Павел Никитин', email: 'p.nikitin@example.com' }, url: zoom, platform: 'zoom' },
];

const STATS_TITLES = [
    'Синк по релизу',
    'Разбор инцидента',
    'Ревью дизайна',
    'Планирование спринта',
    'Обзор метрик',
    'Созвон с заказчиком',
    'Бюджет направления',
    'Архитектурный комитет',
];

const STATS_LENGTHS = [30, 60, 45, 90];

/**
 * Fictional meetings for one statistics period: deterministic (the same period always gives the
 * same numbers), no Exchange and no network. The week holds what makes the window interesting —
 * meetings back to back, an all-day duty that must not turn into 24 hours, a cancelled and a
 * declined one that must not count, calls on several platforms and meetings of the person's own.
 */
export function demoStatsEvents(req: StatsRequest): CalendarEvent[] {
    const periodStart = Date.parse(req.start);
    const periodEnd = Date.parse(req.end);
    if (Number.isNaN(periodStart) || Number.isNaN(periodEnd) || periodEnd <= periodStart) return [];
    const out: CalendarEvent[] = [];
    let seq = 0;

    const add = (
        from: number,
        minutes: number,
        title: string,
        cast: number | null,
        extra: Partial<CalendarEvent> = {},
    ) => {
        const to = from + minutes * 60_000;
        if (from >= periodEnd || to <= periodStart) return;
        const member = cast === null ? undefined : STATS_CAST[cast % STATS_CAST.length];
        seq += 1;
        out.push({
            id: `demo-stats-${seq}`,
            changeKey: `ck-stats-${seq}`,
            title,
            start: new Date(from).toISOString(),
            end: new Date(to).toISOString(),
            isAllDay: false,
            organizer: member?.who.name,
            organizerEmail: member?.who.email,
            joinUrl: member?.url,
            platform: member?.url ? member.platform : 'generic',
            isCancelled: false,
            // No organizer in the cast means the person runs the meeting themselves.
            isOrganizer: !member,
            responseType: member ? 'accepted' : 'organizer',
            categories: [],
            isRecurring: false,
            ...extra,
        });
    };

    const first = new Date(periodStart);
    for (
        let day = new Date(first.getFullYear(), first.getMonth(), first.getDate());
        day.getTime() < periodEnd;
        day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
    ) {
        const weekday = day.getDay();
        if (weekday === 0 || weekday === 6) continue;
        const atMinutes = (minutes: number) =>
            new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes).getTime();
        const h = fnv(`stats|${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`);

        add(atMinutes(9 * 60 + 30), 15, 'Стендап команды', 0, { isRecurring: true });
        // A chain from 11:00: some meetings begin the moment the previous one ends, which is what the
        // "back to back" number counts.
        let minute = 11 * 60;
        const blocks = 2 + (h % 3);
        for (let j = 0; j < blocks; j++) {
            // eslint-disable-next-line no-bitwise -- Extract unsigned 32-bit FNV hash bits to preserve the deterministic demo dataset.
            const hj = h >>> (3 * j);
            const length = STATS_LENGTHS[hj % STATS_LENGTHS.length];
            // eslint-disable-next-line no-bitwise -- Extract unsigned 32-bit FNV hash bits to preserve the deterministic demo dataset.
            if (j > 0) minute += ((hj >>> 2) % 3) * 30;
            if (minute + length > 19 * 60) break;
            add(
                atMinutes(minute),
                length,
                // eslint-disable-next-line no-bitwise -- Extract unsigned 32-bit FNV hash bits to preserve the deterministic demo dataset.
                STATS_TITLES[(hj >>> 4) % STATS_TITLES.length],
                // eslint-disable-next-line no-bitwise -- Extract unsigned 32-bit FNV hash bits to preserve the deterministic demo dataset.
                1 + ((hj >>> 6) % (STATS_CAST.length - 1)),
            );
            minute += length;
        }
        if (weekday === 2)
            add(atMinutes(16 * 60), 60, 'Интервью: фронтенд-разработчик', null, {
                joinUrl: ktalk,
                platform: 'ktalk',
            });
        if (weekday === 1)
            add(atMinutes(15 * 60), 45, 'Продуктовый комитет', 2, { responseType: 'tentative' });
        if (weekday === 3)
            add(atMinutes(17 * 60), 30, 'Обучение: доступность интерфейсов', 5, {
                responseType: 'notResponded',
            });
        if (weekday === 4) add(atMinutes(12 * 60), 30, 'Отменено: Ретроспектива', 3);
        if (weekday === 5)
            add(atMinutes(13 * 60), 60, 'Открытый разговор', 4, { responseType: 'declined' });
        // Duty is an all-day entry over two days: it counts as days, never as 48 hours.
        if (weekday === 1 && h % 2 === 0) {
            const from = atMinutes(0);
            seq += 1;
            out.push({
                id: `demo-stats-${seq}`,
                changeKey: `ck-stats-${seq}`,
                title: 'Дежурство по релизу',
                start: new Date(from).toISOString(),
                end: new Date(
                    new Date(day.getFullYear(), day.getMonth(), day.getDate() + 2),
                ).toISOString(),
                isAllDay: true,
                platform: 'generic',
                isCancelled: false,
                isOrganizer: true,
                responseType: 'organizer',
                categories: [],
                isRecurring: false,
            });
        }
    }
    return out;
}
