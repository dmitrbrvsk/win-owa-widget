import { describe, expect, it } from 'vitest';

import { mapCalendarItem } from '../src/main/owa/parse';
import {
    defaultSlot,
    endsNextDay,
    localDate,
    localPeople,
    matchPeople,
    mergeSuggestions,
    shiftTime,
    slotFromPrefill,
    slotMinutes,
    slotRange,
    withDuration,
    withEnd,
    withStart,
} from '../src/shared/meeting-form';
import { sanitizeEvents } from '../src/shared/validate';

describe('form dates and times', () => {
    const at = (h: number, m: number, d = 7) => new Date(2026, 9, d, h, m);

    it('reads local dates and refuses ones that do not exist', () => {
        expect(localDate('2026-10-07', '10:30')).toEqual(at(10, 30));
        expect(localDate('2026-10-07', '23:30', 1)).toEqual(at(23, 30, 8));
        for (const [d, t] of [
            ['2026-02-31', '10:00'],
            ['2026-13-01', '10:00'],
            ['2026-10-07', '24:00'],
            ['2026-10-07', '10:60'],
            ['2026-10-07', ''],
            ['', '10:00'],
            ['2026-10-7', '10:00'],
            ['2026-10-07', '9:00'],
        ])
            expect(localDate(d, t), `${d} ${t}`).toBeNull();
    });

    it('puts an end earlier than the start on the next day, and refuses an equal one', () => {
        const r = slotRange({ date: '2026-10-07', start: '23:30', end: '00:30' })!;
        expect(r.start).toEqual(at(23, 30));
        expect(r.end).toEqual(at(0, 30, 8));
        expect(slotMinutes({ date: '2026-10-07', start: '23:30', end: '00:30' })).toBe(60);
        expect(endsNextDay({ date: '2026-10-07', start: '23:30', end: '00:30' })).toBe(true);
        expect(endsNextDay({ date: '2026-10-07', start: '10:00', end: '11:00' })).toBe(false);
        expect(slotRange({ date: '2026-10-07', start: '10:00', end: '10:00' })).toBeNull();
        expect(slotRange({ date: '2026-10-07', start: '', end: '10:00' })).toBeNull();
        expect(slotMinutes({ date: '2026-10-07', start: '10:00', end: '11:45' })).toBe(105);
    });

    it('wraps times around midnight', () => {
        expect(shiftTime('23:30', 60)).toBe('00:30');
        expect(shiftTime('00:10', -20)).toBe('23:50');
        expect(shiftTime('10:00', 45)).toBe('10:45');
        expect(shiftTime('', 45)).toBe('');
    });

    it('offers the next half hour, and tomorrow morning late in the evening', () => {
        expect(defaultSlot(at(10, 12))).toEqual({
            date: '2026-10-07',
            start: '10:30',
            end: '11:00',
            duration: 30,
        });
        expect(defaultSlot(at(10, 30))).toEqual({
            date: '2026-10-07',
            start: '11:00',
            end: '11:30',
            duration: 30,
        });
        expect(defaultSlot(at(0, 0)).start).toBe('09:00');
        expect(defaultSlot(at(23, 29), { workdayStartHour: 0, workdayEndHour: 24 })).toEqual({
            date: '2026-10-07',
            start: '23:30',
            end: '00:00',
            duration: 30,
        });
        expect(defaultSlot(at(23, 40))).toEqual({
            date: '2026-10-08',
            start: '09:00',
            end: '09:30',
            duration: 30,
        });
    });

    it('uses the configured workday and skips the weekend only for implicit starts', () => {
        const hours = { workdayStartHour: 7, workdayEndHour: 16 };
        expect(defaultSlot(at(15, 29, 9), hours)).toMatchObject({
            date: '2026-10-09',
            start: '15:30',
            end: '16:00',
        });
        for (const date of [
            at(15, 30, 9),
            at(22, 0, 9),
            at(8, 0, 10),
            at(11, 30, 11),
            at(5, 55, 12),
        ]) {
            expect(defaultSlot(date, hours)).toMatchObject({
                date: '2026-10-12',
                start: '07:00',
                end: '07:30',
            });
        }
        expect(
            slotFromPrefill({ start: at(21, 15, 10).toISOString() }, at(15, 50, 9), hours),
        ).toMatchObject({ date: '2026-10-10', start: '21:15' });
    });

    it('makes the end follow the start, and the quick buttons set the length', () => {
        const s = { date: '2026-10-07', start: '10:00', end: '10:30', duration: 30 };
        expect(withStart(s, '14:00')).toMatchObject({ start: '14:00', end: '14:30' });
        expect(withDuration(s, 45)).toMatchObject({ end: '10:45', duration: 45 });
        // the length chosen by hand is kept when the start moves
        const longer = withEnd(s, '11:15');
        expect(longer.duration).toBe(75);
        expect(withStart(longer, '16:00')).toMatchObject({ start: '16:00', end: '17:15' });
        // late start: the end crosses midnight
        expect(withStart(withDuration(s, 60), '23:30')).toMatchObject({
            start: '23:30',
            end: '00:30',
        });
        // an emptied start field does not lose the length
        const blank = withStart(s, '');
        expect(withStart(blank, '09:00')).toMatchObject({ start: '09:00', end: '09:30' });
    });

    it('starts from a prefill', () => {
        const p = slotFromPrefill(
            { start: at(14, 0, 9).toISOString(), end: at(14, 45, 9).toISOString() },
            at(10, 0),
        );
        expect(p).toEqual({ date: '2026-10-09', start: '14:00', end: '14:45', duration: 45 });
        expect(slotFromPrefill({ start: at(14, 0, 9).toISOString() }, at(10, 0)).duration).toBe(30);
        expect(slotFromPrefill({}, at(10, 12)).start).toBe('10:30');
        expect(slotFromPrefill({ start: 'garbage' }, at(10, 12)).start).toBe('10:30');
        // a day or more keeps its length; a reversed range gets the default
        expect(
            slotFromPrefill(
                { start: at(9, 0).toISOString(), end: at(9, 0, 9).toISOString() },
                at(8, 0),
            ).duration,
        ).toBe(2880);
        expect(
            slotFromPrefill(
                { start: at(9, 0).toISOString(), end: at(8, 0).toISOString() },
                at(8, 0),
            ).duration,
        ).toBe(30);
    });
});

