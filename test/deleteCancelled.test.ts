import { expect, it } from 'vitest';

import { connect, reply } from './owaFixture';

const info = (cancelled: boolean, key = 'key') =>
    reply(
        `<Envelope><Body><GetItemResponse><ResponseMessages><GetItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode><Items><CalendarItem><ItemId Id="id" ChangeKey="${key}"/><CalendarItemType>Single</CalendarItemType><IsCancelled>${cancelled}</IsCancelled></CalendarItem></Items></GetItemResponseMessage></ResponseMessages></GetItemResponse></Body></Envelope>`,
    );
it('moves a verified cancellation to Deleted Items without notifying anyone', async () => {
    const { client, requests } = connect([
        reply(),
        info(true),
        reply(
            '<DeleteItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode></DeleteItemResponseMessage>',
        ),
    ]);
    await client.deleteCancelled('id', 'key');
    expect(requests()[1].body).toContain('calendar:IsCancelled');
    expect(requests()[2].body).toContain('DeleteType="MoveToDeletedItems"');
    expect(requests()[2].body).toContain('SendMeetingCancellations="SendToNone"');
    expect(requests()[2].body).toContain('Id="id" ChangeKey="key"');
});
it.each([info(false), info(true, 'later'), reply('<Error/>')])(
    'refuses deletion without current matching proof of cancellation',
    async (response) => {
        const { client, requests } = connect([reply(), response]);
        await expect(client.deleteCancelled('id', 'key')).rejects.toThrow();
        expect(requests()).toHaveLength(2);
    },
);
it('requires a complete success code for the move', async () => {
    const { client } = connect([
        reply(),
        info(true),
        reply('<DeleteItemResponseMessage ResponseClass="Success"/>'),
    ]);
    await expect(client.deleteCancelled('id', 'key')).rejects.toThrow();
});

it.each([
    '<GetItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode></GetItemResponseMessage>',
    '<DeleteItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode>',
    '<DeleteItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode><ResponseCode>ErrorAccessDenied</ResponseCode></DeleteItemResponseMessage>',
    '<Envelope><Body><DeleteItemResponse><ResponseMessages><DeleteItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode></DeleteItemResponseMessage></ResponseMessages>',
])('refuses an ambiguous or incomplete delete result %#', async (xml) => {
    const { client } = connect([reply(), info(true), reply(xml)]);
    await expect(client.deleteCancelled('id', 'key')).rejects.toThrow();
});
it('accepts a complete namespaced DeleteItem confirmation', async () => {
    const { client } = connect([
        reply(),
        info(true),
        reply(
            '<s:Envelope><s:Body><m:DeleteItemResponse><m:ResponseMessages><m:DeleteItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode></m:DeleteItemResponseMessage></m:ResponseMessages></m:DeleteItemResponse></s:Body></s:Envelope>',
        ),
    ]);
    await expect(client.deleteCancelled('id', 'key')).resolves.toBeUndefined();
});

it('keeps the original calendar item request version and escapes item identifiers', async () => {
    const { client, requests } = connect([reply(), reply('<Error/>')]);
    await expect(client.deleteCancelled('a&b', 'key')).rejects.toThrow();
    expect(requests()[1].body).toContain('Version="Exchange2010_SP2"');
    expect(requests()[1].body).toContain('Id="a&amp;b"');
});

it('removes the current version of a cancelled occurrence when no version is required', async () => {
    const removed = reply(
        '<DeleteItemResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode></DeleteItemResponseMessage>',
    );
    const { client, requests } = connect([reply(), info(true, 'later'), removed]);
    await client.deleteCancelled('id', undefined);
    expect(requests()[2].body).toContain('Id="id" ChangeKey="later"');
    const restored = connect([reply(), info(false, 'later')]);
    await expect(restored.client.deleteCancelled('id', undefined)).rejects.toThrow();
    expect(restored.requests()).toHaveLength(2);
});
