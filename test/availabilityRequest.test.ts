import { describe, expect, it } from 'vitest';

import {
    availabilityTimeZone,
    MAX_MAILBOXES,
    userAvailabilitySoap,
    xmlText,
} from '../src/main/owa/availability';
import { escapeXml } from '../src/main/owa/payloads';

describe('GetUserAvailability request', () => {
    const start = new Date(2026, 9, 5);
    const end = new Date(2026, 9, 12);
    const moscow = availabilityTimeZone(start);

    /** Every opened element is closed, in order: the text is well-formed. */
    function balanced(xml: string): boolean {
        const stack: string[] = [];
        for (const m of xml.matchAll(
            /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/g,
        )) {
            if (m[4]) continue;
            if (m[1]) {
                if (stack.pop() !== m[2]) return false;
            } else stack.push(m[2]);
        }
        return stack.length === 0 && !/<(?!\/?[A-Za-z?])/.test(xml);
    }

    it('asks for merged free/busy with details, in 30-minute steps over the week, as local wall-clock time', () => {
        const xml = userAvailabilitySoap(['ivan@corp.ru', 'maria@corp.ru'], start, end, moscow);
        expect(balanced(xml)).toBe(true);
        expect(xml).toContain('<m:GetUserAvailabilityRequest>');
        expect(xml).toContain('<t:StartTime>2026-10-05T00:00:00</t:StartTime>');
        expect(xml).toContain('<t:EndTime>2026-10-12T00:00:00</t:EndTime>');
        expect(xml).toContain(
            '<t:MergedFreeBusyIntervalInMinutes>30</t:MergedFreeBusyIntervalInMinutes>',
        );
        expect(xml).toContain('<t:RequestedView>DetailedMerged</t:RequestedView>');
        expect(xml.match(/<t:MailboxData>/g)).toHaveLength(2);
        expect(xml).toContain('<t:Address>ivan@corp.ru</t:Address>');
        expect(xml.indexOf('ivan@corp.ru')).toBeLessThan(xml.indexOf('maria@corp.ru')); // the answer comes in this order
        // The zone is explicit: Moscow is UTC+3 all year, so both periods add nothing.
        expect(xml).toContain('<t:TimeZone><t:Bias>-180</t:Bias>');
        expect(xml).toContain('<t:StandardTime><t:Bias>0</t:Bias>');
        expect(xml).toContain('<t:DaylightTime><t:Bias>0</t:Bias>');
    });

    it('never lets an address near the markup: anything but a plain address is refused', () => {
        for (const evil of [
            'a@b.ru</t:Address><t:Evil/>',
            'a@b.ru"><x',
            '<![CDATA[x]]>@b.ru',
            'a&amp;b@c.ru',
            'a@b.ru\n<t:X/>',
            "a'b@c.ru\0",
            'x@y.ru]]>',
        ]) {
            expect(() => userAvailabilitySoap([evil], start, end, moscow), evil).toThrow();
        }
        // The apostrophe is legal in an address and is escaped, not trusted.
        expect(userAvailabilitySoap(["o'brien@corp.ru"], start, end, moscow)).toContain(
            '<t:Address>o&apos;brien@corp.ru</t:Address>',
        );
    });

    it('caps the mailboxes and checks the window and the step', () => {
        const list = (n: number) => Array.from({ length: n }, (_, i) => `u${i}@corp.ru`);
        expect(() => userAvailabilitySoap(list(MAX_MAILBOXES), start, end, moscow)).not.toThrow();
        expect(() => userAvailabilitySoap(list(MAX_MAILBOXES + 1), start, end, moscow)).toThrow();
        expect(() => userAvailabilitySoap(['a@b.ru'], end, start, moscow)).toThrow();
        expect(() => userAvailabilitySoap(['a@b.ru'], start, end, moscow, 0)).toThrow();
        expect(() => userAvailabilitySoap(['a@b.ru'], start, end, moscow, 30.5)).toThrow();
        expect(() => userAvailabilitySoap(['a@b.ru'], start, end, moscow, 60)).not.toThrow();
    });

    it('escapes the five markup characters and removes what XML 1.0 cannot carry', () => {
        expect(escapeXml(`<a href="x">&'</a>`)).toBe(
            '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
        );
        expect(xmlText('a<b>&"\'c')).toBe('a&lt;b&gt;&amp;&quot;&apos;c');
        expect(xmlText('a\0b\u0001c\u001Fd￾e￿')).toBe('abcde');
        expect(xmlText('tab\there\nnewline\r')).toBe('tab\there\nnewline\r');
        expect(xmlText('lone \uD800 high, lone \uDC00 low, pair 😀 ok')).toBe(
            'lone  high, lone  low, pair 😀 ok',
        );
        expect(xmlText('Иван & «Пётр»')).toBe('Иван &amp; «Пётр»');
    });
});