describe('suggestions', () => {
    const ev = (organizer: string, organizerEmail?: string) =>
        ({ organizer, organizerEmail }) as never;
    const people = [
        { name: 'Иван Иванов', email: 'i.ivanov@example.com' },
        { name: 'Мария Соколова', email: 'm.sokolova@example.com' },
        { name: 'Алексей Петров', email: 'a.petrov@example.com' },
    ];

    it('collects organizers with an address, most frequent first', () => {
        const list = localPeople([
            ev('Мария Соколова', 'm.sokolova@example.com'),
            ev('Иван Иванов', 'i.ivanov@example.com'),
            ev('Мария Соколова', 'M.Sokolova@example.com'),
            ev('Без адреса'),
            ev('Аноним'),
        ]);
        expect(list).toEqual([
            { name: 'Мария Соколова', email: 'm.sokolova@example.com' },
            { name: 'Иван Иванов', email: 'i.ivanov@example.com' },
        ]);
    });

    it('matches name or address, needs two characters and skips people already added', () => {
        expect(matchPeople(people, 'ив', new Set(), 8).map((p) => p.name)).toEqual(['Иван Иванов']);
        expect(matchPeople(people, 'petrov', new Set(), 8).map((p) => p.name)).toEqual([
            'Алексей Петров',
        ]);
        expect(matchPeople(people, 'и', new Set(), 8)).toEqual([]);
        expect(matchPeople(people, 'ив', new Set(['i.ivanov@example.com']), 8)).toEqual([]);
        expect(matchPeople(people, 'example', new Set(), 2)).toHaveLength(2);
    });

    it('merges meetings first, then the directory, without repeats, at most 8', () => {
        const remote = [
            { name: 'Иван И.', email: 'I.IVANOV@example.com' },
            ...Array.from({ length: 20 }, (_, i) => ({
                name: `Р${i}`,
                email: `r${i}@example.com`,
            })),
        ];
        const merged = mergeSuggestions([people[0]], remote, new Set(['r0@example.com']));
        expect(merged).toHaveLength(8);
        expect(merged[0]).toEqual(people[0]);
        expect(
            merged.map((p) => p.email.toLowerCase()).filter((e) => e === 'i.ivanov@example.com'),
        ).toHaveLength(1);
        expect(merged.some((p) => p.email === 'r0@example.com')).toBe(false);
    });
});

describe('organizer address from the calendar', () => {
    const base = {
        ItemId: { Id: 'A', ChangeKey: 'K' },
        Subject: 'Синк',
        Start: '2026-10-07T10:00:00+03:00',
        End: '2026-10-07T10:30:00+03:00',
    };

    it('keeps an SMTP address and drops anything else', () => {
        const mailbox = (box: object) =>
            mapCalendarItem({ ...base, Organizer: { Mailbox: { Name: 'Иван Иванов', ...box } } })!;
        expect(
            mailbox({ EmailAddress: 'i.ivanov@example.com', RoutingType: 'SMTP' }).organizerEmail,
        ).toBe('i.ivanov@example.com');
        expect(mailbox({ EmailAddress: 'i.ivanov@example.com' }).organizerEmail).toBe(
            'i.ivanov@example.com',
        );
        expect(
            mailbox({ EmailAddress: '/o=Corp/cn=ivanov', RoutingType: 'EX' }).organizerEmail,
        ).toBeUndefined();
        expect(
            mailbox({ EmailAddress: 'a@x.ru\nBcc: b@x.ru', RoutingType: 'SMTP' }).organizerEmail,
        ).toBeUndefined();
        expect(mailbox({}).organizerEmail).toBeUndefined();
        expect(mapCalendarItem(base)!.organizerEmail).toBeUndefined();
    });

    it('survives the cache round trip, validated again', () => {
        const e = mapCalendarItem({
            ...base,
            Organizer: { Mailbox: { Name: 'Иван Иванов', EmailAddress: 'i.ivanov@example.com' } },
        })!;
        expect(sanitizeEvents([e])[0].organizerEmail).toBe('i.ivanov@example.com');
        expect(
            sanitizeEvents([{ ...e, organizerEmail: 'x@y.ru\nBcc: z@y.ru' }])[0].organizerEmail,
        ).toBeUndefined();
        expect(sanitizeEvents([{ ...e, organizerEmail: 5 }])[0].organizerEmail).toBeUndefined();
    });
});
