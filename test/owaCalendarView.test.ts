import { expect, it } from 'vitest';

import {
    CalendarViewLimitError,
    loadCalendarRange,
    parseCalendarView,
} from '../src/main/owa/calendar-range';
import { mapCalendarItem } from '../src/main/owa/parse';
import { calendarViewPayload } from '../src/main/owa/payloads';

const base = {
    ItemId: { Id: 'AAMk1', ChangeKey: 'DwAA' },
    Subject: 'Синк',
    Start: '2026-10-07T10:00:00+03:00',
    End: '2026-10-07T10:30:00+03:00',
};

it('distinguishes empty calendars, malformed items and incomplete responses', () => {
    expect(parseCalendarView({ Body: { Items: [] } })).toEqual([]);
    expect(parseCalendarView({ Body: { Items: [base] } })).toHaveLength(1);
    expect(() => parseCalendarView({})).toThrow('некорректный ответ');
    expect(() => parseCalendarView({ Body: { ResponseClass: 'Error', Items: [] } })).toThrow(
        'некорректный ответ',
    );
    expect(() => parseCalendarView({ Body: { Items: [base, { Subject: 'no dates' }] } })).toThrow(
        'неполные данные',
    );
    expect(() =>
        parseCalendarView({ Body: { Items: [base], IncludesLastItemInRange: false } }),
    ).toThrow(CalendarViewLimitError);
});

it('splits incomplete ranges and deduplicates meetings crossing the split', async () => {
    const start = new Date(2026, 0, 1);
    const middle = new Date(2026, 0, 2);
    const end = new Date(2026, 0, 3);
    const crossing = mapCalendarItem(base)!;
    const another = { ...crossing, id: 'second' };
    const ranges: Array<[Date, Date]> = [];
    const events = await loadCalendarRange(start, end, async (from, until) => {
        ranges.push([from, until]);
        if (+from === +start && +until === +end) throw new CalendarViewLimitError();
        return +until === +middle ? [crossing] : [crossing, another];
    });

    expect(ranges).toEqual([
        [start, end],
        [start, middle],
        [middle, end],
    ]);
    expect(events).toEqual([crossing, another]);
});

it('rejects a partial result when a later slice is malformed or cannot be narrowed', async () => {
    const start = new Date(2026, 0, 1);
    const end = new Date(start.getTime() + 2000);
    const invalid = new Error('Invalid reply');
    await expect(
        loadCalendarRange(start, end, async (from, until) => {
            if (+from !== +start) throw invalid;
            if (+until === +end) throw new CalendarViewLimitError();
            return [mapCalendarItem(base)!];
        }),
    ).rejects.toThrow(invalid);

    await expect(
        loadCalendarRange(start, end, async () => {
            throw new CalendarViewLimitError();
        }),
    ).rejects.toThrow(CalendarViewLimitError);
});

it('keeps read boundaries and offsetless responses in UTC if the local zone is unsupported', () => {
    const request = calendarViewPayload(new Date(base.Start), new Date(base.End), 'UTC');
    expect(request.Body.RangeStart).toBe('2026-10-07T07:00:00');
    const [item] = parseCalendarView(
        { Body: { Items: [{ ...base, Start: '2026-10-07T07:00:00' }] } },
        'UTC',
    );
    expect(item.start).toBe('2026-10-07T07:00:00.000Z');
    expect(item.end).toBe('2026-10-07T07:30:00.000Z');
});