describe('the time zone sent with the request', () => {
    /** The system's offsets for a zone, in `Date#getTimezoneOffset`'s sense: minutes from local time to UTC. */
    function offsets(zone: string) {
        const fmt = new Intl.DateTimeFormat('en-US', {
            timeZone: zone,
            timeZoneName: 'longOffset',
        });
        return (ms: number) => {
            const part = fmt
                .formatToParts(new Date(ms))
                .find((p) => p.type === 'timeZoneName')!.value;
            const m = /GMT([+-])(\d{2}):(\d{2})/.exec(part);
            if (!m) return 0;
            const minutes = Number(m[2]) * 60 + Number(m[3]);
            // `0 - minutes`, not `-minutes`: some ICU versions write UTC as "GMT+00:00", and -0 is not 0 for `toBe`.
            return m[1] === '-' ? minutes : 0 - minutes;
        };
    }
    const at = new Date(2026, 9, 7);

    it('Pacific time: UTC = local + 480, daylight time from the second Sunday of March, standard from the first of November', () => {
        const tz = availabilityTimeZone(at, offsets('America/Los_Angeles'));
        expect(tz.bias).toBe(480);
        expect(tz.standard).toEqual({
            bias: 0,
            time: '02:00:00',
            dayOrder: 1,
            month: 11,
            dayOfWeek: 'Sunday',
        });
        expect(tz.daylight).toEqual({
            bias: -60,
            time: '02:00:00',
            dayOrder: 2,
            month: 3,
            dayOfWeek: 'Sunday',
        });
    });

    it('Central Europe: the last Sundays of October (03:00) and March (02:00)', () => {
        const tz = availabilityTimeZone(at, offsets('Europe/Berlin'));
        expect(tz.bias).toBe(-60);
        expect(tz.standard).toEqual({
            bias: 0,
            time: '03:00:00',
            dayOrder: 5,
            month: 10,
            dayOfWeek: 'Sunday',
        });
        expect(tz.daylight).toEqual({
            bias: -60,
            time: '02:00:00',
            dayOrder: 5,
            month: 3,
            dayOfWeek: 'Sunday',
        });
    });

    it('the southern hemisphere runs the other way round', () => {
        const tz = availabilityTimeZone(at, offsets('Australia/Sydney'));
        expect(tz.bias).toBe(-600);
        expect(tz.daylight).toMatchObject({
            bias: -60,
            month: 10,
            dayOrder: 1,
            dayOfWeek: 'Sunday',
            time: '02:00:00',
        });
        expect(tz.standard).toMatchObject({
            bias: 0,
            month: 4,
            dayOrder: 1,
            dayOfWeek: 'Sunday',
            time: '03:00:00',
        });
    });

    it('zones without daylight saving get the fixed offset and two periods that add nothing', () => {
        for (const [zone, bias] of [
            ['Europe/Moscow', -180],
            ['Asia/Kolkata', -330],
            ['UTC', 0],
            ['Asia/Kathmandu', -345],
        ] as const) {
            const tz = availabilityTimeZone(at, offsets(zone));
            expect(tz.bias, zone).toBe(bias);
            expect(tz.standard.bias).toBe(0);
            expect(tz.daylight.bias).toBe(0);
        }
    });

    it('an odd pattern (four switches a year) falls back to the offset in force on that day', () => {
        const odd = (ms: number) => {
            const d = new Date(ms);
            const m = d.getUTCMonth();
            return m === 2 || m === 4 || m === 8 || m === 10 ? -240 : -180;
        };
        const tz = availabilityTimeZone(new Date(2026, 4, 10), odd);
        expect(tz.bias).toBe(-240);
        expect(tz.daylight.bias).toBe(0);
    });

    it('reads this computer by default', () => {
        const tz = availabilityTimeZone(new Date(2026, 9, 5));
        expect(tz.bias).toBe(new Date(2026, 9, 5).getTimezoneOffset());
    });
});
