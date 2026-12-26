import { type CreateMeetingInput } from './types';

export interface MeetingOptions {
    isAllDay?: boolean;
    showAs?: ShowAs;
    isPrivate?: boolean;
}

export const SHOW_AS = ['free', 'tentative', 'busy', 'oof'] as const;
export type ShowAs = (typeof SHOW_AS)[number];
export const EXCHANGE_SHOW_AS: Record<ShowAs, string> = {
    free: 'Free',
    tentative: 'Tentative',
    busy: 'Busy',
    oof: 'OOF',
};

export function readShowAs(value: unknown): ShowAs | undefined {
    return SHOW_AS.find((key) => key === value || EXCHANGE_SHOW_AS[key] === value);
}

export function showAsLabel(value: ShowAs | undefined, lang: string): string {
    return lang === 'ru'
        ? { free: 'Свободен', tentative: 'Под вопросом', busy: 'Занят', oof: 'Нет на работе' }[
              value ?? 'busy'
          ]
        : { free: 'Free', tentative: 'Tentative', busy: 'Busy', oof: 'Out of office' }[
              value ?? 'busy'
          ];
}

/** Local date boundaries, end exclusive. Calendar days survive daylight saving changes. */
export function allDayRange(first: string, last: string): { start: Date; end: Date } | null {
    const date = (value: string) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
        const [year, month, day] = value.split('-').map(Number);
        const result = new Date(year, month - 1, day);
        return result.getFullYear() === year &&
            result.getMonth() === month - 1 &&
            result.getDate() === day
            ? result
            : null;
    };
    const start = date(first);
    const end = date(last);
    if (!start || !end || end < start) return null;
    end.setDate(end.getDate() + 1);
    return { start, end };
}

export function parseMeetingOptions(raw: Record<string, unknown>) {
    const options: Pick<CreateMeetingInput, 'isAllDay' | 'showAs' | 'isPrivate'> = {};
    for (const key of ['isAllDay', 'isPrivate'] as const) {
        if (raw[key] === undefined) continue;
        if (typeof raw[key] !== 'boolean') {
            throw new TypeError('Недопустимый параметр встречи');
        }
        options[key] = raw[key];
    }
    if (raw.showAs !== undefined) {
        const status = readShowAs(raw.showAs);
        if (!status) {
            throw new Error('Недопустимый статус занятости');
        }
        options.showAs = status;
    }
    return options;
}

export function allDayWhen(start: string, end: string, lang: string, timeZone?: string): string {
    const format = (instant: number) =>
        new Date(instant).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone,
        });
    const first = format(Date.parse(start));
    const last = format(Date.parse(end) - 1);
    return `${first === last ? first : `${first} – ${last}`} · ${lang === 'ru' ? 'Весь день' : 'All day'}`;
}

export function allDayLength(start: number, end: number): number {
    const calendarDay = (instant: number) => {
        const date = new Date(instant);
        return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    };
    return (calendarDay(end) - calendarDay(start)) / 86_400_000;
}
