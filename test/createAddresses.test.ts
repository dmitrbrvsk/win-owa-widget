import { describe, expect, it } from 'vitest';

import { dedupeEmails, isEmail, parseAddressList, unsendablePart } from '../src/shared/email';
import { parseIsoInstant } from '../src/shared/validate';

import { time } from './createFixtures';

describe('e-mail addresses', () => {
    it('accepts plain ASCII addresses', () => {
        for (const ok of [
            'ivan@example.com',
            'i.ivanov+tag@sub.example.co.uk',
            "o'brien@example.ie",
            'a_b-c@x-y.example.org',
            'Ivan.Ivanov@EXAMPLE.COM',
        ])
            expect(isEmail(ok), ok).toBe(true);
    });

    it('refuses look-alike addresses written in other alphabets (a Cyrillic "а" passes for a Latin "a" in the confirmation dialog)', () => {
        for (const bad of [
            'иван@почта.рф',
            // eslint-disable-next-line no-restricted-syntax -- Mixed-script input deliberately tests address spoofing rejection.
            'ivan@exаmple.com',
            // eslint-disable-next-line no-restricted-syntax -- Mixed-script input deliberately tests address spoofing rejection.
            'ivаn@example.com',
            // eslint-disable-next-line no-restricted-syntax -- Mixed-script input deliberately tests address spoofing rejection.
            'ivan@example.cоm',
        ])
            expect(isEmail(bad), bad).toBe(false);
    });

    it('refuses everything else', () => {
        const bad = [
            '',
            'a',
            'a@b',
            'a@@b.c',
            '@x.ru',
            'a@.ru',
            'a@x..ru',
            'a@x.ru.',
            'a b@x.ru',
            ' a@x.ru',
            'a@x.ru ',
            'a@x.ru\n',
            'a@x.ru\r\nBcc: e@x.ru',
            '"a b"@x.ru',
            'a..b@x.ru',
            '.a@x.ru',
            'a.@x.ru',
            'a@-x.ru',
            'a@x-.ru',
            'a@1.2.3.4',
            'a@[::1]',
            'a<b>@x.ru',
            'a@x.ru>',
            'a,b@x.ru',
            'a;b@x.ru',
            'a\u202E@x.ru', // bidi override
            'a\0@x.ru',
            'a\u200B@x.ru', // zero-width space
            // eslint-disable-next-line no-restricted-syntax -- Mixed-script input deliberately tests address spoofing rejection.
            'a@x.r\u0443\u202E',
            `${'a'.repeat(65)}@x.ru`,
            `a@${'b'.repeat(64)}.ru`,
            `a@${'b.'.repeat(130)}ru`,
        ];
        for (const b of bad) expect(isEmail(b), JSON.stringify(b)).toBe(false);
        for (const nonString of [null, undefined, 5, {}, ['a@x.ru']])
            expect(isEmail(nonString)).toBe(false);
    });

    it('keeps the limit of 254 characters', () => {
        const local = 'a'.repeat(64);
        const label = 'b'.repeat(63);
        const long = `${local}@${label}.${label}.${label}.com`; // 64 + 1 + 63*3 + 3 + 4 = 261
        expect(long.length).toBeGreaterThan(254);
        expect(isEmail(long)).toBe(false);
        expect(isEmail(`${local}@${label}.${label}.com`)).toBe(true); // 64 + 1 + 63 + 1 + 63 + 4 = 196
    });

    it('is fast on hostile input', () => {
        expect(time(() => isEmail(`${'a'.repeat(1_000_000)}@x.ru`))).toBeLessThan(300);
        expect(time(() => isEmail(`${'a.'.repeat(120)}@x.ru`))).toBeLessThan(300);
        expect(time(() => isEmail(`${'a'.repeat(60)}@${'-'.repeat(240)}`))).toBeLessThan(300);
        expect(
            time(() => isEmail(`${'a-'.repeat(30)}!@${'b'.repeat(60)}.${'-'.repeat(100)}`)),
        ).toBeLessThan(300);
        expect(time(() => parseAddressList(`${'.'.repeat(20_000)}x`))).toBeLessThan(1000);
        expect(time(() => parseAddressList('<'.repeat(20_000)))).toBeLessThan(1000);
        expect(time(() => parseAddressList('a@'.repeat(10_000)))).toBeLessThan(1500);
        expect(time(() => parseAddressList('a@b.c '.repeat(100_000)))).toBeLessThan(500);
    });

    it('removes repeats case-insensitively and keeps the first spelling', () => {
        expect(dedupeEmails(['Ivan@X.ru', 'petr@x.ru', 'ivan@x.RU'])).toEqual([
            'Ivan@X.ru',
            'petr@x.ru',
        ]);
    });
});

