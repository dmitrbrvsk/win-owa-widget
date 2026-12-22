import { expect, it } from 'vitest';

import { response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

async function openOriginal(patch: Record<string, unknown> = {}) {
    const session = await setup();
    const [row] = (await session.call('list_mail')).threads as Array<{ thread_id: string }>;
    const thread = await session.call('get_mail_thread', { thread_id: row.thread_id });
    const [message] = thread.messages as Array<{ message_id: string }>;
    Object.assign(session.fake.message, patch);
    return { ...session, draft: { message_id: message.message_id, body: 'Thanks' } };
}
const people = (count: number) =>
    ['me', ...Array.from({ length: count - 1 }, (_, index) => `user${index}`)].map((name) => ({
        EmailAddress: `${name}@example.test`,
    }));

it('sends reply-all with explicit addresses to nobody else', async () => {
    const { call, confirm, draft, fake } = await openOriginal();

    await call('prepare_mail', { ...draft, kind: 'reply_all', to: ['only@example.test'] });

    const { detail } = confirm.mock.calls[0][0];
    const [soap] = fake.ewsSend.mock.calls[0];
    expect(detail).toContain('Кому: only@example.test');
    expect(detail).not.toContain('bob@example.test');
    expect(soap).toContain('<t:ReplyToItem>');
    expect(soap).not.toContain('ReplyAllToItem');
});

it('answers everyone when the original has more than 20 recipients', async () => {
    const { call, confirm, draft, fake } = await openOriginal({
        ToRecipients: people(60),
        RecipientCounts: { ToRecipients: 60 },
    });

    await call('prepare_mail', { ...draft, kind: 'reply_all' });

    const shown = confirm.mock.calls.map(([dialog]) => dialog.detail).join('');
    expect(shown).toContain('user58@example.test');
    expect(fake.ewsSend.mock.calls[0][0]).toContain('<t:ReplyAllToItem>');
    const request = fake.service.mock.calls.find(([action]) => action === 'GetItem');
    expect(request?.[1]).toMatchObject({
        Body: { ItemShape: { MaximumRecipientsToReturn: 101 } },
    });
});

it('still refuses an automatic reply-all to more than 100 people', async () => {
    const { call, confirm, draft } = await openOriginal({
        ToRecipients: people(101),
        RecipientCounts: { ToRecipients: 130 },
    });

    const result = await call('prepare_mail', { ...draft, kind: 'reply_all' }, true);

    expect(result.error_code).toBe('unavailable');
    expect(confirm).not.toHaveBeenCalled();
});

it('reports the inbox as the default search scope and can search every folder', async () => {
    const { call, fake } = await setup();

    const inbox = await call('search_mail', { query: 'план' });
    const all = await call('search_mail', { query: 'план', folder: 'all' });

    const scopes = fake.service.mock.calls
        .filter(([action]) => action === 'ExecuteSearch')
        .map(([, payload]) => JSON.stringify(payload));
    expect(inbox.searched_folder).toBe('inbox');
    expect(all.searched_folder).toBe('all');
    expect(scopes[0]).toContain('"Id":"inbox"');
    expect(scopes[1]).toContain('"DistinguishedFolderId:#Exchange","Id":"msgfolderroot"');
});

it('keeps the whole-mailbox scope across pages and opens deleted hits', async () => {
    const { call, fake } = await setup();
    const page = () =>
        response({
            Body: {
                SearchResults: {
                    Conversations: [fake.conversation],
                    MoreResultsAvailable: true,
                },
            },
        });
    fake.service.mockResolvedValueOnce(response({ Body: {} })).mockResolvedValueOnce(page());
    const first = await call('search_mail', { query: 'план', folder: 'all' });
    const second = await call('search_mail', { cursor: first.next_cursor });
    const [row] = second.threads as Array<{ thread_id: string }>;

    await call('get_mail_thread', { thread_id: row.thread_id });

    expect(second.searched_folder).toBe('all');
    const payload = JSON.stringify(fake.service.mock.calls.at(-1));
    expect(payload).toContain('GetConversationItems');
    expect(payload).not.toContain('FoldersToIgnore');
});

it('accepts all only as a search scope', async () => {
    const { call, confirm } = await setup();
    const [row] = (await call('list_mail')).threads as Array<{ thread_id: string }>;

    const listed = await call('list_mail', { folder: 'all' }, true);
    const moved = await call('move_mail', { thread_ids: [row.thread_id], folder: 'all' }, true);

    expect(listed.error_code).toBe('not_found');
    expect(moved.error_code).toBe('not_found');
    expect(confirm).not.toHaveBeenCalled();
});
