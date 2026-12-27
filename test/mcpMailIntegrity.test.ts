import { expect, it, vi } from 'vitest';

import { type CalendarAccounts } from '../src/main/calendar-accounts';
import { type CalendarService } from '../src/main/calendar-service';
import { createMailToolbox } from '../src/main/mcp/mail-tools-factory';
import { htmlToText } from '../src/shared/html-text';

import { context } from './mcpMailEnv';
import { batch, response } from './mcpMailExchange';
import { setup } from './mcpMailSession';

type Session = Awaited<ReturnType<typeof setup>>;
async function firstThread({ call }: Session) {
    const page = await call('list_mail');
    const [row] = page.threads as Array<{ thread_id: string }>;
    return { thread_id: row.thread_id };
}
async function open(s: Session) {
    const thread = await firstThread(s);
    const { messages } = await s.call('get_mail_thread', thread);
    return messages as Array<{
        message_id: string;
        recipients_truncated: boolean;
        text_truncated: boolean;
    }>;
}
function nodes({ fake }: Session, items: unknown[], extra: Record<string, unknown> = {}) {
    fake.service.mockResolvedValueOnce(
        batch({
            ...fake.success,
            Conversation: {
                ConversationNodes: items.map((item) => ({ Items: [item] })),
                TotalConversationNodesCount: items.length,
                ...extra,
            },
        }),
    );
}

it.each(['ToRecipients', 'CcRecipients'])(
    'blocks automatic reply-all when %s silently loses an entry',
    async (field) => {
        const s = await setup();
        Object.assign(s.fake.message, {
            [field]: [{ EmailAddress: 'team@example.test' }, { Mailbox: {} }],
        });
        const [original] = await open(s);

        const result = await s.call(
            'prepare_mail',
            { kind: 'reply_all', message_id: original.message_id, body: 'Thanks' },
            true,
        );

        expect(original.recipients_truncated).toBe(true);
        expect(result.error_code).toBe('unavailable');
        expect(s.confirm).not.toHaveBeenCalled();
        expect(s.fake.ewsSend).not.toHaveBeenCalled();
    },
);

it('counts distinct original addresses, the sender and extra Cc together', async () => {
    const s = await setup();
    s.fake.message.CcRecipients = Array.from({ length: 98 }, (_, i) => ({
        EmailAddress: `user${String(i)}@example.test`,
    }));
    const [source] = await open(s);
    const args = { kind: 'reply_all', message_id: source.message_id, body: 'Thanks' };

    const refused = await s.call(
        'prepare_mail',
        { ...args, cc: ['extra@example.test', 'another@example.test'] },
        true,
    );
    const accepted = await s.call('prepare_mail', { ...args, cc: ['USER1@example.test'] });

    expect(refused.error_code).toBe('invalid_argument');
    expect(accepted.sent).toBe(true);
    expect(s.confirm.mock.calls.filter(([page]) => page.buttons?.[1] === 'Отправить')).toHaveLength(
        1,
    );
    expect(s.fake.ewsSend).toHaveBeenCalledOnce();
});

it('shows login and server for accounts with the same display name', async () => {
    const ctx = context();
    ctx.view.allowedAccounts = new Set(['a', 'b']);
    const createCalendar = (id: string) => ({
        accountRevision: 1,
        settings: {
            account: {
                username: `${id}@example.test`,
                serverUrl: `https://${id}.example.test`,
            },
        },
    });
    const calendars = new Map(['a', 'b'].map((id) => [id, createCalendar(id)]));
    const accounts = {
        has: (id: string) => calendars.has(id),
        calendar: (id: string) => calendars.get(id),
        summaries: () => ['a', 'b'].map((id) => ({ id, label: 'Work' })),
    };
    const confirm = vi.fn<(dialog: Electron.MessageBoxOptions) => Promise<boolean>>(
        async () => false,
    );
    const tools = createMailToolbox({
        service: calendars.get('a') as CalendarService,
        accounts: accounts as unknown as CalendarAccounts,
        confirm,
        english: () => true,
    });

    for (const id of ['a', 'b']) {
        const input = {
            kind: 'new',
            account_id: id,
            to: ['user@example.test'],
            subject: 'Plan',
            body: 'Hello',
        };
        // eslint-disable-next-line no-await-in-loop -- The same dialog is displayed once per account.
        await expect(tools.handle('prepare_mail', input, ctx)).rejects.toMatchObject({
            code: 'cancelled',
        });
    }

    expect(confirm.mock.calls[0][0].message).toContain('a@example.test');
    expect(confirm.mock.calls[1][0].message).toContain('b@example.test');
    expect(confirm.mock.calls[1][0].message).toContain('https://b.example.test');
});

