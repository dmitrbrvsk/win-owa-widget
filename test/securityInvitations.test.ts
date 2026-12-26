import { describe, expect, it } from 'vitest';

import { htmlToText } from '../src/main/owa/parse';
import { detectMeetingUrl, safeUrl } from '../src/shared/meeting-url';

describe('a hostile invitation cannot stall the app', () => {
    const time = (fn: () => unknown) => {
        const t = performance.now();
        fn();
        return performance.now() - t;
    };
    const big = 'a'.repeat(20_000);

    it('link detection is linear on long runs of name characters (was 300 ms per 20 KB, per field, per meeting)', () => {
        expect(time(() => detectMeetingUrl(big))).toBeLessThan(60);
        expect(time(() => detectMeetingUrl('a-'.repeat(10_000)))).toBeLessThan(60);
        expect(time(() => detectMeetingUrl('a.'.repeat(10_000)))).toBeLessThan(60);
        expect(time(() => detectMeetingUrl('.ktalk.ru'.repeat(2000)))).toBeLessThan(60);
    });

    it('a meeting with a hostile location and five hostile bodies maps in a few ms (was 2 s)', async () => {
        const { mapCalendarItem } = await import('../src/main/owa/parse');
        const body = { Value: big };
        const ms = time(() =>
            mapCalendarItem({
                Subject: 's',
                Start: '2026-10-08T10:00:00',
                End: '2026-10-08T11:00:00',
                Location: { DisplayName: big },
                TextBody: body,
                UniqueBody: body,
                Body: body,
                NormalizedBody: body,
                Preview: big,
            }),
        );
        expect(ms).toBeLessThan(150);
    });

    it('htmlToText: unclosed links, long runs of spaces and tabs (was 8 s for 400 KB of anchors)', () => {
        expect(time(() => htmlToText('<a href="https://x.y">'.repeat(18_000)))).toBeLessThan(300);
        expect(time(() => htmlToText('<a href="https://x.y">t'.repeat(17_000)))).toBeLessThan(300);
        expect(time(() => htmlToText(`${' '.repeat(400_000)}x`))).toBeLessThan(300);
        expect(time(() => htmlToText('\t '.repeat(200_000)))).toBeLessThan(300);
        expect(time(() => htmlToText('&a'.repeat(200_000)))).toBeLessThan(300);
    });

    it('htmlToText keeps reading real links', () => {
        expect(
            htmlToText(
                '<p>See <a href="https://a.b/c">the plan</a> and <A HREF="https://d.e">https://d.e</A>.</p>',
            ),
        ).toBe('See the plan (https://a.b/c) and https://d.e.');
        expect(htmlToText('<a name="x">anchor</a> <a href="https://a.b/">ok</a>')).toBe(
            'anchor ok (https://a.b/)',
        );
    });

    it('the server page parsers are linear too (the login form pattern took over 20 s)', async () => {
        const { parseLoginForm, owaLoginForm, extractCanaryFromHtml } =
            await import('../src/main/owa/parse');
        const page = 'https://o.x.ru/owa/auth/logon.aspx';
        expect(
            time(() =>
                parseLoginForm(
                    `<form action="/owa/auth.owa">${'<input type="hidden" '.repeat(20_000)}`,
                    page,
                    'https://o.x.ru',
                ),
            ),
        ).toBeLessThan(300);
        expect(
            time(() => parseLoginForm('<form '.repeat(40_000), page, 'https://o.x.ru')),
        ).toBeLessThan(300);
        expect(
            time(() =>
                owaLoginForm(
                    `<input type="password"><form action="/owa/auth.owa">${'<input '.repeat(400_000)}`,
                    page,
                    'https://o.x.ru',
                ),
            ),
        ).toBeLessThan(300);
        expect(time(() => extractCanaryFromHtml('X-OWA-CANARY'.repeat(1_000_000)))).toBeLessThan(
            500,
        ); // never finished in 60 s before
    });

    it('a flood of hidden fields is capped', async () => {
        const { parseLoginForm } = await import('../src/main/owa/parse');
        const html = `<form action="/owa/auth.owa">${'<input type="hidden" name="a" value="b">'.repeat(5000)}`;
        expect(
            parseLoginForm(html, 'https://o.x.ru/owa/', 'https://o.x.ru').hiddenFields.length,
        ).toBeLessThanOrEqual(64);
    });
});

