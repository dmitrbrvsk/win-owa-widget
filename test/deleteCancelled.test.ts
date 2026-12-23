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
