import { describe, expect, it } from 'vitest';

import { parseOwnAddress } from '../src/main/owa/availability';
import { isEmail, parseEmailList } from '../src/shared/email';

import { time } from './availabilityFixtures';

describe('e-mail addresses', () => {
    it('accepts plain addresses and refuses everything else', () => {
        for (const ok of [
            'ivan.ivanov@example.com',
            'i@x.ru',
            'a+b_c-d@mail.corp.example.ru',
            "o'brien@example.org",
            'USER@EXAMPLE.COM',
        ])
            expect(isEmail(ok), ok).toBe(true);
        const bad = [
            '',
            'a',
            '@x.ru',
            'a@',
            'a@b',
            'a@@b.ru',
            'a b@c.ru',
            'a@b..ru',
            '.a@b.ru',
            'a.@b.ru',
            'a..b@c.ru',
            'a@-b.ru',
            'a@b-.ru',
            'a@b.ru>',
            '<a@b.ru',
            'a@b.ru\n',
            'a@b.ru</t:Address>',
            'иван@компания.рф',
            `${'a'.repeat(65)}@b.ru`,
            `a@${'b'.repeat(64)}.ru`,
            `${'a'.repeat(250)}@b.ru`,
            'a@b.c'.repeat(60),
        ];
        for (const x of bad) expect(isEmail(x), x.slice(0, 30)).toBe(false);
        expect(isEmail(42)).toBe(false);
        expect(isEmail(null)).toBe(false);
        expect(isEmail({ toString: () => 'a@b.ru' })).toBe(false);
    });

    it('reads a pasted list: commas, semicolons, new lines, spaces and "Name <address>"', () => {
        const r = parseEmailList(
            'Иван Иванов <Ivan@Corp.ru>; "Petrov, Petr" <petr@corp.ru>,\nmaria@corp.ru anna@corp.ru\r\n\r\nmailto:boris@corp.ru',
            20,
        );
        expect(r.valid).toEqual([
            'ivan@corp.ru',
            'petr@corp.ru',
            'maria@corp.ru',
            'anna@corp.ru',
            'boris@corp.ru',
        ]);
        expect(r.invalid).toEqual([]);
    });

    it('drops duplicates (any case), reports broken addresses, ignores bare words, counts the overflow', () => {
        const r = parseEmailList('a@x.ru, A@X.RU, nobody, b@@x.ru, c@x.ru, d@x.ru', 2, ['c@x.ru']);
        expect(r.valid).toEqual(['a@x.ru', 'd@x.ru']);
        expect(r.invalid).toEqual(['b@@x.ru']);
        expect(r.overflow).toBe(0);
        const many = parseEmailList(
            Array.from({ length: 30 }, (_, i) => `u${i}@x.ru`).join(';'),
            20,
        );
        expect(many.valid).toHaveLength(20);
        expect(many.overflow).toBe(10);
    });

    it('is linear on hostile text', () => {
        expect(time(() => parseEmailList('"'.repeat(20_000), 20))).toBeLessThan(500);
        expect(time(() => parseEmailList(`${"'a".repeat(10_000)}@`, 20))).toBeLessThan(500);
        expect(time(() => parseEmailList('<'.repeat(20_000), 20))).toBeLessThan(500);
        expect(time(() => parseEmailList('@'.repeat(20_000), 20))).toBeLessThan(500);
        expect(time(() => parseEmailList('a@b.'.repeat(5000), 20))).toBeLessThan(500);
        expect(
            time(() => parseEmailList(`${'a'.repeat(250)}@${'b.'.repeat(120)}`, 20)),
        ).toBeLessThan(300);
        expect(time(() => parseEmailList('a@b.ru,'.repeat(100_000), 20))).toBeLessThan(1000);
        expect(time(() => isEmail(`a@${`${'b'.repeat(61)}.`.repeat(3)}!`))).toBeLessThan(300);
    });
});

describe("the user's own address", () => {
    it('is read from the session configuration, preferring the e-mail field', () => {
        expect(
            parseOwnAddress({
                SessionSettings: {
                    UserEmailAddress: 'Ivan.Ivanov@Corp.ru',
                    UserDisplayName: 'Иван',
                },
            }),
        ).toBe('ivan.ivanov@corp.ru');
        expect(parseOwnAddress({ a: [{ b: { PrimarySmtpAddress: 'p@corp.ru' } }] })).toBe(
            'p@corp.ru',
        );
        expect(
            parseOwnAddress({
                SessionSettings: { PrimarySmtpAddress: 'p@corp.ru', UserEmailAddress: 'u@corp.ru' },
            }),
        ).toBe('u@corp.ru');
    });

    it('refuses anything that is not a plain address', () => {
        expect(parseOwnAddress({ UserEmailAddress: 'x@y.ru</t:Address>' })).toBeUndefined();
        expect(parseOwnAddress({ UserEmailAddress: String.raw`DOMAIN\user` })).toBeUndefined();
        expect(parseOwnAddress({ UserEmailAddress: 5 })).toBeUndefined();
        expect(parseOwnAddress(null)).toBeUndefined();
        expect(parseOwnAddress('text')).toBeUndefined();
    });

    it('survives absurd nesting and size', () => {
        let deep: unknown = { UserEmailAddress: 'deep@corp.ru' };
        for (let i = 0; i < 10_000; i++) deep = { x: deep };
        expect(time(() => parseOwnAddress(deep))).toBeLessThan(500);
        expect(parseOwnAddress(deep)).toBeUndefined();
        const wide = Object.fromEntries(
            Array.from({ length: 100_000 }, (_, i) => [`k${i}`, { v: i }]),
        );
        expect(time(() => parseOwnAddress(wide))).toBeLessThan(500);
    });
});
