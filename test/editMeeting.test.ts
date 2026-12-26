import { describe, expect, it } from 'vitest';

import {
    cancelMeetingSoap,
    changedFields,
    type MeetingField,
    updateMeetingSoap,
} from '../src/main/owa/ews-meeting';
import { type AgendaNode } from '../src/shared/agenda';
import { type EditMeetingInput } from '../src/shared/types';

import { after, before } from './editMeetingFixtures';

describe('what a change actually touches', () => {
    it('finds nothing to send when nothing moved', () => {
        expect(changedFields(before(), after())).toEqual([]);
    });

    it('sends the time as a pair, because moving one end past the other would be refused', () => {
        expect(
            changedFields(
                before(),
                after({ start: '2026-10-08T08:00:00.000Z', end: '2026-10-08T08:30:00.000Z' }),
            ),
        ).toEqual(['start', 'end']);
        expect(changedFields(before(), after({ end: '2026-10-08T08:30:00.000Z' }))).toEqual([
            'start',
            'end',
        ]);
    });

    it('notices each field on its own', () => {
        expect(changedFields(before(), after({ title: 'Другой синк' }))).toEqual(['title']);
        expect(changedFields(before(), after({ body: '' }))).toEqual(['body']);
        expect(changedFields(before(), after({ location: '' }))).toEqual(['location']);
        expect(
            changedFields(
                before(),
                after({ requiredAttendees: ['a@example.com', 'b@example.com'] }),
            ),
        ).toEqual(['requiredAttendees']);
        expect(changedFields(before(), after({ optionalAttendees: ['c@example.com'] }))).toEqual([
            'optionalAttendees',
        ]);
    });

    it('does not call a different spelling of the same address a change', () => {
        expect(changedFields(before(), after({ requiredAttendees: ['A@Example.com'] }))).toEqual(
            [],
        );
    });
});

describe('the UpdateItem request', () => {
    const build = (fields: MeetingField[], over: Partial<EditMeetingInput> = {}, b = before()) =>
        updateMeetingSoap(b, after(over), fields);

    it('carries the item and its change key, so a race is refused instead of overwriting', () => {
        const xml = build(['title'], { title: 'Новая тема' });
        expect(xml).toContain('<t:ItemId Id="AAMk1" ChangeKey="CK1"/>');
        expect(xml).toContain('<t:Subject>Новая тема</t:Subject>');
    });

    it('sets only the fields that changed', () => {
        const xml = build(['title'], { title: 'Новая тема' });
        expect(xml).not.toContain('calendar:Start');
        expect(xml).not.toContain('calendar:RequiredAttendees');
        expect(xml.match(/<t:SetItemField>/g)).toHaveLength(1);
    });

    it('tells everyone when the meeting has attendees, and nobody when it has none', () => {
        expect(build(['title'], { title: 'X' })).toContain(
            'SendMeetingInvitationsOrCancellations="SendToAllAndSaveCopy"',
        );
        const alone = before({ requiredAttendees: [], optionalAttendees: [] });
        expect(
            updateMeetingSoap(alone, after({ title: 'X', requiredAttendees: [] }), ['title']),
        ).toContain('SendMeetingInvitationsOrCancellations="SendToNone"');
    });

    it('still tells the people who are being removed', () => {
        // They are attendees of the meeting as it stands, so the cancellation has to reach them.
        expect(
            updateMeetingSoap(before(), after({ requiredAttendees: [] }), ['requiredAttendees']),
        ).toContain('SendToAllAndSaveCopy');
    });

    it('deletes a description or a place that became empty instead of setting it to nothing', () => {
        expect(build(['body'], { body: '' })).toContain(
            '<t:DeleteItemField><t:FieldURI FieldURI="item:Body"/></t:DeleteItemField>',
        );
        expect(build(['location'], { location: '' })).toContain(
            '<t:DeleteItemField><t:FieldURI FieldURI="calendar:Location"/></t:DeleteItemField>',
        );
        expect(build(['body'], { body: 'Новая повестка' })).toContain(
            '<t:Body BodyType="Text">Новая повестка</t:Body>',
        );
    });

    it('writes the times as UTC instants, as creating does', () => {
        const xml = build(['start', 'end'], {
            start: '2026-10-08T08:00:00+03:00',
            end: '2026-10-08T09:00:00+03:00',
        });
        expect(xml).toContain('<t:Start>2026-10-08T05:00:00Z</t:Start>');
        expect(xml).toContain('<t:End>2026-10-08T06:00:00Z</t:End>');
    });

    it('leaves a hostile subject as text', () => {
        const xml = build(['title'], { title: '</t:Subject><t:Evil a="1"/>' });
        expect(xml).not.toContain('<t:Evil');
        expect(xml).toContain('&lt;/t:Subject&gt;');
    });

    it('refuses to build a request that changes nothing', () => {
        expect(() => updateMeetingSoap(before(), after(), [])).toThrow();
    });
});