it('distinguishes forwarded messages with identical subjects and senders', async () => {
    const s = await setup();
    const thread = await firstThread(s);
    const second = {
        ...s.fake.message,
        ItemId: { Id: 'second' },
        Attachments: [],
        DateTimeReceived: '2025-01-02T03:04:05Z',
        Body: { BodyType: 'Text', Value: 'Budget summary' },
    };
    nodes(s, [s.fake.message, second]);
    const { messages } = await s.call('get_mail_thread', thread);
    s.fake.service
        .mockResolvedValueOnce(batch({ ...s.fake.success, Items: [s.fake.message] }))
        .mockResolvedValueOnce(batch({ ...s.fake.success, Items: [second] }));
    s.confirm.mockResolvedValue(false);

    for (const message of messages as Array<{ message_id: string }>) {
        // eslint-disable-next-line no-await-in-loop -- Review each proposed forward separately.
        await s.call(
            'prepare_mail',
            {
                kind: 'forward',
                to: ['user@example.test'],
                message_id: message.message_id,
                body: 'See below',
            },
            true,
        );
    }

    const pages = s.confirm.mock.calls.map(([page]) => page.detail);
    expect(pages).toContainEqual(expect.stringContaining('отчёт.csv'));
    expect(pages).toContainEqual(expect.stringContaining('Budget summary'));
    expect(pages).toContainEqual(expect.stringContaining('2025-01-02T03:04:05'));
    expect(s.fake.ewsSend).not.toHaveBeenCalled();
});

it.each(['missing id', 'missing folder', 'foreign conversation', 'foreign message'])(
    'refuses to move a thread with %s',
    async (problem) => {
        const s = await setup();
        const { fake } = s;
        Object.assign(fake.conversation, {
            MessageCount: undefined,
            ItemIds: problem === 'missing id' ? [fake.item, {}] : undefined,
        });
        const thread = await firstThread(s);
        const inbound = { ...fake.message, ParentFolderId: { Id: 'inbox' } };
        const foreign = { ConversationId: { Id: 'other' } };
        if (problem === 'missing folder')
            nodes(s, [inbound, { ...fake.message, ItemId: { Id: 'missing' } }]);
        if (problem === 'foreign conversation') nodes(s, [inbound], foreign);
        if (problem === 'foreign message') nodes(s, [{ ...inbound, ...foreign }]);

        await s.call('move_mail', { thread_ids: [thread.thread_id], folder: 'archive' }, true);

        expect(s.confirm).not.toHaveBeenCalled();
        expect(fake.service.mock.calls.map(([method]) => method)).not.toContain('MoveItem');
    },
);

it.each(['ItemId', 'ConversationId'])(
    'does not present a different %s from GetItem',
    async (field) => {
        const s = await setup();
        const [item] = await open(s);
        s.fake.service.mockResolvedValueOnce(
            batch({ ...s.fake.success, Items: [{ ...s.fake.message, [field]: { Id: 'wrong' } }] }),
        );

        await s.call('get_mail_message', { message_id: item.message_id }, true);

        expect(s.fake.service.mock.calls.at(-1)?.[0]).toBe('GetItem');
    },
);

it('distinguishes absent body from empty body when preview has text', async () => {
    const s = await setup();
    const thread = await firstThread(s);
    nodes(s, [{ ...s.fake.message, Body: undefined, Preview: 'More text' }]);

    const result = await s.call('get_mail_thread', thread);

    expect(result.messages).toMatchObject([{ text: '', text_truncated: true }]);
});

it('does not count bare ids as successful changes', async () => {
    const s = await setup();
    const thread = await firstThread(s);
    const ids = { thread_ids: [thread.thread_id] };
    const incomplete = batch({ Items: [{ ItemId: s.fake.item }] });
    s.fake.service.mockResolvedValue(incomplete);

    const mark = await s.call('set_mail_read', { ...ids, read: true });
    const moved = await s.call('move_mail', { ...ids, folder: 'archive' });

    expect(mark).toMatchObject({ updated: 0, requested: 1 });
    expect(moved).toMatchObject({ moved: 0, failed: 1 });
});

it.each(['"', "'"])('keeps > in a %s quoted attribute out of message text', (quote) => {
    const link = `<a title=${quote}price > 5${quote} href="https://example.test/hidden">report</a>`;

    const text = htmlToText(`<p>See ${link}</p>`);

    expect(text).toBe('See report');
});

it('surfaces a continuation on a short initial page without IndexedOffset', async () => {
    const { fake, call } = await setup();
    for (const key of ['p1', 'p2', 'p3']) {
        const row = { ...fake.conversation, InstanceKey: key };
        fake.service.mockResolvedValueOnce(
            response({ Body: { Conversations: [row], TotalConversationsInView: 3 } }),
        );
    }

    const first = await call('list_mail', { limit: 2 });
    const second = await call('list_mail', { cursor: first.next_cursor });
    const last = await call('list_mail', { cursor: second.next_cursor });

    expect(first.next_cursor).toEqual(expect.any(String));
    expect(second.next_cursor).toEqual(expect.any(String));
    expect(last.more_available).toBe(false);
    expect(last.next_cursor).toBeUndefined();
});