describe('link detection edge cases', () => {
    it('KTalk: the host must really be ktalk.ru', () => {
        expect(detectMeetingUrl('https://a.ktalk.ru.evil.example/x')).toBeNull();
        expect(detectMeetingUrl('team.ktalk.rus/x')).toBeNull();
        expect(detectMeetingUrl('x.ktalk.ru.')?.url).toBe('https://x.ktalk.ru/');
        expect(detectMeetingUrl('join: https://a.b.ktalk.ru/room/1, please')?.url).toBe(
            'https://a.b.ktalk.ru/room/1',
        );
        expect(detectMeetingUrl('Подключайтесь: team.ktalk.ru/xyz.')?.url).toBe(
            'https://team.ktalk.ru/xyz',
        );
    });
    it('preserves KTalk offsets after Unicode text and keeps the original room case', () => {
        for (const link of ['TEAM.ktalk.ru/Room', 'HTTPS://TEAM.KTALK.RU/Room']) {
            expect(detectMeetingUrl(`İstanbul: ${link}`)).toEqual({
                platform: 'ktalk',
                url: 'https://team.ktalk.ru/Room',
            });
        }
    });
    it('skips repeated KTalk suffixes inside a longer host and finds the next room', () => {
        const host = `team${'.ktalk.ru'.repeat(2000)}.example`;
        expect(detectMeetingUrl(host)).toBeNull();
        expect(detectMeetingUrl(`${host} TEAM.KTALK.RU/Room`)).toEqual({
            platform: 'ktalk',
            url: 'https://team.ktalk.ru/Room',
        });
    });
    it('the returned link is the normalized one and never carries hidden characters', () => {
        expect(safeUrl('https://a.zoom.us/j/1‮cod.exe')).toBeNull();
        expect(safeUrl('https://a.zoom.us/j/1\u0007')).toBeNull();
        expect(detectMeetingUrl('https://a.zoom.us/j/1‮txt')).toBeNull();
        expect(detectMeetingUrl('https://a.zoom.us/j/1')?.url).toBe('https://a.zoom.us/j/1');
    });
});

describe('server-supplied fields are clipped and cleaned', () => {
    const base = {
        ItemId: { Id: 'AAMk1', ChangeKey: 'DwAA' },
        Start: '2026-10-07T10:00:00+03:00',
        End: '2026-10-07T10:30:00+03:00',
    };
    it('cuts long text and drops bidi overrides and control characters', async () => {
        const { mapCalendarItem } = await import('../src/main/owa/parse');
        const e = mapCalendarItem({
            ...base,
            Subject: `Отчёт ‮gpj.exe\u0007${'я'.repeat(5000)}`,
            Location: { DisplayName: 'x'.repeat(5000) },
            Organizer: { Mailbox: { Name: 'n'.repeat(5000) } },
            Preview: 'p'.repeat(50_000),
        })!;
        expect(e.title.length).toBeLessThanOrEqual(500);
        // eslint-disable-next-line no-control-regex -- Control-character pattern checks sanitization of untrusted server text.
        expect(e.title).not.toMatch(/[‮\u0007]/);
        expect(e.location!.length).toBeLessThanOrEqual(500);
        expect(e.organizer!.length).toBeLessThanOrEqual(200);
        expect(e.bodyPreview!.length).toBeLessThanOrEqual(600);
    });
    it('caps the number of meetings and attendees', async () => {
        const { parseCalendarView } = await import('../src/main/owa/calendar-range');
        const { parseEventDetails } = await import('../src/main/owa/parse');
        const items = Array.from({ length: 5000 }, (_, i) => ({
            ...base,
            Subject: `m${i}`,
            ItemId: { Id: `id${i}` },
        }));
        expect(() => parseCalendarView({ Body: { Items: items } })).toThrow('неполный календарь');
        const many = Array.from({ length: 5000 }, (_, i) => ({ Mailbox: { Name: `p${i}` } }));
        const d = parseEventDetails({ Body: { RequiredAttendees: many, OptionalAttendees: many } });
        expect(d.attendees.length).toBeLessThanOrEqual(1000);
    });
    it('survives absurd nesting', async () => {
        const { parseEventDetails, defaultCalendarFolder } = await import('../src/main/owa/parse');
        let deep: unknown = { RequiredAttendees: [{ Mailbox: { Name: 'x' } }] };
        for (let i = 0; i < 20_000; i++) deep = { n: deep };
        expect(() => parseEventDetails(deep)).not.toThrow();
        expect(() => defaultCalendarFolder(deep)).not.toThrow();
    });
    it('never sends markup from an invitation to the window', async () => {
        const { parseEventDetails } = await import('../src/main/owa/parse');
        const d = parseEventDetails({
            Body: {
                Body: {
                    Value: '<p onclick="x()">Hi</p><script>alert(1)</script>',
                    BodyType: 'HTML',
                },
            },
        });
        expect(d.bodyText).toBe('Hi');
        expect(JSON.stringify(d)).not.toContain('script');
    });
});
