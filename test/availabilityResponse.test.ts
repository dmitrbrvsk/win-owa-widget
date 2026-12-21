import { describe, expect, it } from 'vitest';

import { parseAvailabilityResponse } from '../src/main/owa/availability';
import { slotCount, statusOfDigit } from '../src/shared/availability';

import { calEvent, envelope, response } from './availabilityResponseFixtures';

describe('GetUserAvailability response', () => {
    const ws = new Date(2026, 9, 5).getTime();
    const we = new Date(2026, 9, 12).getTime();
    const n = slotCount(ws, we);
    const free = '0'.repeat(n);

    it('reads one string per mailbox, in the order of the request', () => {
        const merged = `0012${'0'.repeat(n - 4)}`;
        const r = parseAvailabilityResponse(
            envelope(response(free) + response(merged)),
            ['a@corp.ru', 'b@corp.ru'],
            ws,
            we,
        );
        expect(r.answered).toBe(2);
        expect(r.people.map((p) => p.email)).toEqual(['a@corp.ru', 'b@corp.ru']);
        expect(r.people[0].digits).toBe(free);
        expect(r.people[1].digits.slice(0, 4)).toBe('0012');
        expect(r.people.every((p) => !p.failed)).toBe(true);
        expect(n).toBe(336);
    });

    it('a mailbox with an error (not found, no permission) is "no data" for that person only', () => {
        const xml = envelope(
            response(free) +
                response(null, { cls: 'Error', code: 'ErrorMailRecipientNotFound' }) +
                response(null) + // success, but no view at all: no access
                response('', { cls: 'Warning', code: 'NoError' }),
        );
        const r = parseAvailabilityResponse(
            xml,
            ['a@corp.ru', 'b@corp.ru', 'c@corp.ru', 'd@corp.ru'],
            ws,
            we,
        );
        expect(r.people[0].failed).toBeUndefined();
        expect(r.people[1]).toMatchObject({ failed: true, error: 'ErrorMailRecipientNotFound' });
        expect(r.people[1].digits).toBe('4'.repeat(n));
        expect(r.people[2]).toMatchObject({ failed: true, error: 'NoData' });
        expect(r.people[3].failed).toBe(true);
        expect(r.answered).toBe(4);
    });

    it('a mailbox that got no answer at all is "no data"; extra answers are ignored', () => {
        const one = parseAvailabilityResponse(
            envelope(response(free)),
            ['a@corp.ru', 'b@corp.ru'],
            ws,
            we,
        );
        expect(one.people[1]).toMatchObject({ failed: true, error: 'NoResponse' });
        const extra = parseAvailabilityResponse(
            envelope(response(free) + response(free) + response(free)),
            ['a@corp.ru'],
            ws,
            we,
        );
        expect(extra.people).toHaveLength(1);
    });

    it('reads any namespace prefix, CDATA, entities and comments', () => {
        const xml = `<?xml version="1.0"?><!-- hi --><soap:Envelope xmlns:soap="x"><soap:Body><m:GetUserAvailabilityResponse xmlns:m="m"><m:FreeBusyResponseArray><m:FreeBusyResponse><m:ResponseMessage ResponseClass='Success'><m:ResponseCode>NoError</m:ResponseCode></m:ResponseMessage><m:FreeBusyView><t:MergedFreeBusy><![CDATA[0 2 2\n1]]></t:MergedFreeBusy><t:CalendarEventArray>${calEvent('2026-10-05T10:00:00', '2026-10-05T11:00:00', 'Busy', 'R&amp;D &lt;sync&gt; &#1055;&#x41F;')}</t:CalendarEventArray></m:FreeBusyView></m:FreeBusyResponse></m:FreeBusyResponseArray></m:GetUserAvailabilityResponse></soap:Body></soap:Envelope>`;
        const r = parseAvailabilityResponse(xml, ['a@corp.ru'], ws, we);
        expect(r.people[0].failed).toBeUndefined();
        // CDATA is taken literally: the spaces are not digits, so they read as "no data".
        expect(r.people[0].digits.slice(0, 5)).toBe('04242');
        expect(r.people[0].events).toEqual([
            {
                start: new Date(2026, 9, 5, 10).toISOString(),
                end: new Date(2026, 9, 5, 11).toISOString(),
                status: 'busy',
                subject: 'R&D <sync> ПП',
            },
        ]);
    });

    it('digits that are not 0-4 are "no data"; the string is cut to the window', () => {
        const r = parseAvailabilityResponse(
            envelope(response(`0123456x9${'0'.repeat(n)}`)),
            ['a@corp.ru'],
            ws,
            we,
        );
        expect(r.people[0].digits.slice(0, 9)).toBe('012344444');
        expect(r.people[0].digits).toHaveLength(n);
        expect(statusOfDigit('5')).toBe('nodata');
        expect(statusOfDigit('12')).toBe('nodata');

        expect(statusOfDigit(undefined)).toBe('nodata');
        expect(statusOfDigit('3')).toBe('oof');
    });

    it('keeps subjects only as clean, clipped text and never for private meetings', () => {
        const long = 'Я'.repeat(500);
        const events =
            calEvent(
                '2026-10-05T10:00:00',
                '2026-10-05T11:00:00',
                'Busy',
                `Plan‮\u0007\0 ${long}`,
            ) +
            calEvent(
                '2026-10-05T12:00:00',
                '2026-10-05T13:00:00',
                'Tentative',
                'Secret',
                '<t:IsPrivate>true</t:IsPrivate>',
            ) +
            calEvent('2026-10-05T14:00:00', '2026-10-05T15:00:00', 'OOF') + // no details at all
            calEvent('2026-10-05T16:00:00', '2026-10-05T15:00:00', 'Busy', 'backwards') + // ends before it starts
            calEvent('garbage', '2026-10-05T15:00:00', 'Busy', 'no start') +
            calEvent('2026-10-05T17:00:00', '2026-10-05T18:00:00', 'constructor', 'bad type') +
            calEvent('2026-10-05T17:00:00', '2026-10-05T18:00:00', '__proto__', 'bad type') +
            calEvent(
                '2026-10-05T19:00:00+03:00',
                '2026-10-05T20:00:00+03:00',
                'Free',
                'with offset',
            );
        const r = parseAvailabilityResponse(
            envelope(response(free, { events })),
            ['a@corp.ru'],
            ws,
            we,
        );
        const ev = r.people[0].events!;
        expect(ev.map((e) => e.status)).toEqual(['busy', 'tentative', 'oof', 'free']);
        expect(ev[0].subject!.length).toBeLessThanOrEqual(120);
        expect(ev[0].subject).toMatch(/^Plan /);
        // eslint-disable-next-line no-control-regex -- Control-character pattern checks sanitization of untrusted server text.
        expect(ev[0].subject).not.toMatch(/[‮\u0007\u0000]/);
        expect(ev[1].subject).toBeUndefined();
        expect(ev[2].subject).toBeUndefined();
        expect(ev[3].subject).toBe('with offset');
    });
});
