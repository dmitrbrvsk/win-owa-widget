import { describe, expect, it } from 'vitest';

import { CREATE_ITEM_ACTION, createMeetingSoap, xmlText } from '../src/main/owa/ews-meeting';
import { xmlTokens } from '../src/main/owa/xml';

import { meeting } from './createFixtures';

describe('the XML text of a request', () => {
    it('escapes markup, quotes and CDATA tricks', () => {
        expect(xmlText(`<a href="x">&'</a>`)).toBe(
            '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
        );
        expect(xmlText(']]><t:Evil/>')).toBe(']]&gt;&lt;t:Evil/&gt;');
        expect(xmlText('<![CDATA[x]]>')).toBe('&lt;![CDATA[x]]&gt;');
    });

    it('drops what XML cannot carry', () => {
        expect(xmlText('a\0b\u0001c\uFFFEd\uFFFFe')).toBe('abcde');
        expect(xmlText('a\uD800b')).toBe('ab'); // an unpaired surrogate
        expect(xmlText('😀 \t\n')).toBe('😀 \t\n'); // a proper pair, tab and line feed stay
    });
});

describe('CreateItem request', () => {
    const names = (xml: string) =>
        [...xmlTokens(xml)].filter((t) => t.t === 'open').map((t) => (t as { name: string }).name);
    /** The text directly inside the element with this name (an envelope's own `Body` has only whitespace and is skipped). */
    const textOf = (xml: string, name: string) => {
        const stack: string[] = [];
        let found = '';
        let current = '';
        for (const t of xmlTokens(xml)) {
            if (t.t === 'open') {
                stack.push(t.name);
                if (t.name === name) current = '';
            } else if (t.t === 'text') {
                if (stack.at(-1) === name) current += t.text;
            } else {
                if (t.name === name) {
                    if (current.trim()) found = current;
                    current = ''; // the envelope's own `Body` must not inherit the item's text
                }
                stack.pop();
            }
        }
        return found;
    };

    it('is a CalendarItem with the invitations sent to everybody and a copy saved', () => {
        const xml = createMeetingSoap(
            meeting({
                requiredAttendees: ['a@example.com', 'b@example.com'],
                optionalAttendees: ['c@example.com'],
                location: 'Байкал',
                body: 'Повестка',
            }),
            'Russian Standard Time',
        );
        expect(xml).toContain('<m:CreateItem SendMeetingInvitations="SendToAllAndSaveCopy">');
        expect(xml).toContain('<t:RequestServerVersion Version="Exchange2013_SP1"/>');
        expect(xml).toContain('<t:Subject>Синк</t:Subject>');
        expect(xml).toContain('<t:Body BodyType="Text">Повестка</t:Body>');
        expect(xml).toContain('<t:Location>Байкал</t:Location>');
        expect(xml).toMatch(
            /<t:RequiredAttendees><t:Attendee><t:Mailbox><t:EmailAddress>a@example.com<\/t:EmailAddress><\/t:Mailbox><\/t:Attendee><t:Attendee><t:Mailbox><t:EmailAddress>b@example.com<\/t:EmailAddress><\/t:Mailbox><\/t:Attendee><\/t:RequiredAttendees>/,
        );
        expect(xml).toMatch(
            /<t:OptionalAttendees><t:Attendee><t:Mailbox><t:EmailAddress>c@example.com<\/t:EmailAddress><\/t:Mailbox><\/t:Attendee><\/t:OptionalAttendees>/,
        );
        expect(CREATE_ITEM_ACTION).toBe(
            '"http://schemas.microsoft.com/exchange/services/2006/messages/CreateItem"',
        );
    });

    it('follows the order of the EWS schema', () => {
        const xml = createMeetingSoap(
            meeting({ optionalAttendees: ['c@example.com'], location: 'L', body: 'B' }),
            'UTC',
        );
        const order = [
            'Subject',
            'Body',
            'Start',
            'End',
            'Location',
            'RequiredAttendees',
            'OptionalAttendees',
        ].map((n) => xml.indexOf(`<t:${n}`));
        expect(order.every((i) => i > 0)).toBe(true);
        expect([...order].toSorted((a, b) => a - b)).toEqual(order);
    });

    it('writes the times as UTC instants with Z, whatever offset the input had', () => {
        expect(
            createMeetingSoap(
                meeting({ start: '2026-10-08T07:00:00.000Z', end: '2026-10-08T07:30:00.000Z' }),
            ),
        ).toMatch(
            /<t:Start>2026-10-08T07:00:00Z<\/t:Start>\s*<t:End>2026-10-08T07:30:00Z<\/t:End>/,
        );
        expect(
            createMeetingSoap(
                meeting({ start: '2026-10-08T10:00:00+03:00', end: '2026-10-08T23:59:59-05:00' }),
            ),
        ).toMatch(
            /<t:Start>2026-10-08T07:00:00Z<\/t:Start>\s*<t:End>2026-10-09T04:59:59Z<\/t:End>/,
        );
        // a meeting across midnight keeps its real end
        expect(
            createMeetingSoap(
                meeting({ start: '2026-10-08T20:30:00Z', end: '2026-10-08T21:30:00Z' }),
            ),
        ).toContain('<t:End>2026-10-08T21:30:00Z</t:End>');
        expect(createMeetingSoap(meeting())).not.toMatch(/<t:(Start|End)>[^<]*[+-]\d\d:\d\d</);
    });

    it('puts the Windows time zone into TimeZoneContext, and leaves it out when it is not a plain id', () => {
        expect(createMeetingSoap(meeting(), 'Russian Standard Time')).toContain(
            '<t:TimeZoneContext><t:TimeZoneDefinition Id="Russian Standard Time"/></t:TimeZoneContext>',
        );
        expect(createMeetingSoap(meeting(), 'Russia TZ 2 Standard Time')).toContain(
            'Id="Russia TZ 2 Standard Time"',
        );
        expect(createMeetingSoap(meeting())).not.toContain('TimeZoneContext');
        expect(createMeetingSoap(meeting(), '"/><t:Evil/>')).not.toContain('TimeZoneContext');
        expect(createMeetingSoap(meeting(), 'x'.repeat(500))).not.toContain('TimeZoneContext');
    });

    it('only saves the meeting when nobody is invited', () => {
        const xml = createMeetingSoap(meeting({ requiredAttendees: [], optionalAttendees: [] }));
        expect(xml).toContain('SendMeetingInvitations="SendToNone"');
        expect(xml).not.toContain('Attendees');
        expect(xml).not.toContain('<t:Body');
        expect(xml).not.toContain('<t:Location');
    });

    it('cannot be broken out of by what the person typed', () => {
        const evil = '</t:Subject><t:Evil a="1"/>"\'&<![CDATA[x]]>';
        const xml = createMeetingSoap(
            meeting({ title: evil, location: evil, body: `${evil}\n${evil}` }),
            'UTC',
        );
        expect(xml).not.toContain('<t:Evil');
        expect(xml).not.toContain('<![CDATA[');
        expect(names(xml).filter((n) => n === 'Evil')).toEqual([]);
        expect(names(xml).filter((n) => n === 'Subject')).toHaveLength(1);
        // one Body of the item (the other `Body` is the SOAP envelope's own)
        expect(xml.match(/<t:Body\b/g)).toHaveLength(1);
        expect(names(xml).filter((n) => n === 'Body')).toHaveLength(2);
        expect(names(xml).filter((n) => n === 'Location')).toHaveLength(1);
        // read back through the tokenizer, the text is exactly what was typed
        expect(textOf(xml, 'Subject')).toBe(evil);
        expect(textOf(xml, 'Location')).toBe(evil);
        expect(textOf(xml, 'Body')).toBe(`${evil}\n${evil}`);
    });

    it('refuses an address or a time that is not valid, even from a careless caller', () => {
        for (const a of [
            'a@x.ru"><t:Evil/>',
            'a@x.ru</t:EmailAddress>',
            'nope',
            'a@x.ru\nb@x.ru',
        ]) {
            expect(() => createMeetingSoap(meeting({ requiredAttendees: [a] })), a).toThrow();
            expect(() => createMeetingSoap(meeting({ optionalAttendees: [a] })), a).toThrow();
        }
        for (const t of ['2026-10-08T07:00:00', 'x', '<t:Evil/>', '2026-02-31T10:00:00Z']) {
            expect(() => createMeetingSoap(meeting({ start: t })), t).toThrow();
            expect(() => createMeetingSoap(meeting({ end: t })), t).toThrow();
        }
    });

    it('strips characters XML cannot carry from the text', () => {
        const xml = createMeetingSoap(meeting({ title: 'a\u0001b\uFFFFc', body: 'x\0y' }));
        expect(xml).toContain('<t:Subject>abc</t:Subject>');
        expect(xml).toContain('>xy</t:Body>');
    });
});
