import { expect, it, vi } from 'vitest';

import { MailHandles } from '../src/main/mcp/mail-handles';

import { batch, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

it.each([true, false])(
    'resolves a search suggestion for Deleted with a prior folder list = %s',
    async (listFirst) => {
        const { call, fake } = await setup();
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
        if (listFirst) await call('list_mail_folders');
        fake.service.mockResolvedValueOnce(batch(fake.success)).mockResolvedValueOnce(
            response({
                Body: {
                    SearchResults: {
                        Conversations: [],
                        SearchRefiners: [
                            {
                                __type: 'FolderRefinerType:#Exchange',
                                FolderId: 'trash-id',
                                ResultCount: 1,
                            },
                        ],
                    },
                },
            }),
        );
        const search = await call('search_mail', { query: 'x', folder: 'deleteditems' });
        const [suggestion] = search.suggested_filters as Array<{ folder_id: string }>;

        const page = await call('list_mail', { folder: suggestion.folder_id });
        const [row] = page.threads as Array<{ thread_id: string }>;
        await call('get_mail_thread', { thread_id: row.thread_id });

        expect(fake.send).toHaveBeenCalledOnce();
        expect(fake.service.mock.calls.at(-1)?.[1]).not.toHaveProperty('Body.FoldersToIgnore');
    },
);

it('counts skipped rows and uses the raw page boundary for list_mail', async () => {
    const { call, fake } = await setup();
    const rows = [fake.conversation, { InstanceKey: 'private-boundary' }];
    fake.service.mockResolvedValueOnce(
        response({ Body: { Conversations: rows, TotalConversationsInView: 5 } }),
    );

    const page = await call('list_mail', { limit: 2 });
    await call('list_mail', { cursor: page.next_cursor });

    expect(page.threads).toHaveLength(1);
    expect(page.next_cursor).toEqual(expect.any(String));
    expect(JSON.stringify(fake.service.mock.calls[1][1])).toContain('private-boundary');
});

it.each(['missing', 'repeated'])(
    'reports incomplete lists with %s continuation keys',
    async (scenario) => {
        const { call, fake } = await setup();
        const page = (key?: string) =>
            response({
                Body: {
                    Conversations: [{ ...fake.conversation, InstanceKey: key }],
                    IndexedOffset: 1,
                    TotalConversationsInView: 4,
                },
            });
        fake.service
            .mockResolvedValueOnce(page('first'))
            .mockResolvedValueOnce(page(scenario === 'missing' ? undefined : 'first'));
        const first = await call('list_mail', { limit: 1 });

        const next = await call('list_mail', { cursor: first.next_cursor });

        expect(next).toMatchObject({ more_available: true, truncated: true });
        expect(next.next_cursor).toBeUndefined();
    },
);

it('isolates an undated sent message to its own conversation in lists and digests', async () => {
    const { call, fake } = await setup();
    const other = {
        ...fake.conversation,
        ConversationId: { Id: 'other' },
        ConversationTopic: 'Other',
    };
    const inbox = response({ Body: { Conversations: [fake.conversation, other] } });
    const sent = response({ Body: { Conversations: [{ ...other, LastDeliveryTime: undefined }] } });
    fake.service
        .mockResolvedValueOnce(inbox)
        .mockResolvedValueOnce(sent)
        .mockResolvedValueOnce(inbox)
        .mockResolvedValueOnce(inbox)
        .mockResolvedValueOnce(sent);

    const list = await call('list_mail', { only: 'awaiting_reply' });
    const digest = await call('get_mail_digest');

    const expected = [{ subject: fake.conversation.ConversationTopic }];
    expect(list.threads).toMatchObject(expected);
    expect(digest.awaiting_reply).toMatchObject(expected);
});

it('groups notifications by mailbox, folding case and keeping identical names separate', async () => {
    const { call, fake } = await setup();
    const rows = ['billing', 'logs', 'BILLING'].map((domain) => ({
        ...fake.conversation,
        ConversationId: { Id: domain },
        UniqueSenders: ['Notifications'],
        SenderSMTPAddress: `noreply@${domain}.example.test`,
    }));
    fake.service.mockResolvedValueOnce(response({ Body: { Conversations: rows } }));

    const digest = await call('get_mail_digest');

    expect(digest.unread_from_systems).toMatchObject([
        { sender: 'Notifications', email: 'noreply@billing.example.test', unread: 2 },
        { sender: 'Notifications', email: 'noreply@logs.example.test', unread: 1 },
    ]);
});

async function openSearch() {
    const s = await setup();
    const { fake, call } = s;
    fake.service.mockResolvedValueOnce(batch(fake.success)).mockResolvedValueOnce(
        response({
            Body: {
                SearchResults: { Conversations: [fake.conversation], MoreResultsAvailable: true },
            },
        }),
    );
    const first = await call('search_mail', { limit: 1, query: 'news' });
    return { ...s, cursor: first.next_cursor };
}

it('expires used search cursors and keeps the original page size', async () => {
    const { fake, call, cursor } = await openSearch();

    await call('search_mail', { cursor });
    const result = await call('search_mail', { cursor }, true);

    expect(result.error_code).toBe('not_found');
    expect(fake.service.mock.calls.map(([name]) => name)).toEqual([
        'StartSearchSession',
        'ExecuteSearch',
        'ExecuteSearch',
        'EndSearchSession',
    ]);
    expect(fake.service.mock.calls[2][1]).toMatchObject({ Body: { ResultRowCount: 1 } });
});

it('ends an abandoned search when the bridge closes', async () => {
    const { fake, bridge } = await openSearch();

    bridge.close();

    await vi.waitFor(() => expect(fake.service.mock.calls.at(-1)?.[0]).toBe('EndSearchSession'));
    expect(fake.service).toHaveBeenCalledTimes(3);
});

it('does not present a stalled search as complete', async () => {
    const { fake, call } = await setup();
    fake.service.mockResolvedValueOnce(batch(fake.success)).mockResolvedValueOnce(
        response({
            Body: { SearchResults: { Conversations: [], MoreResultsAvailable: true } },
        }),
    );

    const page = await call('search_mail', { query: 'x' });

    expect(page).toMatchObject({ more_available: true, truncated: true, threads: [] });
    expect(page.next_cursor).toBeUndefined();
    expect(fake.service.mock.calls.at(-1)?.[0]).toBe('EndSearchSession');
});

it('reclaims an idle search after five minutes without using the cursor again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
        const { call, fake, cursor } = await openSearch();

        await vi.advanceTimersByTimeAsync(300_001);
        const result = await call('search_mail', { cursor }, true);

        expect(result.error_code).toBe('not_found');
        expect(fake.service.mock.calls.map(([name]) => name)).toEqual([
            'StartSearchSession',
            'ExecuteSearch',
            'EndSearchSession',
        ]);
    } finally {
        vi.useRealTimers();
    }
});

it('releases abandoned searches one by one even when the first cleanup fails', async () => {
    const first = Promise.withResolvers<void>();
    const end = vi
        .fn<(id: string, account?: string) => Promise<void>>()
        .mockResolvedValue(undefined)
        .mockReturnValueOnce(first.promise);
    const handles = new MailHandles(end);
    for (const sessionId of ['first', 'second', 'third', 'last']) {
        handles.put('account', 'search', {
            sessionId,
            query: { text: 'news', from: [] },
            limit: 1,
            offset: 1,
        });
    }

    handles.close();
    await Promise.resolve();
    const started = end.mock.calls.length;
    first.reject(new Error('Search session already closed'));

    await vi.waitFor(() => expect(end).toHaveBeenCalledTimes(4));
    expect(started).toBe(1);
    expect(end.mock.calls).toEqual([
        ['first', 'account'],
        ['second', 'account'],
        ['third', 'account'],
        ['last', 'account'],
    ]);
});
