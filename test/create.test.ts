import { describe, expect, it } from 'vitest';

import { parseCreateMeeting } from '../src/shared/validate';

import { NOW, valid } from './createFixtures';

describe('parseCreateMeeting', () => {
    it('accepts a normal meeting and rebuilds it field by field', () => {
        const m = parseCreateMeeting(
            {
                ...valid({
                    start: '2026-10-08T10:00:00+03:00',
                    end: '2026-10-08T10:30:00+03:00',
                    evil: 'x',
                    __proto__: { polluted: 1 },
                }),
            },
            NOW,
        );
        expect(m).toEqual({
            title: 'Синк по релизу',
            start: '2026-10-08T07:00:00.000Z',
            end: '2026-10-08T07:30:00.000Z',
            requiredAttendees: ['i.ivanov@example.com'],
            optionalAttendees: [],
            location: '',
            body: '',
            recurrence: { kind: 'none' },
        });
        expect(Object.keys(m).toSorted()).toEqual([
            'body',
            'end',
            'location',
            'optionalAttendees',
            'recurrence',
            'requiredAttendees',
            'start',
            'title',
        ]);
    });

    it('trims, removes repeats across both lists and prefers required', () => {
        const m = parseCreateMeeting(
            valid({
                title: '  Ретро  ',
                requiredAttendees: [' A@x.ru ', 'a@X.ru', 'b@x.ru'],
                optionalAttendees: ['B@x.ru', 'c@x.ru', 'C@x.ru'],
            }),
            NOW,
        );
        expect(m.title).toBe('Ретро');
        expect(m.requiredAttendees).toEqual(['A@x.ru', 'b@x.ru']);
        expect(m.optionalAttendees).toEqual(['c@x.ru']);
    });

    it('allows a meeting with nobody invited', () => {
        expect(
            parseCreateMeeting(valid({ requiredAttendees: [], optionalAttendees: undefined }), NOW)
                .requiredAttendees,
        ).toEqual([]);
        expect(
            parseCreateMeeting(
                { title: 'x', start: '2026-10-08T07:00:00Z', end: '2026-10-08T08:00:00Z' },
                NOW,
            ).location,
        ).toBe('');
    });

    it('allows 100 recipients and refuses 101', () => {
        const list = (n: number) => Array.from({ length: n }, (_, i) => `u${i}@example.com`);
        expect(
            parseCreateMeeting(
                valid({ requiredAttendees: list(60), optionalAttendees: list(100).slice(60) }),
                NOW,
            ).requiredAttendees,
        ).toHaveLength(60);
        expect(() => parseCreateMeeting(valid({ requiredAttendees: list(101) }), NOW)).toThrow(
            /получател|адрес/i,
        );
        expect(() =>
            parseCreateMeeting(
                valid({ requiredAttendees: list(60), optionalAttendees: list(101).slice(60) }),
                NOW,
            ),
        ).toThrow(/получател/i);
        // repeats do not count twice
        expect(
            parseCreateMeeting(
                valid({ requiredAttendees: Array.from({ length: 300 }, () => 'a@x.ru') }),
                NOW,
            ).requiredAttendees,
        ).toEqual(['a@x.ru']);
        expect(() =>
            parseCreateMeeting(
                valid({ requiredAttendees: Array.from({ length: 401 }, () => 'a@x.ru') }),
                NOW,
            ),
        ).toThrow();
    });

    it('refuses addresses that are not plain addresses, injected line breaks included', () => {
        const bad = [
            'not-an-email',
            'a@b',
            'x@y.ru\r\nBcc: evil@x.ru',
            'Ivan <i@x.ru>',
            'a@x.ru,b@x.ru',
            '',
            5,
            null,
            { email: 'a@x.ru' },
        ];
        for (const b of bad)
            expect(
                () => parseCreateMeeting(valid({ requiredAttendees: [b] }), NOW),
                JSON.stringify(b),
            ).toThrow();
        expect(() => parseCreateMeeting(valid({ requiredAttendees: 'a@x.ru' }), NOW)).toThrow();
        expect(() =>
            parseCreateMeeting(valid({ optionalAttendees: ['a@x.ru', 'oops'] }), NOW),
        ).toThrow();
    });

    it('puts the title and the place on one line without hidden characters', () => {
        const m = parseCreateMeeting(
            valid({ title: 'Hello\r\nBcc: x@y.ru\0\u202E\u0007', location: 'Room\n 5\u2066' }),
            NOW,
        );
        expect(m.title).toBe('Hello Bcc: x@y.ru');
        expect(m.location).toBe('Room 5');
        // eslint-disable-next-line no-control-regex -- Control-character pattern checks sanitization of untrusted server text.
        expect(m.title).not.toMatch(/[\r\n\u0000\u202E]/);
    });

    it('keeps line breaks in the description, as plain LF, without hidden characters', () => {
        expect(parseCreateMeeting(valid({ body: 'a\r\nb\rc\n\0d\u202E' }), NOW).body).toBe(
            'a\nb\nc\nd',
        );
    });

    it('enforces the length limits instead of cutting', () => {
        expect(parseCreateMeeting(valid({ title: 'я'.repeat(500) }), NOW).title).toHaveLength(500);
        expect(() => parseCreateMeeting(valid({ title: 'я'.repeat(501) }), NOW)).toThrow(/500/);
        expect(() => parseCreateMeeting(valid({ title: ' '.repeat(3) }), NOW)).toThrow();
        expect(() => parseCreateMeeting(valid({ title: undefined }), NOW)).toThrow();
        expect(() => parseCreateMeeting(valid({ title: 'x'.repeat(100_000) }), NOW)).toThrow();
        expect(() => parseCreateMeeting(valid({ location: 'x'.repeat(501) }), NOW)).toThrow(/500/);
        expect(parseCreateMeeting(valid({ body: 'x'.repeat(20_000) }), NOW).body).toHaveLength(
            20_000,
        );
        expect(() => parseCreateMeeting(valid({ body: 'x'.repeat(20_001) }), NOW)).toThrow(/20000/);
        expect(() => parseCreateMeeting(valid({ body: 'x'.repeat(1_000_000) }), NOW)).toThrow();
        for (const t of [5, {}, ['a'], true])
            expect(() => parseCreateMeeting(valid({ title: t }), NOW)).toThrow();
    });

    it('wants start before end, at most a week, within two years', () => {
        expect(() =>
            parseCreateMeeting(
                valid({ start: '2026-10-08T08:00:00Z', end: '2026-10-08T07:00:00Z' }),
                NOW,
            ),
        ).toThrow(/позже/);
        expect(() =>
            parseCreateMeeting(
                valid({ start: '2026-10-08T08:00:00Z', end: '2026-10-08T08:00:00Z' }),
                NOW,
            ),
        ).toThrow(/позже/);
        expect(
            parseCreateMeeting(
                valid({ start: '2026-10-08T08:00:00Z', end: '2026-10-15T08:00:00Z' }),
                NOW,
            ).end,
        ).toBe('2026-10-15T08:00:00.000Z');
        expect(() =>
            parseCreateMeeting(
                valid({ start: '2026-10-08T08:00:00Z', end: '2026-10-15T08:00:01Z' }),
                NOW,
            ),
        ).toThrow(/7 суток/);
        expect(() =>
            parseCreateMeeting(
                valid({ start: '2029-10-08T08:00:00Z', end: '2029-10-08T09:00:00Z' }),
                NOW,
            ),
        ).toThrow(/двух лет/);
        expect(() =>
            parseCreateMeeting(
                valid({ start: '2022-10-08T08:00:00Z', end: '2022-10-08T09:00:00Z' }),
                NOW,
            ),
        ).toThrow(/двух лет/);
        expect(
            parseCreateMeeting(
                valid({ start: '2028-09-01T08:00:00Z', end: '2028-09-01T09:00:00Z' }),
                NOW,
            ).start,
        ).toBe('2028-09-01T08:00:00.000Z');
    });

    it('refuses dates that are not ISO instants with a zone', () => {
        const bad = [
            '2026-10-08T07:00:00',
            'tomorrow',
            '2026-02-31T10:00:00Z',
            '',
            1_791_360_000_000,
            null,
            undefined,
            {},
            '2026-10-08T07:00:00Z; DROP',
        ];
        for (const b of bad) {
            expect(() => parseCreateMeeting(valid({ start: b }), NOW), JSON.stringify(b)).toThrow();
            expect(() => parseCreateMeeting(valid({ end: b }), NOW), JSON.stringify(b)).toThrow();
        }
    });

    it('refuses a request that is not an object', () => {
        for (const raw of [null, undefined, 'x', 5, [], [valid()]])
            expect(() => parseCreateMeeting(raw, NOW)).toThrow();
    });
});
