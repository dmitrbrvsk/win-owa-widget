import { describe, expect, it } from 'vitest';

import { demoAvailability } from '../src/main/demo';
import { RequestGate } from '../src/main/limits';
import { parseAvailabilityRequest } from '../src/shared/validate';

import { time } from './availabilityFixtures';
import { DAY, WEEK } from './gridFixtures';

describe('availability request from the renderer', () => {
    const NOWD = new Date(2026, 9, 7, 12);
    const good = {
        emails: ['Ivan@Corp.ru', 'maria@corp.ru', 'ivan@corp.ru'],
        start: new Date(2026, 9, 5).toISOString(),
        end: new Date(2026, 9, 12).toISOString(),
    };

    it('accepts a normal request: lower-cased, de-duplicated, dates normalized', () => {
        const r = parseAvailabilityRequest(good, NOWD);
        expect(r.emails).toEqual(['ivan@corp.ru', 'maria@corp.ru']);
        expect(r.start).toBe(good.start);
        expect(r.end).toBe(good.end);
        expect(parseAvailabilityRequest({ ...good, emails: [] }, NOWD).emails).toEqual([]);
        expect(
            parseAvailabilityRequest({ ...good, start: '2026-10-05T00:00:00+03:00' }, NOWD).start,
        ).toBe('2026-10-04T21:00:00.000Z');
    });

    it('refuses more than 20 addresses, and a list with a single bad one (no silent trimming)', () => {
        const twenty = Array.from({ length: 20 }, (_, i) => `u${i}@corp.ru`);
        expect(parseAvailabilityRequest({ ...good, emails: twenty }, NOWD).emails).toHaveLength(20);
        expect(() =>
            parseAvailabilityRequest({ ...good, emails: [...twenty, 'u20@corp.ru'] }, NOWD),
        ).toThrow();
        expect(() =>
            parseAvailabilityRequest({ ...good, emails: ['ok@corp.ru', 'not an address'] }, NOWD),
        ).toThrow();
        expect(() =>
            parseAvailabilityRequest(
                { ...good, emails: Array.from({ length: 1_000_000 }, () => 'a@b.ru') },
                NOWD,
            ),
        ).toThrow();
    });

    it('refuses evil values of every kind', () => {
        const evil: unknown[] = [
            null,
            undefined,
            42,
            'text',
            [],
            true,
            { emails: 'a@b.ru', start: good.start, end: good.end },
            { ...good, emails: [42] },
            { ...good, emails: [null] },
            { ...good, emails: [{ toString: () => 'a@b.ru' }] },
            { ...good, emails: ['a@b.ru</t:Address><t:X/>'] },
            { ...good, emails: ['a@b.ru\r\nBcc: x@y.ru'] },
            { ...good, emails: ['<script>alert(1)</script>@x.ru'] },
            { ...good, emails: [`${'a'.repeat(300)}@b.ru`] },
            { ...good, emails: ['\0@b.ru'] },
            { ...good, emails: ['a@b.ru; c@d.ru'] },
            { ...good, emails: ['a@b.ru, c@d.ru'] },
            { ...good, emails: ['[::1]@x.ru'] },
        ];
        for (const v of evil)
            expect(
                () => parseAvailabilityRequest(v, NOWD),
                JSON.stringify(v)?.slice(0, 40),
            ).toThrow();
    });

    it('refuses dates that are not instants, are reversed, too long or too far away', () => {
        const bad = [
            { start: 'yesterday' },
            { start: '2026-10-05' },
            { start: '2026-10-05T00:00:00' }, // no zone: the main process does not guess
            { start: 20_261_005 },
            { start: { x: 1 } },
            { start: '2026-10-05T00:00:00Z'.repeat(5) },
            { end: '2026-13-45T00:00:00Z' },
            { end: good.start }, // empty
            { end: new Date(2026, 9, 4).toISOString() }, // reversed
            { end: new Date(2026, 9, 20).toISOString() }, // 15 days
            { start: '0001-01-01T00:00:00Z', end: '0001-01-08T00:00:00Z' },
            { start: '9999-01-01T00:00:00Z', end: '9999-01-08T00:00:00Z' },
            { start: new Date(2031, 0, 1).toISOString(), end: new Date(2031, 0, 8).toISOString() },
        ];
        for (const b of bad)
            expect(
                () => parseAvailabilityRequest({ ...good, ...b }, NOWD),
                JSON.stringify(b),
            ).toThrow();
        expect(() => parseAvailabilityRequest({ emails: good.emails }, NOWD)).toThrow();
        // 14 days exactly is fine.
        expect(() =>
            parseAvailabilityRequest({ ...good, end: new Date(2026, 9, 19).toISOString() }, NOWD),
        ).not.toThrow();
    });

    it('is fast on a huge list', () => {
        expect(
            time(() =>
                parseAvailabilityRequest(
                    {
                        ...good,
                        emails: Array.from(
                            { length: 20 },
                            (_, i) => `${'a'.repeat(60)}${i}@${'b'.repeat(60)}.ru`,
                        ),
                    },
                    NOWD,
                ),
            ),
        ).toBeLessThan(300);
    });
});

describe('request gate', () => {
    it('lets one request run at a time and 30 in ten minutes', () => {
        const gate = new RequestGate(1, 30, 600_000);
        const done = gate.enter(0);
        expect(() => gate.enter(1)).toThrow(/ещё выполняется/);
        done();
        done(); // releasing twice does not open a second slot
        expect(() => gate.enter(2)).not.toThrow();
    });

    it('counts the requests of the last ten minutes only', () => {
        const gate = new RequestGate(1, 30, 600_000);
        for (let i = 0; i < 30; i++) gate.enter(i * 1000)();
        expect(() => gate.enter(31_000)).toThrow(/Слишком много/);
        expect(() => gate.enter(599_000)).toThrow(/Слишком много/);
        gate.enter(600_001)(); // the first one has left the window: one place is free again
        expect(() => gate.enter(600_002)).toThrow(/Слишком много/);
        expect(() => gate.enter(1_000_000)).not.toThrow(); // by now everything before has aged out
    });
});

describe('demo availability', () => {
    const req = {
        emails: [
            'ivan.ivanov@example.com',
            'maria.sokolova@example.com',
            'noaccess.guest@example.com',
        ],
        start: new Date(2026, 9, 5).toISOString(),
        end: new Date(2026, 9, 12).toISOString(),
    };

    it('is the same every time, covers the week and plays one mailbox without data', () => {
        const a = demoAvailability(req);
        expect(demoAvailability(req)).toEqual(a);
        expect(a.people).toHaveLength(3);
        expect(a.people[0].digits).toHaveLength(336);
        expect(/[12]/.test(a.people[0].digits)).toBe(true);
        expect(a.people[2]).toMatchObject({ failed: true, digits: '4'.repeat(336) });
        expect(a.self).toMatchObject({ email: 'demo.me@example.com' });
        expect(a.self!.digits).toHaveLength(336);
        expect(JSON.stringify(a)).not.toContain('Ирина Ковалёва');
        // Weekends are free.
        const sat = (DAY(10) - WEEK.start.getTime()) / 1_800_000;
        expect(a.people[0].digits.slice(sat)).toMatch(/^0+$/);
    });
});
