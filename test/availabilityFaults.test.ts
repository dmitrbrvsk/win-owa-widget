import { describe, expect, it } from 'vitest';

import {
    MAX_MAILBOXES,
    parseAvailabilityResponse,
    soapFaultCode,
} from '../src/main/owa/availability';
import { MAX_DIGITS, slotCount } from '../src/shared/availability';

import { time } from './availabilityFixtures';
import { calEvent, envelope, response } from './availabilityResponseFixtures';

describe('GetUserAvailability response limits and faults', () => {
    const ws = new Date(2026, 9, 5).getTime();
    const we = new Date(2026, 9, 12).getTime();
    const n = slotCount(ws, we);
    const free = '0'.repeat(n);

    it('a server error code is shown only as plain characters', () => {
        const r = parseAvailabilityResponse(
            envelope(response(null, { cls: 'Error', code: 'Error<script>alert(1)</script>‮X' })),
            ['a@corp.ru'],
            ws,
            we,
        );
        expect(r.people[0].error).toMatch(/^[A-Za-z0-9_.-]*$/);
        expect(r.people[0].failed).toBe(true);
    });

    it('a SOAP fault (nothing answered) names its code', () => {
        const fault =
            '<s:Envelope xmlns:s="x"><s:Body><s:Fault><faultstring>bad</faultstring><detail><e:ResponseCode xmlns:e="e">ErrorInvalidTimeInterval</e:ResponseCode></detail></s:Fault></s:Body></s:Envelope>';
        const r = parseAvailabilityResponse(fault, ['a@corp.ru'], ws, we);
        expect(r.answered).toBe(0);
        expect(r.fault).toBe('ErrorInvalidTimeInterval');
        expect(r.people[0].failed).toBe(true);
    });

    it('the code of a SOAP fault (HTTP 500) is read from the detail, then from the fault code', () => {
        const ns = 'xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"';
        const real = `<s:Envelope ${ns}><s:Body><s:Fault><faultcode xmlns:a="http://schemas.microsoft.com/exchange/services/2006/types">a:ErrorInvalidTimeInterval</faultcode><faultstring xml:lang="en-US">bad</faultstring><detail><e:ResponseCode xmlns:e="http://schemas.microsoft.com/exchange/services/2006/errors">ErrorInvalidTimeInterval</e:ResponseCode><e:Message>x</e:Message></detail></s:Fault></s:Body></s:Envelope>`;
        expect(soapFaultCode(real)).toBe('ErrorInvalidTimeInterval');
        expect(soapFaultCode('<m:ResponseCode>ErrorServerBusy</m:ResponseCode>')).toBe(
            'ErrorServerBusy',
        );
        expect(
            soapFaultCode(
                '<s:Fault><faultcode xmlns:a="t">a:ErrorAccessDenied</faultcode></s:Fault>',
            ),
        ).toBe('ErrorAccessDenied');
        for (const none of [
            '',
            'HTTP 500',
            '<html>Internal Server Error</html>',
            '<ResponseCode>NoError</ResponseCode>',
            '<ResponseCode>Error<script></ResponseCode>',
        ])
            expect(soapFaultCode(none)).toBeUndefined();
        // Hostile bodies: long runs of the pieces the pattern looks for stay fast.
        for (const evil of [
            'ResponseCode'.repeat(50_000),
            `<ResponseCode${' '.repeat(100_000)}`,
            `<ResponseCode xmlns:e="${'a'.repeat(100_000)}`,
            'faultcode>'.repeat(50_000),
            `<ResponseCode>${' '.repeat(100_000)}Error`,
        ]) {
            expect(time(() => soapFaultCode(evil))).toBeLessThan(100);
        }
    });

    it('garbage in, "no data" out: it never throws', () => {
        for (const junk of [
            '',
            'plain text',
            '<',
            '<>',
            '<<<<',
            '</a></b>',
            '<a',
            '<!--',
            '<![CDATA[',
            '<?xml',
            '{"json": true}',
            '\0\u0001',
            '<FreeBusyResponse>',
            '<FreeBusyResponse><MergedFreeBusy>',
            envelope(response(free)).slice(0, 200),
        ]) {
            const r = parseAvailabilityResponse(junk, ['a@corp.ru', 'b@corp.ru'], ws, we);
            expect(r.people).toHaveLength(2);
            expect(r.people.every((p) => p.digits.length > 0)).toBe(true);
        }
        expect(
            parseAvailabilityResponse(
                '<FreeBusyResponse><MergedFreeBusy>0012</MergedFreeBusy>',
                ['a@corp.ru'],
                ws,
                we,
            ).people[0].digits,
        ).toBe('0012');
    });

    it('caps a very long string, the number of mailboxes and the number of events', () => {
        const wide = parseAvailabilityResponse(
            envelope(response('2'.repeat(500_000))),
            ['a@corp.ru'],
            ws,
            new Date(2026, 9, 19).getTime(),
        );
        expect(wide.people[0].digits.length).toBeLessThanOrEqual(MAX_DIGITS);
        const crowd = parseAvailabilityResponse(
            envelope(response(free).repeat(100)),
            Array.from({ length: 100 }, (_, i) => `u${i}@corp.ru`),
            ws,
            we,
        );
        expect(crowd.answered).toBeLessThanOrEqual(MAX_MAILBOXES);
        const events = Array.from({ length: 2000 }, (_, i) =>
            calEvent(`2026-10-05T10:00:00`, `2026-10-05T11:00:00`, 'Busy', `m${i}`),
        ).join('');
        const many = parseAvailabilityResponse(
            envelope(response(free, { events })),
            ['a@corp.ru'],
            ws,
            we,
        );
        expect(many.people[0].events!.length).toBe(500);
    });

    it('is linear on hostile answers', () => {
        const big = (s: string, times: number) => envelope(s.repeat(times));
        expect(
            time(() => parseAvailabilityResponse('<'.repeat(6_000_000), ['a@corp.ru'], ws, we)),
        ).toBeLessThan(500);
        expect(
            time(() => parseAvailabilityResponse('<a '.repeat(2_000_000), ['a@corp.ru'], ws, we)),
        ).toBeLessThan(500);
        expect(
            time(() => parseAvailabilityResponse('<!--'.repeat(1_000_000), ['a@corp.ru'], ws, we)),
        ).toBeLessThan(500);
        expect(
            time(() => parseAvailabilityResponse('<a>'.repeat(2_000_000), ['a@corp.ru'], ws, we)),
        ).toBeLessThan(800);
        expect(
            time(() =>
                parseAvailabilityResponse(`<${'a'.repeat(5_000_000)}`, ['a@corp.ru'], ws, we),
            ),
        ).toBeLessThan(500);
        expect(
            time(() => parseAvailabilityResponse('&amp;'.repeat(1_000_000), ['a@corp.ru'], ws, we)),
        ).toBeLessThan(500);
        expect(
            time(() =>
                parseAvailabilityResponse(
                    big('<FreeBusyResponse><MergedFreeBusy>', 100_000),
                    ['a@corp.ru'],
                    ws,
                    we,
                ),
            ),
        ).toBeLessThan(800);
        expect(
            time(() =>
                parseAvailabilityResponse(
                    big(response('2'.repeat(300)), 12_000),
                    ['a@corp.ru'],
                    ws,
                    we,
                ),
            ),
        ).toBeLessThan(800);
        expect(
            time(() =>
                parseAvailabilityResponse(
                    envelope(
                        response(free, { events: calEvent('x', 'y', 'Busy', 'z').repeat(30_000) }),
                    ),
                    ['a@corp.ru'],
                    ws,
                    we,
                ),
            ),
        ).toBeLessThan(800);
        expect(
            time(() =>
                parseAvailabilityResponse(
                    '<a>'.repeat(100_000) + '</a>'.repeat(100_000),
                    ['a@corp.ru'],
                    ws,
                    we,
                ),
            ),
        ).toBeLessThan(500);
        const subject = envelope(
            response(free, {
                events: `<t:CalendarEvent><t:StartTime>2026-10-05T10:00:00</t:StartTime><t:EndTime>2026-10-05T11:00:00</t:EndTime><t:BusyType>Busy</t:BusyType><t:CalendarEventDetails>${'<t:Subject>x</t:Subject>'.repeat(100_000)}</t:CalendarEventDetails></t:CalendarEvent>`,
            }),
        );
        expect(time(() => parseAvailabilityResponse(subject, ['a@corp.ru'], ws, we))).toBeLessThan(
            800,
        );
    });
});
