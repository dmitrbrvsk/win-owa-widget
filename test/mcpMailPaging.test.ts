import { expect, it } from 'vitest';

import { batch, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

interface Folder {
    name: string;
    parent_id?: string;
    folder_id: string;
}

it('keeps archive, unread and local filters when only the list cursor is supplied', async () => {
    const { call, fake } = await setup();
    const archived = { ...fake.conversation, LastDeliveryTime: '2026-03-01T12:15:00Z' };
    const old = { ...archived, LastDeliveryTime: '2026-01-01T00:00:00Z' };
    const robot = { ...archived, SenderSMTPAddress: 'noreply@example.test' };
    fake.service
        .mockResolvedValueOnce(
            response({
                Body: { Conversations: [archived], IndexedOffset: 1, TotalConversationsInView: 3 },
            }),
        )
        .mockResolvedValueOnce(response({ Body: { Conversations: [old, robot] } }));
    const first = await call('list_mail', {
        folder: 'archive',
        unread_only: true,
        only: 'people',
        since: '2026-02-01',
        limit: 2,
    });

    const next = await call('list_mail', { cursor: first.next_cursor });

    expect(next.threads).toEqual([]);
    expect(fake.service.mock.calls[1][1]).toMatchObject({
        Body: {
            ParentFolderId: { BaseFolderId: { Id: 'archive' } },
            ViewFilter: 'Unread',
            Paging: { MaxEntriesReturned: 2 },
        },
    });
    for (const override of [{ folder: 'inbox' }, { unread_only: false }]) {
        // eslint-disable-next-line no-await-in-loop -- Send one stdio request at a time.
        const denied = await call('list_mail', { cursor: first.next_cursor, ...override }, true);
        expect(denied.error_code).toBe('invalid_argument');
    }
    expect(fake.service).toHaveBeenCalledTimes(2);
});

it('pages 1500 folders over the real bridge with stable parent ids and one snapshot', async () => {
    const { call, fake } = await setup();
    const folders = Array.from({ length: 1500 }, (_, i) => ({
        FolderId: { Id: `private-id${String(i)}` },
        DisplayName: `Общий архив проектов и договоров за 2018 год / отдел разработки / ${String(i)}`,
        ParentFolderId: i ? { Id: 'private-id0' } : undefined,
        UnreadCount: 5,
        TotalCount: 50,
    }));
    fake.send.mockResolvedValueOnce(response({ Folders: folders }));
    const first = await call('list_mail_folders', { limit: 100 });
    const rows = first.folders as Folder[];
    let cursor = first.next_cursor;

    for (let n = 1; n < 15 && cursor; n++) {
        // eslint-disable-next-line no-await-in-loop -- The next page depends on the previous cursor.
        const next = await call('list_mail_folders', { cursor });
        rows.push(...(next.folders as Folder[]));
        cursor = next.next_cursor;
    }

    expect(cursor).toBeUndefined();
    expect(rows.map((f) => f.name)).toEqual(folders.map((f) => f.DisplayName));
    expect(new Set(rows.map((f) => f.folder_id)).size).toBe(1500);
    expect(rows.slice(1).every((f) => f.parent_id === rows[0].folder_id)).toBe(true);
    expect(fake.send).toHaveBeenCalledOnce();
    await call('list_mail', { folder: rows.at(-1)?.folder_id });
    expect(fake.service.mock.calls[0][1]).toMatchObject({
        Body: { ParentFolderId: { BaseFolderId: { Id: 'private-id1499' } } },
    });
});

it('keeps a parent referenced before its page and rejects foreign folder cursors', async () => {
    const { call, fake } = await setup();
    fake.send.mockResolvedValueOnce(response({ Folders: fake.folders.toReversed() }));
    const first = await call('list_mail_folders', { limit: 1 });
    const cursor = first.next_cursor;

    const other = await call('list_mail_folders', { cursor, account_id: 'other' }, true);
    const wrongKind = await call('list_mail', { cursor }, true);
    const second = await call('list_mail_folders', { cursor });

    expect(other.error_code).toBe('not_found');
    expect(wrongKind.error_code).toBe('not_found');
    expect((first.folders as Folder[])[0].parent_id).toBe(
        (second.folders as Folder[])[0].folder_id,
    );
    expect(second.next_cursor).toBeUndefined();
});

it.each([false, true])(
    'advances over invalid search rows even if all are skipped (%s)',
    async (allInvalid) => {
        const { call, fake } = await setup();
        const rows = [{}, allInvalid ? {} : fake.conversation];
        fake.service.mockResolvedValueOnce(batch(fake.success)).mockResolvedValueOnce(
            response({
                Body: { SearchResults: { Conversations: rows, MoreResultsAvailable: true } },
            }),
        );
        const first = await call('search_mail', { query: 'x', limit: 2 });

        const second = await call('search_mail', { cursor: first.next_cursor });

        expect(first.next_cursor).toEqual(expect.any(String));
        expect(second.more_available).toBe(false);
        expect(fake.service.mock.calls[2][1]).toMatchObject({ Body: { ResultRowOffset: 2 } });
        expect(fake.service.mock.calls.map(([name]) => name)).toEqual([
            'StartSearchSession',
            'ExecuteSearch',
            'ExecuteSearch',
            'EndSearchSession',
        ]);
    },
);

it('ends an open search when the sent mail filter fails before returning a cursor', async () => {
    const { fake, sdk } = await setup();
    fake.service
        .mockResolvedValueOnce(batch(fake.success))
        .mockResolvedValueOnce(
            response({
                Body: {
                    SearchResults: {
                        Conversations: [fake.conversation],
                        MoreResultsAvailable: true,
                    },
                },
            }),
        )
        .mockRejectedValueOnce(new Error('offline'));

    const result = await sdk.exchange('tools/call', {
        name: 'search_mail',
        arguments: { query: 'x', only: 'awaiting_reply' },
    });

    expect(result.result).toMatchObject({ isError: true });
    expect(fake.service.mock.calls.map(([name]) => name)).toEqual([
        'StartSearchSession',
        'ExecuteSearch',
        'FindConversation',
        'EndSearchSession',
    ]);
    const start = fake.service.mock.calls[0][1] as { Body: { SearchSessionId: string } };
    expect(fake.service.mock.calls[3][1]).toMatchObject({
        Body: { SearchSessionId: start.Body.SearchSessionId },
    });
});

it('rejects an expired folder snapshot without silently restarting at a different page', async () => {
    const { call, fake } = await setup();
    const first = await call('list_mail_folders', { limit: 1 });
    for (let i = 0; i < 4; i++) {
        // eslint-disable-next-line no-await-in-loop -- Replace the four retained snapshots in sequence.
        await call('list_mail_folders', { limit: 1 });
    }

    const result = await call('list_mail_folders', { cursor: first.next_cursor }, true);

    expect(result.error_code).toBe('not_found');
    expect(fake.send).toHaveBeenCalledTimes(5);
});
