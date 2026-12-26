import { expect, it } from 'vitest';

import { createMeetingSoap } from '../src/main/owa/ews-meeting';
import { parseEventDetails } from '../src/main/owa/parse';
import { editableAgenda } from '../src/shared/agenda';
import { parseCreateMeeting } from '../src/shared/validate-meetings';

it('keeps table, list and emphasis semantics without exposing HTML, attributes or executable content', () => {
    const details = parseEventDetails({
        TextBody: { Value: 'Summary' },
        Body: {
            BodyType: 'HTML',
            Value: '<table onclick="bad"><tr><td>A &amp; B</td></tr></table><ul><li><b>Plan</b></li></ul><script>hidden</script><img src="https://invalid.example">',
        },
    });
    expect(details.bodyText).toBe('Summary');
    expect(details.agenda).toEqual([
        {
            tag: 'table',
            children: [
                {
                    tag: 'tbody',
                    children: [{ tag: 'tr', children: [{ tag: 'td', children: ['A & B'] }] }],
                },
            ],
        },
        { tag: 'ul', children: [{ tag: 'li', children: [{ tag: 'strong', children: ['Plan'] }] }] },
    ]);
});
it('falls back to the full text for a document too deeply nested to render safely', () => {
    const result = parseEventDetails({
        Body: { BodyType: 'HTML', Value: `${'<div>'.repeat(100)}Agenda${'</div>'.repeat(100)}` },
    });
    expect(result.agenda).toBeUndefined();
    expect(result.bodyText).toBe('Agenda');
});

const input = {
    title: 'Review',
    start: '2027-01-11T09:00:00Z',
    end: '2027-01-11T10:00:00Z',
    location: '',
    requiredAttendees: [],
    optionalAttendees: [],
    body: 'untrusted summary',
    recurrence: { kind: 'none' },
};
const now = new Date('2027-01-10T00:00:00Z');
it('derives the confirmation from the same formatted tree it sends and escapes literal markup twice', () => {
    const draft = parseCreateMeeting(
        {
            ...input,
            agenda: [
                { tag: 'strong', children: ['A & <B>'] },
                { tag: 'ol', children: [{ tag: 'li', children: ['Done'] }] },
            ],
        },
        now,
    );
    expect(draft.body).toContain('A & <B>');
    const xml = createMeetingSoap(draft);
    expect(xml).toContain('BodyType="HTML"');
    expect(xml).toContain('&lt;strong&gt;A &amp;amp; &amp;lt;B&amp;gt;&lt;/strong&gt;');
    expect(xml).not.toContain('untrusted summary');
});
it.each(['script', 'img', 'a', 'div onclick="x"'])(
    'rejects disallowed outgoing markup %s',
    (tag) => {
        expect(() =>
            parseCreateMeeting({ ...input, agenda: [{ tag, children: ['hello'] }] }, now),
        ).toThrow();
    },
);

it('handles inline Outlook emphasis, nested links, hidden content and headings without a BodyType hint', () => {
    const details = parseEventDetails({
        Body: {
            Value: '<h2>Review</h2><span style="font-weight:700;font-style:italic;background-color:yellow">Ready</span><a href="https://example.org/doc"><b>Open</b></a><span hidden>secret</span>',
        },
    });
    const preview = JSON.stringify(details.agenda);
    for (const text of ['strong', 'em', 'mark', 'h2', 'https://example.org/doc'])
        expect(preview).toContain(text);
    expect(preview).not.toContain('secret');
});
it('rejects invalid or oversized formatting trees before submitting to Exchange', () => {
    for (const agenda of [
        [{ tag: 'br', children: ['x'] }],
        ['x'.repeat(20_001)],
        Array.from({ length: 4001 }, () => '.'),
    ]) {
        expect(() => parseCreateMeeting({ ...input, agenda }, now)).toThrow();
    }
});

it('keeps boundaries around Chromium blocks, lists and table rows in the confirmation', () => {
    const agenda = [
        'First',
        { tag: 'div', children: ['Second'] },
        { tag: 'div', children: [{ tag: 'br', children: [] }] },
        'Next ',
        { tag: 'strong', children: ['topic'] },
        {
            tag: 'ul',
            children: [
                { tag: 'li', children: ['One'] },
                { tag: 'li', children: ['Two'] },
            ],
        },
        {
            tag: 'table',
            children: [
                {
                    tag: 'tbody',
                    children: [
                        {
                            tag: 'tr',
                            children: [
                                { tag: 'td', children: ['Item'] },
                                { tag: 'td', children: ['Owner'] },
                            ],
                        },
                    ],
                },
            ],
        },
    ];
    expect(parseCreateMeeting({ ...input, agenda }, now).body).toBe(
        'First\nSecond\n\nNext topic\nOne\nTwo\nItem\tOwner',
    );
});
it('does not turn relative targets, fragments or bare names into external web addresses', () => {
    const result = parseEventDetails({
        Body: {
            BodyType: 'HTML',
            Value: '<strong>Links</strong><a href="/owa/file">File</a><a href="slides">Slides</a><a href="//server/path">Folder</a><a href="https://example.org/doc">Doc</a>',
        },
    });
    const content = JSON.stringify(result.agenda);
    expect(content).toContain('https://example.org/doc');
    expect(content).not.toMatch(/https:\/\/(owa|slides|server)/);
});

it('drops line breaks of the HTML source but keeps spaces between words and preformatted text', () => {
    const details = parseEventDetails({
        Body: {
            BodyType: 'HTML',
            Value: '\r\n<h2>\r\n  Plan\r\n</h2>\r\n<p>Long\r\nline <b>one</b> <i>two</i></p>\r\n<p>&nbsp;</p>\r\n<pre>a\n  b</pre>\r\n',
        },
    });
    expect(details.agenda).toEqual([
        { tag: 'h2', children: ['Plan'] },
        {
            tag: 'p',
            children: [
                'Long line ',
                { tag: 'strong', children: ['one'] },
                ' ',
                { tag: 'em', children: ['two'] },
            ],
        },
        { tag: 'p', children: ['\u00A0'] },
        { tag: 'pre', children: ['a\n  b'] },
    ]);
});

it('opens only a description that the form can save', () => {
    expect(editableAgenda(undefined)).toBeUndefined();
    expect(editableAgenda([{ tag: 'p', children: ['Plan'] }])).toHaveLength(1);
    expect(editableAgenda([{ tag: 'strong', children: ['x'.repeat(20_001)] }])).toBeUndefined();
    expect(
        editableAgenda(
            Array.from({ length: 1500 }, () => ({ tag: 'p', children: ['Fourteen chars'] })),
        ),
    ).toBeUndefined();
    expect(editableAgenda([{ tag: 'p', children: [] }])).toBeUndefined();
});
