import { expect, it, vi } from 'vitest';

import { batch, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

it('stops a pending send when the SDK cancels just that request', async () => {
    const { sdk, fake, confirm, handle, call } = await setup();
    const prompt = Promise.withResolvers<boolean>();
    confirm.mockReturnValueOnce(prompt.promise);
    void sdk.exchange('tools/call', {
        name: 'prepare_mail',
        arguments: { kind: 'new', to: ['a@example.test'], subject: 'Hi', body: 'Hello' },
    });
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    const request = handle.mock.calls[0][2];

    sdk.cancelLatest();
    try {
        await vi.waitFor(() => expect(() => request.assertActive()).toThrow());
    } finally {
        prompt.resolve(true);
    }

    await vi.waitFor(() => expect(handle.mock.settledResults[0].type).toBe('rejected'));
    expect(fake.ewsSend).not.toHaveBeenCalled();
    expect((await call('list_mail')).threads).toHaveLength(1);
});

async function missingIds(folder: string, search = false) {
    const { call, fake, confirm } = await setup();
    const conversations = [{ ...fake.conversation, ItemIds: undefined, MessageCount: 1 }];
    if (search) {
        fake.service
            .mockResolvedValueOnce(batch(fake.success))
            .mockResolvedValueOnce(
                response({ Body: { SearchResults: { Conversations: conversations } } }),
            );
    } else {
        fake.service.mockResolvedValueOnce(response({ Body: { Conversations: conversations } }));
    }
    const page = await call(search ? 'search_mail' : 'list_mail', { folder });
    const [row] = page.threads as Array<{ thread_id: string }>;
    const thread = (parent?: string) => {
        const inbound = { ...fake.message, ParentFolderId: parent && { Id: parent } };
        const sent = {
            ...fake.message,
            ParentFolderId: { Id: 'sentitems' },
            ItemId: { Id: 'sent-copy' },
        };
        fake.service.mockResolvedValueOnce(
            batch({
                ...fake.success,
                Conversation: {
                    ConversationNodes: [{ Items: [inbound] }, { Items: [sent] }],
                    TotalConversationNodesCount: 2,
                },
            }),
        );
    };
    return { fake, confirm, call, thread, ids: { thread_ids: [row.thread_id] } };
}

it('moves only the inbox copy when the conversation also contains sent mail', async () => {
    const { fake, call, thread, ids, confirm } = await missingIds('inbox');
    thread('private-root');

    const result = await call('move_mail', { ...ids, folder: 'archive' });

    expect(result).toMatchObject({ moved: 1, failed: 0 });
    expect(confirm.mock.calls[0][0].detail).toContain('Писем: 1');
    expect(fake.service.mock.calls.at(-1)?.[1]).toMatchObject({
        Body: { ItemIds: [{ Id: fake.item.Id }] },
    });
});

it('scopes updates to the folder selected in a search', async () => {
    const { fake, call, thread, ids } = await missingIds('archive', true);
    thread('archive');

    await call('set_mail_flag', { ...ids, flagged: true });

    expect(fake.service.mock.calls.at(-1)?.[1]).toMatchObject({
        Body: { ItemChanges: [{ ItemId: { Id: fake.item.Id } }] },
    });
});

it('refuses to guess the owner folder of a message before asking for confirmation', async () => {
    const { fake, call, thread, ids, confirm } = await missingIds('inbox');
    thread();

    const result = await call('set_mail_read', { ...ids, read: true }, true);

    expect(result.error_code).toBe('unavailable');
    expect(confirm).not.toHaveBeenCalled();
    expect(fake.service.mock.calls.map(([name]) => name)).not.toContain('UpdateItem');
});

it.each(['alias', 'handle'])(
    'does not exclude explicitly selected deleted mail by %s',
    async (kind) => {
        const { fake, call } = await setup();
        fake.send.mockResolvedValueOnce(
            response({
                Folders: [
                    {
                        FolderId: { Id: 'trash-id' },
                        DistinguishedFolderId: 'deleteditems',
                        DisplayName: 'Trash',
                    },
                ],
            }),
        );
        const folders = (await call('list_mail_folders')).folders as Array<{ folder_id: string }>;
        const page = await call('list_mail', {
            folder: kind === 'alias' ? 'deleted' : folders[0].folder_id,
        });
        const [row] = page.threads as Array<{ thread_id: string }>;

        await call('get_mail_thread', { thread_id: row.thread_id });

        expect(fake.service.mock.calls.at(-1)?.[1]).not.toHaveProperty('Body.FoldersToIgnore');
    },
);

it('limits individual messages after expanding and sorting conversation nodes', async () => {
    const { call, fake } = await setup();
    const page = await call('list_mail');
    const [row] = page.threads as Array<{ thread_id: string }>;
    const old = {
        ...fake.message,
        ItemId: { Id: 'copy' },
        Subject: 'older',
        DateTimeReceived: '2000-01-01T00:00:00Z',
    };
    fake.service.mockResolvedValueOnce(
        batch({
            ...fake.success,
            Conversation: {
                ConversationNodes: [{ Items: [old, fake.message] }],
                TotalConversationNodesCount: 1,
            },
        }),
    );

    const thread = await call('get_mail_thread', { thread_id: row.thread_id, max_messages: 1 });

    expect(thread).toMatchObject({
        total_messages: 2,
        truncated: true,
        messages: [{ subject: fake.message.Subject }],
    });
    expect(fake.service.mock.calls.at(-1)?.[1]).toMatchObject({
        Body: { FoldersToIgnore: [{ Id: 'deleteditems' }] },
    });
});
