import { describe, expect, it } from 'vitest';

import {
    parseCreateItemResponse,
    parseResolveNames,
    resolveNamesSoap,
} from '../src/main/owa/ews-meeting';
import { decodeXmlText, xmlAttr, xmlTokens } from '../src/main/owa/xml';

import { time } from './createFixtures';

describe('ResolveNames', () => {
    const entry = (name: string, email: string, routing = 'SMTP') =>
        `<t:Resolution><t:Mailbox><t:Name>${name}</t:Name><t:EmailAddress>${email}</t:EmailAddress><t:RoutingType>${routing}</t:RoutingType><t:MailboxType>Mailbox</t:MailboxType></t:Mailbox><t:Contact><t:DisplayName>${name}</t:DisplayName><t:EmailAddresses><t:Entry Key="EmailAddress1">SMTP:${email}</t:Entry></t:EmailAddresses><t:ContactSource>ActiveDirectory</t:ContactSource></t:Contact></t:Resolution>`;
    const answer = (entries: string, cls = 'Success', code = 'NoError') =>
        `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><ResolveNamesResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns="http://schemas.microsoft.com/exchange/services/2006/messages"><m:ResponseMessages><m:ResolveNamesResponseMessage ResponseClass="${cls}"><m:ResponseCode>${code}</m:ResponseCode><m:ResolutionSet TotalItemsInView="2" IncludesLastItemInRange="true">${entries}</m:ResolutionSet></m:ResolveNamesResponseMessage></m:ResponseMessages></ResolveNamesResponse></soap:Body></soap:Envelope>`;

    it('asks the directory with the typed text escaped', () => {
        const xml = resolveNamesSoap('Иван <&"> ]]>');
        expect(xml).toContain(
            '<m:ResolveNames ReturnFullContactData="false" SearchScope="ActiveDirectory">',
        );
        expect(xml).toContain(
            '<m:UnresolvedEntry>Иван &lt;&amp;&quot;&gt; ]]&gt;</m:UnresolvedEntry>',
        );
        expect(xml).not.toContain('<![CDATA[');
    });

    it('reads name and address of each mailbox', () => {
        const r = parseResolveNames(
            answer(
                entry('Иван Иванов', 'i.ivanov@example.com') +
                    entry('Иван Петров', 'ivan.petrov@example.com'),
            ),
        );
        expect(r.people).toEqual([
            { name: 'Иван Иванов', email: 'i.ivanov@example.com' },
            { name: 'Иван Петров', email: 'ivan.petrov@example.com' },
        ]);
        expect(r.code).toBe('NoError');
    });

    it('treats "several matches" as a normal answer and keeps at most 8', () => {
        const many = Array.from({ length: 100 }, (_, i) =>
            entry(`Человек ${i}`, `p${i}@example.com`),
        ).join('');
        const r = parseResolveNames(answer(many, 'Warning', 'ErrorNameResolutionMultipleResults'));
        expect(r.people).toHaveLength(8);
        expect(r.people[0].email).toBe('p0@example.com');
        expect(r.code).toBe('ErrorNameResolutionMultipleResults');
        expect(parseResolveNames(answer(many), 3).people).toHaveLength(3);
    });

    it('answers "nothing found" with no people and the code', () => {
        const none = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><m:ResolveNamesResponse xmlns:m="x"><m:ResponseMessages><m:ResolveNamesResponseMessage ResponseClass="Error"><m:MessageText>No results were found.</m:MessageText><m:ResponseCode>ErrorNameResolutionNoResults</m:ResponseCode></m:ResolveNamesResponseMessage></m:ResponseMessages></m:ResolveNamesResponse></s:Body></s:Envelope>`;
        expect(parseResolveNames(none)).toEqual({
            people: [],
            code: 'ErrorNameResolutionNoResults',
        });
        expect(parseResolveNames('')).toEqual({ people: [], code: undefined });
        expect(parseResolveNames('<html>nope</html>').people).toEqual([]);
    });

    it('cleans names, and drops anything that cannot go into an invitation', () => {
        const r = parseResolveNames(
            answer(
                entry('Evil\u202E Name\0\nLine two', 'good@example.com') +
                    entry('X.500 user', '/o=Corp/ou=Exchange/cn=Recipients/cn=user', 'EX') +
                    entry('Legacy', 'legacy@example.com', 'EX') +
                    entry('Broken', 'not-an-email') +
                    entry('Header injection', 'a@x.ru\r\nBcc: e@x.ru') +
                    entry('Duplicate', 'GOOD@example.com') +
                    entry('', 'noname@example.com') +
                    entry('Tom &amp; Jerry &#1103; &lt;b&gt;', 'tom@example.com') +
                    entry('Л'.repeat(500), 'long@example.com'),
            ),
        );
        expect(r.people.map((p) => p.email)).toEqual([
            'good@example.com',
            'noname@example.com',
            'tom@example.com',
            'long@example.com',
        ]);
        expect(r.people[0].name).toBe('Evil Name Line two');
        expect(r.people[1].name).toBe('noname@example.com');
        expect(r.people[2].name).toBe('Tom & Jerry я <b>');
        expect(r.people[3].name).toHaveLength(100);
        // eslint-disable-next-line no-control-regex -- Control-character pattern checks sanitization of untrusted server text.
        for (const p of r.people) expect(p.name).not.toMatch(/[\u0000-\u001F\u202E]/);
    });

    it('reads CDATA and any namespace prefix, and ignores the Contact part', () => {
        const r = parseResolveNames(
            '<x:ResolutionSet xmlns:x="u"><x:Resolution><x:Mailbox><x:Name><![CDATA[Иван <И.>]]></x:Name><x:EmailAddress>i@example.com</x:EmailAddress></x:Mailbox><x:Contact><x:EmailAddress>other@example.com</x:EmailAddress><x:Name>Other</x:Name></x:Contact></x:Resolution></x:ResolutionSet>',
        );
        expect(r.people).toEqual([{ name: 'Иван <И.>', email: 'i@example.com' }]);
    });

    it('survives hostile XML in linear time', () => {
        const hostile: Array<[string, string]> = [
            ['unclosed Mailbox', '<t:Mailbox>'.repeat(200_000)],
            ['open angle brackets', '<'.repeat(1_000_000)],
            ['deep nesting', '<a>'.repeat(300_000)],
            [
                'one huge text',
                `<t:Mailbox><t:Name>${'x'.repeat(5_000_000)}</t:Name><t:EmailAddress>a@x.ru</t:EmailAddress></t:Mailbox>`,
            ],
            ['many tiny tags', '<t:Name/>'.repeat(300_000)],
            [
                'entity bomb',
                `<!DOCTYPE x [${'<!ENTITY a "aaaaaaaaaa">'.repeat(2000)}]><t:Mailbox><t:Name>&a;&a;&a;</t:Name><t:EmailAddress>a@x.ru</t:EmailAddress></t:Mailbox>`,
            ],
            ['comments', '<!--'.repeat(300_000)],
            ['cdata', '<![CDATA['.repeat(300_000)],
            ['attribute soup', `<t:Mailbox ${'a="b" '.repeat(500_000)}>`],
            [
                'prototype names',
                '<t:Mailbox><constructor>x</constructor><__proto__>y</__proto__><toString>z</toString></t:Mailbox>',
            ],
        ];
        for (const [name, xml] of hostile) {
            let r: ReturnType<typeof parseResolveNames> | undefined;
            const ms = time(() => {
                r = parseResolveNames(xml);
            });
            expect(ms, name).toBeLessThan(1500);
            expect(r!.people.length, name).toBeLessThanOrEqual(8);
            expect(parseCreateItemResponse(xml).ok, name).toBe(false);
        }
        // the bomb is not expanded: the entity stays text, the name is whatever literal text is there
        const bomb = parseResolveNames(
            `<!DOCTYPE x [<!ENTITY a "${'a'.repeat(1000)}">]><t:Mailbox><t:Name>&a;</t:Name><t:EmailAddress>a@x.ru</t:EmailAddress></t:Mailbox>`,
        );
        expect(bomb.people[0].name.length).toBeLessThan(300);
    });
});

describe('XML tokenizer', () => {
    it('yields tags, text, CDATA and skips comments, declarations and DOCTYPE', () => {
        const toks = [
            ...xmlTokens(
                '<?xml version="1.0"?><!DOCTYPE a><!-- c --><a:b x="1">t&amp;u<c/><![CDATA[<raw>]]></a:b>',
            ),
        ];
        expect(toks).toEqual([
            { t: 'open', name: 'b', attrs: 'x="1"', selfClosing: false },
            { t: 'text', text: 't&u' },
            { t: 'open', name: 'c', attrs: '', selfClosing: true },
            { t: 'text', text: '<raw>' },
            { t: 'close', name: 'b' },
        ]);
    });

    it('stops at a tag that never closes', () => {
        expect([...xmlTokens('<a>text<b')]).toEqual([
            { t: 'open', name: 'a', attrs: '', selfClosing: false },
            { t: 'text', text: 'text' },
        ]);
    });

    it('reads attributes in either quote style and decodes entities', () => {
        expect(xmlAttr('ResponseClass="Success" x="1"', 'ResponseClass')).toBe('Success');
        expect(xmlAttr("a:ResponseClass='Er&amp;ror'", 'ResponseClass')).toBe('Er&ror');
        expect(xmlAttr('xResponseClass="no"', 'ResponseClass')).toBeUndefined();
        expect(decodeXmlText('&lt;&gt;&amp;&quot;&apos;&#65;&#x42;&#0;&#xD800;&bogus;')).toBe(
            '<>&"\'AB&#0;&#xD800;&bogus;',
        );
    });
});
