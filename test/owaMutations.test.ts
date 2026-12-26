import { expect, it } from 'vitest';

import { parseAvailabilityResponse } from '../src/main/owa/availability';
import { changedFields, createMeetingSoap, updateMeetingSoap } from '../src/main/owa/ews-meeting';

import { connect, reply } from './owaFixture';

const before = {
    title: 'Review',
    id: 'id',
    changeKey: 'key',
    start: '2027-01-11T09:00:00Z',
    end: '2027-01-11T10:00:00Z',
    location: 'A',
    body: 'Agenda',
    requiredAttendees: [],
    optionalAttendees: ['guest@example.org'],
    recurrence: { kind: 'none' } as const,
};
const after = {
    ...before,
    location: 'Room & Office',
    isAllDay: true,
    isPrivate: true,
    showAs: 'free' as const,
    optionalAttendees: [],
};
const success =
    '<ResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode></ResponseMessage>';
const reject = (code: string) =>
    `<ResponseMessage ResponseClass="Error"><ResponseCode>${code}</ResponseCode></ResponseMessage>`;
it('updates a meeting with the changed flags and clears removed optional attendees', async () => {
    // Arrange
    const { client, requests } = connect([reply(), reply(success)]);
    const fields = changedFields(before, after);

    // Act
    await client.updateMeeting(before, after, fields);
    const xml = updateMeetingSoap(before, after, fields, 'UTC');

    // Assert
    expect(requests()).toHaveLength(2);
    expect(fields).toEqual(['isAllDay', 'showAs', 'isPrivate', 'location', 'optionalAttendees']);
    for (const fragment of [
        'Room &amp; Office',
        '>Free<',
        '>Private<',
        '>true<',
        '<t:OptionalAttendees/>',
    ])
        expect(xml).toContain(fragment);
});

it('sends explicit normal sensitivity and defaults the busy status on a reverse edit', () => {
    // Arrange
    const normal = { ...before, isPrivate: false };

    // Act
    const create = createMeetingSoap(normal, 'UTC');
    const update = updateMeetingSoap(after, normal, changedFields(after, normal), 'UTC');

    // Assert
    expect(create).toContain('>Normal<');
    expect(update).toContain('>Normal<');
    expect(update).toContain('>Busy<');
    expect(update).toContain('guest@example.org');
});

it.each([
    ['update', reject('ErrorStaleObject'), 'изменил'],
    ['update', '<html/>', 'неожиданный'],
    ['cancel', reject('ErrorNewFailure'), 'ErrorNewFailure'],
    ['cancel', '<Fault/>', 'не изменил'],
] as const)('does not repeat %s after %s', async (action, xml, message) => {
    // Arrange
    const { client, requests } = connect([reply(), reply(xml), reply(success)]);

    // Act
    const result =
        action === 'update'
            ? client.updateMeeting(before, after, changedFields(before, after))
            : client.cancelMeeting(before.id, before.changeKey);

    // Assert
    await expect(result).rejects.toThrow(message);
    expect(requests()).toHaveLength(2);
});

it('verifies a single occurrence before submitting an update', async () => {
    // Arrange
    const xml =
        '<Envelope><Body><GetItemResponse><ResponseMessages><GetItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode><Items><CalendarItem><ItemId Id="id" ChangeKey="ck"/><CalendarItemType>Exception</CalendarItemType></CalendarItem></Items></GetItemResponseMessage></ResponseMessages></GetItemResponse></Body></Envelope>';
    const { client } = connect([reply(), reply(xml)]);

    // Act
    const result = await client.verifyCalendarItem('id');

    // Assert
    expect(result).toEqual({ occurrence: true, changeKey: 'ck' });
});

it('reuses the discovered folder across calendar requests', async () => {
    // Arrange
    const folder = reply('{"FolderId":{"Id":"folder"},"IsDefaultCalendar":true}');
    const empty = reply('{"Body":{"Items":[]}}');
    const { client, requests } = connect([reply(), folder, empty, empty]);
    const read = () => client.fetchCalendarView(new Date(before.start), new Date(before.end));

    // Act
    await read();
    const events = await read();

    // Assert
    expect(events).toEqual([]);
    expect(requests().filter((req) => req.headers?.Action === 'GetCalendarFolders')).toHaveLength(
        1,
    );
});

it('switches to the distinguished folder after a server-side abstract class error', async () => {
    // Arrange
    const { client, requests } = connect([
        reply(),
        reply('{"FolderId":{"Id":"folder"}}'),
        reply('Cannot create an abstract class', 500),
        reply('{"Body":{"Items":[]}}'),
    ]);

    // Act
    const events = await client.fetchCalendarView(new Date(before.start), new Date(before.end));
    const calls = requests().filter((req) => req.headers?.Action === 'GetCalendarView');

    // Assert
    expect(events).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(decodeURIComponent(calls[0].headers?.['X-OWA-UrlPostData'] ?? '')).toContain('folder');
    expect(decodeURIComponent(calls[1].headers?.['X-OWA-UrlPostData'] ?? '')).not.toContain(
        '"folder"',
    );
});

it('reports a failed integrated sign-in', async () => {
    // Arrange
    const { client } = connect([reply('', 401)]);

    // Act
    const login = client.authenticate();

    // Assert
    await expect(login).rejects.toThrow('Windows');
});

it.each(['', ' ResponseClass=Success', ' ResponseClass="incomplete'])(
    'keeps free/busy data with irregular response attributes %s',
    (attrs) => {
        // Arrange
        const xml = `<!DOCTYPE root><FreeBusyResponse><ResponseMessage${
            attrs
        }/><MergedFreeBusy>02</MergedFreeBusy>   </FreeBusyResponse><!unfinished`;

        // Act
        const result = parseAvailabilityResponse(xml, ['a@example.org'], 0, 0);

        // Assert
        expect(result.people[0].digits).toBe('02');
    },
);

it('decodes supported XML entities and keeps invalid character references as text', () => {
    // Arrange
    const xml = `<FreeBusyResponse><MergedFreeBusy>2</MergedFreeBusy><CalendarEvent><StartTime>${
        before.start
    }</StartTime><EndTime>${
        before.end
    }</EndTime><BusyType>Busy</BusyType><CalendarEventDetails><Subject>&quot;A&apos; &#xD800; &#1114112;</Subject></CalendarEventDetails></CalendarEvent></FreeBusyResponse>`;

    // Act
    const result = parseAvailabilityResponse(
        `<x ${'x'.repeat(20_000)}>${xml}`,
        ['a@example.org'],
        Date.parse(before.start),
        Date.parse(before.end),
    );

    // Assert
    expect(result.people[0].events?.[0].subject).toBe('"A\' &#xD800; &#1114112;');
});