describe('pasted address lists', () => {
    it('reads commas, semicolons, spaces and line breaks', () => {
        const p = parseAddressList('a@x.ru, b@x.ru;c@x.ru\nd@x.ru\r\ne@x.ru   f@x.ru');
        expect(p.addresses).toEqual(['a@x.ru', 'b@x.ru', 'c@x.ru', 'd@x.ru', 'e@x.ru', 'f@x.ru']);
        expect(p.invalid).toEqual([]);
    });

    it('reads the form Outlook copies: names are ignored', () => {
        const p = parseAddressList(
            'Иван Иванов <ivan@example.com>; "Петров, Пётр" <petr@example.com>; (anna@example.com)',
        );
        expect(p.addresses).toEqual(['ivan@example.com', 'petr@example.com', 'anna@example.com']);
        expect(p.hadText).toBe(true);
    });

    it('collects what looks like an address but is not, and tells "nothing" from "no address"', () => {
        const p = parseAddressList('good@x.ru, bad@, @nope.ru, a@b');
        expect(p.addresses).toEqual(['good@x.ru']);
        expect(p.invalid).toEqual(['bad@', '@nope.ru', 'a@b']);
        expect(parseAddressList('   ,; ').hadText).toBe(false);
        expect(parseAddressList('Иван Иванов')).toEqual({
            addresses: [],
            invalid: [],
            hadText: true,
        });
    });

    it('removes repeats, takes mailto: and trailing dots, and cuts a huge paste', () => {
        expect(parseAddressList('mailto:a@x.ru, A@X.RU, a@x.ru.').addresses).toEqual(['a@x.ru']);
        const many = Array.from({ length: 5000 }, (_, i) => `u${i}@example.com`).join(',');
        expect(parseAddressList(many).addresses.length).toBeLessThanOrEqual(1000);
    });
});

describe('what a send would lose', () => {
    it.each([
        ['petrov a@x.ru', 'petrov'],
        ['petrov, a@x.ru', 'petrov'],
        ['Ivan <i@x.ru>, petrov', 'petrov'],
        ['bad@ a@x.ru', 'bad@'],
        ['ivan', 'ivan'],
    ])('names the piece of "%s"', (text, piece) => expect(unsendablePart(text)).toBe(piece));

    it.each([
        '',
        'a@x.ru - b@x.ru',
        'Иван Иванов <ivan@x.ru>; "Петров, Пётр" <petr@x.ru>; (anna@x.ru)',
        'Иванов, Иван <ivan@x.ru>',
    ])('loses nothing in "%s"', (text) => expect(unsendablePart(text)).toBeUndefined());
});

describe('ISO instants', () => {
    it('needs a zone and a real date', () => {
        expect(parseIsoInstant('2026-10-07T07:00:00Z')).toBe(Date.UTC(2026, 9, 7, 7));
        expect(parseIsoInstant('2026-10-07T10:00:00+03:00')).toBe(Date.UTC(2026, 9, 7, 7));
        expect(parseIsoInstant('2026-10-07T10:00:00.5+03:00')).toBe(
            Date.UTC(2026, 9, 7, 7, 0, 0, 500),
        );
        expect(parseIsoInstant('2026-10-07T06:30-01:00')).toBe(Date.UTC(2026, 9, 7, 7, 30));
        for (const bad of [
            '2026-10-07T07:00:00',
            '2026-10-07',
            'garbage',
            '',
            '2026-02-31T10:00:00Z',
            '2026-13-01T10:00:00Z',
            '2026-10-07T24:00:00Z',
            '2026-10-07T23:60:00Z',
            '2026-10-07T10:00:00+24:00',
            '1969-01-01T00:00:00Z',
            ' 2026-10-07T07:00:00Z',
            '2026-10-07T07:00:00Z\n',
        ]) {
            expect(parseIsoInstant(bad), bad).toBeNull();
        }
        for (const nonString of [20_261_007, null, undefined, {}, ['2026-10-07T07:00:00Z']])
            expect(parseIsoInstant(nonString)).toBeNull();
    });
});
