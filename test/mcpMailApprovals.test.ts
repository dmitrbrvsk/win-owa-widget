import { expect, it, vi } from 'vitest';

import { batch, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

async function readOriginal(replyTo: unknown) {
    const session = await setup();
    Object.assign(session.fake.message, { ReplyTo: replyTo });
    const page = await session.call('list_mail');
    const [row] = page.threads as Array<{ thread_id: string }>;
    const thread = await session.call('get_mail_thread', { thread_id: row.thread_id });
    const [item] = thread.messages as Array<{ message_id: string }>;
    return { ...session, draft: { message_id: item.message_id, body: 'Received' } };
}

it('shows and addresses the same explicit Reply-To mailboxes rather than the From address', async () => {
    const { call, draft, fake, confirm } = await readOriginal([
        { Mailbox: { EmailAddress: 'help@example.test' } },
        { EmailAddress: 'team@example.test' },
    ]);

    const result = await call('prepare_mail', { ...draft, kind: 'reply' });

    expect(result.sent).toBe(true);
    expect(fake.service.mock.calls.at(-1)?.[1]).toMatchObject({
        Body: {
            ItemShape: {
                AdditionalProperties: [
                    { FieldURI: 'ReplyTo' },
                    { FieldURI: 'IsRead' },
                    { FieldURI: 'Flag' },
                    { FieldURI: 'ParentFolderId' },
                ],
            },
        },
    });
    expect(confirm.mock.calls[0][0].detail).toContain('Кому: help@example.test, team@example.test');
    const xml = fake.ewsSend.mock.calls[0][0];
    expect(xml).toContain('<t:ToRecipients>');
    expect(xml).toContain('help@example.test');
    expect(xml).toContain('team@example.test');
    expect(xml).not.toContain('alice@example.test');
});

it('shows the reply target and visible recipients of reply-all, omitting Bcc', async () => {
    const { call, draft, confirm } = await readOriginal([{ EmailAddress: 'support@example.test' }]);

    await call('prepare_mail', { ...draft, kind: 'reply_all' });

    const { detail } = confirm.mock.calls[0][0];
    expect(detail).toContain('Кому: support@example.test');
    expect(detail).toContain('bob@example.test');
    expect(detail).not.toContain('hidden@example.test');
});

it('preserves an explicitly chosen address when replying', async () => {
    const { call, draft, fake, confirm } = await readOriginal([
        { EmailAddress: 'support@example.test' },
    ]);

    await call('prepare_mail', { ...draft, kind: 'reply', to: ['new@example.test'] });

    expect(confirm.mock.calls[0][0].detail).toContain('Кому: new@example.test');
    expect(fake.ewsSend.mock.calls[0][0]).toContain('new@example.test');
    expect(fake.ewsSend.mock.calls[0][0]).not.toContain('support@example.test');
});

it.each(['reply', 'reply_all'])('blocks %s if only part of Reply-To was resolved', async (kind) => {
    const { call, draft, fake, confirm } = await readOriginal([
        { EmailAddress: 'team@example.test' },
        {},
    ]);

    const result = await call('prepare_mail', { ...draft, kind }, true);

    expect(result.error_code).toBe('unavailable');
    expect(confirm).not.toHaveBeenCalled();
    expect(fake.ewsSend).not.toHaveBeenCalled();
});

const outgoing = { kind: 'new', to: ['a@example.test'], subject: 'Hello', body: 'Hi' };
const start = '<m:CreateItemResponseMessage ResponseClass="Success">';
const code = '<m:ResponseCode>NoError</m:ResponseCode>';
const end = '</m:CreateItemResponseMessage>';
const header = '<s:Envelope><s:Header/><s:Body><m:CreateItemResponse><m:ResponseMessages>';
const footer = '</m:ResponseMessages></m:CreateItemResponse></s:Body></s:Envelope>';

it.each([
    start,
    start + end,
    start + code,
    start + code + code + end,
    header + start + code + end,
    header + start + code + end + start + code + end + footer,
    `<m:GetItemResponseMessage ResponseClass="Success">${code}</m:GetItemResponseMessage>`,
    `<s:Fault>${start}${code}${end}</s:Fault>`,
])('does not confirm or retry an ambiguous send %s', async (xml) => {
    const { call, fake } = await setup();
    fake.ewsSend.mockResolvedValueOnce(response(xml));

    const result = await call('prepare_mail', outgoing, true);

    expect(result.error_code).toBe('unavailable');
    expect(result.sent).toBeUndefined();
    expect(fake.ewsSend).toHaveBeenCalledOnce();
});

it('accepts a complete SOAP SendAndSaveCopy response without an ItemId', async () => {
    const { call, fake } = await setup();
    fake.ewsSend.mockResolvedValueOnce(
        response(`${header + start + code}<m:Items/>${end}${footer}`),
    );

    const result = await call('prepare_mail', outgoing);

    expect(result.sent).toBe(true);
    expect(fake.ewsSend).toHaveBeenCalledOnce();
});

it.each([
    ['move_mail', { folder: 'archive' }],
    ['set_mail_flag', { flagged: true }],
    ['set_mail_read', { read: true }],
] as const)('blocks %s if two copies of one node mask a missing node', async (tool, options) => {
    const { fake, confirm, call } = await setup();
    const row = { ...fake.conversation, ItemIds: undefined, MessageCount: undefined };
    fake.service.mockResolvedValueOnce(response({ Body: { Conversations: [row] } }));
    const [thread] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const inbox = { ...fake.message, ParentFolderId: { Id: 'inbox' } };
    const sent = {
        ...fake.message,
        ItemId: { Id: 'sent-copy' },
        ParentFolderId: { Id: 'sentitems' },
    };
    fake.service.mockResolvedValueOnce(
        batch({
            ...fake.success,
            Conversation: {
                TotalConversationNodesCount: 2,
                ConversationNodes: [{ Items: [inbox, sent] }],
            },
        }),
    );

    const result = await call(tool, { thread_ids: [thread.thread_id], ...options }, true);

    expect(result.error_code).toBe('unavailable');
    expect(confirm).not.toHaveBeenCalled();
    expect(fake.service.mock.calls.map(([name]) => name)).toEqual([
        'FindConversation',
        'GetConversationItems',
    ]);
});

it('distinguishes identically named destination folders by path across pages', async () => {
    const { call, confirm, fake } = await setup();
    const folders = ['A', 'B'].flatMap((parent) => [
        {
            FolderId: { Id: `${parent}Reports` },
            ParentFolderId: { Id: parent },
            DisplayName: 'Reports',
        },
        { FolderId: { Id: parent }, DisplayName: parent },
    ]);
    fake.send.mockResolvedValueOnce(response({ Folders: folders }));
    const first = await call('list_mail_folders', { limit: 2 });
    const second = await call('list_mail_folders', { cursor: first.next_cursor });
    const [thread] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    confirm.mockResolvedValue(false);

    for (const page of [first, second]) {
        const [target] = page.folders as Array<{ folder_id: string }>;
        // eslint-disable-next-line no-await-in-loop -- Review each proposed destination separately.
        await call('move_mail', { thread_ids: [thread.thread_id], folder: target.folder_id }, true);
    }

    expect(confirm.mock.calls[0][0].detail).toContain('A / Reports');
    expect(confirm.mock.calls[1][0].detail).toContain('B / Reports');
    expect(fake.service.mock.calls.map(([action]) => action)).not.toContain('MoveItem');
});

it('blocks automatic reply-all when Exchange omits a recipient', async () => {
    const { call, fake, confirm } = await setup();
    Object.assign(fake.message, { RecipientCounts: { ToRecipients: 2 } });
    const [thread] = (await call('list_mail')).threads as Array<{ thread_id: string }>;
    const [item] = (await call('get_mail_thread', { thread_id: thread.thread_id }))
        .messages as Array<{ message_id: string }>;

    const result = await call(
        'prepare_mail',
        { kind: 'reply_all', message_id: item.message_id, body: 'Thanks' },
        true,
    );

    expect(result.error_code).toBe('unavailable');
    expect(confirm).not.toHaveBeenCalled();
    expect(fake.ewsSend).not.toHaveBeenCalled();
});

it('falls back to the sender with an empty Reply-To list', async () => {
    const { call, draft, fake, confirm } = await readOriginal([]);

    await call('prepare_mail', { ...draft, kind: 'reply' });

    expect(confirm.mock.calls[0][0].detail).toContain('Кому: alice@example.test');
    expect(fake.ewsSend.mock.calls[0][0]).toContain(
        '<t:EmailAddress>alice@example.test</t:EmailAddress>',
    );
});

it('warns about unknown delivery when the bridge is lost after approval', async () => {
    const { fake, bridge, call } = await setup();
    fake.ewsSend.mockImplementationOnce(() => {
        bridge.close();
        return Promise.resolve(response(header + start + code + end + footer));
    });

    const result = await call('prepare_mail', outgoing, true);

    expect(result.error_code).toBe('unavailable');
    expect(result.message).toContain('Check Sent Items');
    expect(fake.ewsSend).toHaveBeenCalledOnce();
});

it('starts the Exchange timeout after the last page is approved', async () => {
    const { confirm, call, fake } = await setup();
    const approval = Promise.withResolvers<boolean>();
    const receipt = Promise.withResolvers<ReturnType<typeof response>>();
    confirm.mockReturnValueOnce(approval.promise);
    fake.ewsSend.mockReturnValueOnce(receipt.promise);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
        const send = call('prepare_mail', outgoing);
        await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());

        await vi.advanceTimersByTimeAsync(290_000);
        approval.resolve(true);
        await vi.waitFor(() => expect(fake.ewsSend).toHaveBeenCalledOnce());
        await vi.advanceTimersByTimeAsync(20_000);
        receipt.resolve(response(header + start + code + end + footer));

        await expect(send).resolves.toMatchObject({ sent: true });
        expect(fake.ewsSend).toHaveBeenCalledOnce();
    } finally {
        vi.useRealTimers();
    }
});
