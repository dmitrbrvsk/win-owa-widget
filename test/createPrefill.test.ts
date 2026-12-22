import { describe, expect, it } from 'vitest';

import { parseCreatePrefill, parsePeopleQuery } from '../src/shared/validate';

describe('parseCreatePrefill', () => {
    it('takes the contract fields and normalizes them', () => {
        expect(
            parseCreatePrefill({
                start: '2026-10-08T10:00:00+03:00',
                end: '2026-10-08T10:45:00+03:00',
                attendees: ['A@x.ru', 'a@x.ru', 'b@x.ru'],
                title: ' Синк\n',
            }),
        ).toEqual({
            title: 'Синк',
            attendees: ['A@x.ru', 'b@x.ru'],
            start: '2026-10-08T07:00:00.000Z',
            end: '2026-10-08T07:45:00.000Z',
        });

        expect(parseCreatePrefill(undefined)).toEqual({});
        expect(parseCreatePrefill(null)).toEqual({});
        expect(parseCreatePrefill({})).toEqual({});
        expect(parseCreatePrefill({ start: '2026-10-08T07:00:00Z' })).toEqual({
            start: '2026-10-08T07:00:00.000Z',
        });
    });

    it('is strict: a wrong value is an error for the caller', () => {
        const bad: unknown[] = [
            'x',
            5,
            [],
            { start: 'tomorrow' },
            { start: '2026-10-08T07:00:00' },
            { end: 5 },
            { start: '2026-10-08T08:00:00Z', end: '2026-10-08T07:00:00Z' },
            { start: '2026-10-08T08:00:00Z', end: '2026-10-09T08:00:00Z' },
            { attendees: 'a@x.ru' },
            { attendees: ['nope'] },
            { attendees: Array.from({ length: 101 }, (_, i) => `u${i}@example.com`) },
            { attendees: [5] },
            { title: 'x'.repeat(501) },
            { title: 5 },
        ];
        for (const b of bad) expect(() => parseCreatePrefill(b), JSON.stringify(b)).toThrow();
        expect(
            parseCreatePrefill({
                attendees: Array.from({ length: 100 }, (_, i) => `u${i}@example.com`),
            }).attendees,
        ).toHaveLength(100);
    });
});

describe('parsePeopleQuery', () => {
    it('gives one clean line of 2 to 100 characters, or null', () => {
        expect(parsePeopleQuery('  Иван\n Иванов ')).toBe('Иван Иванов');
        expect(parsePeopleQuery('и')).toBeNull();
        expect(parsePeopleQuery('  ')).toBeNull();
        expect(parsePeopleQuery('x'.repeat(500))).toHaveLength(100);
        expect(parsePeopleQuery('ab\u202E\0')).toBe('ab');
        expect(() => parsePeopleQuery(5)).toThrow();
        expect(() => parsePeopleQuery('x'.repeat(5000))).toThrow();
    });
});