describe('the cancellation request', () => {
    it('is a CancelCalendarItem that is sent, not a quiet delete', () => {
        const xml = cancelMeetingSoap('AAMk1', 'CK1');
        expect(xml).toContain('MessageDisposition="SendAndSaveCopy"');
        expect(xml).toContain('<t:CancelCalendarItem>');
        expect(xml).toContain('<t:ReferenceItemId Id="AAMk1" ChangeKey="CK1"/>');
    });

    it('works without a change key and escapes a hostile id', () => {
        expect(cancelMeetingSoap('AAMk1', undefined)).toContain('<t:ReferenceItemId Id="AAMk1"/>');

        expect(cancelMeetingSoap('"/><t:Evil/>', undefined)).not.toContain('<t:Evil/>');
    });
});

it('does not replace the original body or send updates merely for opening formatting', () => {
    const current = before();
    expect(changedFields(current, after({ agenda: [current.body] }))).toEqual([]);
    const titleOnly = after({ title: 'New title', agenda: [current.body] });
    const fields = changedFields(current, titleOnly);
    expect(fields).toEqual(['title']);
    expect(updateMeetingSoap(current, titleOnly, fields)).not.toContain('item:Body');
    expect(
        changedFields(current, after({ agenda: [{ tag: 'strong', children: [current.body] }] })),
    ).toEqual(['body']);
});

describe('a meeting with a formatted description', () => {
    const agenda: AgendaNode[] = [
        { tag: 'h2', children: ['План'] },
        { tag: 'ul', children: [{ tag: 'li', children: ['Риски ', 'и сроки'] }] },
    ];
    const current = before({ body: 'План\n• Риски и сроки', agenda });
    const text = 'План\nРиски и сроки';

    it('does not rewrite the description when only another field changes', () => {
        const merged: AgendaNode[] = [
            { tag: 'h2', children: ['План'] },
            { tag: 'ul', children: [{ tag: 'li', children: ['Риски и сроки'] }] },
        ];
        expect(changedFields(current, after({ body: text, agenda: merged }))).toEqual([]);
        expect(changedFields(current, after({ title: 'Тема', body: text, agenda }))).toEqual([
            'title',
        ]);
        // Another window can move the meeting without knowing about the formatting.
        expect(changedFields(current, after({ body: current.body }))).toEqual([]);
    });

    it('sends the rest of the formatting together with a change', () => {
        const edited = after({ body: text, agenda: [agenda[0], 'Итог', agenda[1]] });
        expect(changedFields(current, edited)).toEqual(['body']);
        const xml = updateMeetingSoap(current, edited, ['body']);
        expect(xml).toContain('&lt;h2&gt;План&lt;/h2&gt;Итог&lt;ul&gt;&lt;li&gt;');
    });

    it('treats a return to plain text as a change', () => {
        const plain = after({ body: current.body, agenda: [current.body] });
        expect(changedFields(current, plain)).toEqual(['body']);
    });
});
