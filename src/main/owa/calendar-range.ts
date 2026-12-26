import { MAX_CALENDAR_EVENTS } from '../../shared/limits';
import { type CalendarEvent } from '../../shared/types';

import { jsonObject as obj } from './bounded-json';
import { OwaError } from './errors';
import { mapCalendarItem } from './parse';
import { owaLocalDate } from './payloads';

const MAX_QUERIES = 15;
const MAX_EVENTS_PER_RESPONSE = 3000;

/** The same calendar query may fit if it is split into smaller date ranges. */
export class CalendarViewLimitError extends OwaError {
    constructor() {
        super('server', 'Exchange вернул неполный календарь. Сократите диапазон дат');
    }
}

export async function loadCalendarRange(
    start: Date,
    end: Date,
    fetchSlice: (start: Date, end: Date) => Promise<CalendarEvent[]>,
): Promise<CalendarEvent[]> {
    const events = new Map<string, CalendarEvent>();
    let queries = 0;

    async function collect(from: Date, until: Date): Promise<void> {
        queries += 1;
        if (queries > MAX_QUERIES) throw new CalendarViewLimitError();

        let page: CalendarEvent[];
        try {
            page = await fetchSlice(from, until);
        } catch (error) {
            if (!(error instanceof CalendarViewLimitError)) throw error;
            // OWA uses wall-clock timestamps at second precision. An ambiguous split must still
            // strictly shrink both requests after formatting.
            const middle = new Date(Math.floor((from.getTime() + until.getTime()) / 2000) * 1000);
            if (
                owaLocalDate(middle) <= owaLocalDate(from) ||
                owaLocalDate(middle) >= owaLocalDate(until)
            )
                throw error;
            await collect(from, middle);
            await collect(middle, until);
            return;
        }

        for (const event of page) {
            // Meetings spanning the split can appear in both answers.
            events.set(JSON.stringify([event.id, event.start]), event);
            if (events.size > MAX_CALENDAR_EVENTS) throw new CalendarViewLimitError();
        }
    }

    await collect(start, end);
    return [...events.values()].toSorted((a, b) => a.start.localeCompare(b.start));
}

export function parseCalendarView(json: unknown, timezoneId?: string): CalendarEvent[] {
    const body = obj(obj(json)?.Body);
    if (body?.ResponseCode === 'ErrorServerBusy')
        throw new OwaError('server', 'Exchange временно перегружен', undefined, 'ErrorServerBusy');
    if (
        body?.ResponseCode === 'ErrorCalendarViewRangeTooBig' ||
        body?.ResponseCode === 'ErrorExceededFindCountLimit'
    )
        throw new CalendarViewLimitError();

    if (
        !body ||
        (body.ResponseClass !== undefined && body.ResponseClass !== 'Success') ||
        (body.ResponseCode !== undefined && body.ResponseCode !== 'NoError') ||
        !Array.isArray(body.Items)
    )
        throw new OwaError('server', 'Exchange вернул некорректный ответ календаря');

    if (
        body.IncludesLastItemInRange === false ||
        (typeof body.TotalItemsInView === 'number' && body.TotalItemsInView > body.Items.length) ||
        body.Items.length > MAX_EVENTS_PER_RESPONSE ||
        (body.Items.length === MAX_EVENTS_PER_RESPONSE && body.IncludesLastItemInRange !== true)
    )
        throw new CalendarViewLimitError();

    return body.Items.map((item: unknown) => {
        const event = mapCalendarItem(item, timezoneId);
        if (!event) throw new OwaError('server', 'Exchange вернул неполные данные о встречах');
        return event;
    });
}
