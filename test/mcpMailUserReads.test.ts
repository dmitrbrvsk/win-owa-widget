import { expect, it } from 'vitest';

import { batch } from './mcpMailExchange';
import { setup } from './mcpMailSession';

type Session = Awaited<ReturnType<typeof setup>>;
type Row = { message_id: string; text: string; next_text_offset?: number };
async function first(s: Session) {
    const { threads } = await s.call('list_mail');
    const [row] = threads as Array<{ thread_id: string }>;
    return { thread_id: row.thread_id };
}
function items(s: Session, messages: unknown[], count = messages.length) {
    s.fake.service.mockResolvedValueOnce(
        batch({
            ...s.fake.success,
            Conversation: {
                ConversationNodes: messages.map((item) => ({ Items: [item] })),
                TotalConversationNodesCount: count,
            },
        }),
    );
}

it('orders sent-only timestamps with received mail and makes drafts visible', async () => {
    // Arrange
    const s = await setup();
    const args = await first(s);
    const sent = '2026-01-03T00:00:00.000Z';
    items(s, [
        { ...s.fake.message, DateTimeReceived: '2026-01-02T00:00:00Z' },
        { ItemId: { Id: 'sent' }, DateTimeSent: sent },
        { ItemId: { Id: 'draft' }, IsDraft: true },
    ]);
    // Act
    const result = await s.call('get_mail_thread', args);
    // Assert
    expect(result.messages).toMatchObject([
        { sent, is_draft: false },
        { received: '2026-01-02T00:00:00.000Z' },
        { is_draft: true },
    ]);
});

it('prefers the complete body over a clipped UniqueBody and NormalizedBody', async () => {
    // Arrange
    const s = await setup();
    const clipped = { Value: 'Согласовано', IsTruncated: true };
    Object.assign(s.fake.message, {
        UniqueBody: clipped,
        NormalizedBody: clipped,
        Body: { Value: 'Согласовано только после одобрения' },
    });
    // Act
    const { messages } = await s.call('get_mail_thread', await first(s));
    const [row] = messages as Row[];
    const message = await s.call('get_mail_message', { message_id: row.message_id });
    // Assert
    const expected = { text: 'Согласовано только после одобрения', text_truncated: false };
    expect(row).toMatchObject(expected);
    expect(message).toMatchObject(expected);
});

it.each(['list_mail', 'search_mail'] as const)(
    'reports missing rows separately from filters for %s',
    async (tool) => {
        // Arrange
        const s = await setup();
        Object.assign(s.fake.conversation, { ConversationId: undefined });
        // Act
        const page = await s.call(tool, tool === 'search_mail' ? { query: 'план' } : {});
        // Assert
        expect(page).toMatchObject({
            threads: [],
            skipped_invalid: 1,
            skipped_not_matching: 0,
            truncated: true,
        });
        expect(page.next_cursor).toBeUndefined();
    },
);

it.each(['alex.jenkins@example.test', 'alex@github.example.test', undefined])(
    'keeps people in the digest for %s',
    async (address) => {
        // Arrange
        const s = await setup();
        Object.assign(s.fake.conversation, {
            SenderSMTPAddress: address,
            UniqueSenders: [address ? 'Alex Jenkins' : 'Alex'],
        });
        // Act
        const digest = await s.call('get_mail_digest');
        // Assert
        expect(digest.unread_from_people).toHaveLength(1);
        expect(digest.awaiting_reply).toHaveLength(1);
        expect(digest.unread_from_systems).toHaveLength(0);
    },
);

it('reads the last paragraph across a Unicode boundary, rejecting stale and split offsets', async () => {
    // Arrange
    const s = await setup();
    const body = `${'a'.repeat(15_999)}😀 конец`;
    s.fake.message.Body.Value = body;
    const { messages } = await s.call('get_mail_thread', await first(s));
    const [row] = messages as Row[];
    // Act
    const start = await s.call('get_mail_message', { message_id: row.message_id });
    const args = { message_id: start.message_id, text_offset: start.next_text_offset };
    const end = await s.call('get_mail_message', args);
    const split = await s.call('get_mail_message', { ...args, text_offset: 16_000 }, true);
    s.fake.message.Body.Value += '!';
    const stale = await s.call('get_mail_message', args, true);
    // Assert
    expect(start.text_truncated).toBe(true);
    expect(start.next_text_offset).toBe(15_999);
    expect(String(start.text) + String(end.text)).toBe(body);
    expect(end.text_truncated).toBe(false);
    expect(end.next_text_offset).toBeUndefined();
    expect(split.error_code).toBe('invalid_argument');
    expect(stale.error_code).toBe('unavailable');
});

it('reads item 21 only once and refuses a changed prefix on continuation', async () => {
    // Arrange
    const s = await setup();
    const args = { ...(await first(s)), max_messages: 20 };
    const rows = Array.from({ length: 21 }, (_, i) => ({
        ItemId: { Id: String(i) },
        Subject: String(i),
    }));
    items(s, rows.slice(0, 20), 21);
    items(s, rows);
    items(s, rows.toReversed());
    // Act
    const start = await s.call('get_mail_thread', args);
    const next = { thread_id: args.thread_id, cursor: start.next_cursor };
    const last = await s.call('get_mail_thread', next);
    const stale = await s.call('get_mail_thread', next, true);
    // Assert
    expect(start.messages).toHaveLength(20);
    expect(start.next_cursor).toEqual(expect.any(String));
    expect(last.messages).toMatchObject([{ subject: '20' }]);
    expect(last.next_cursor).toBeUndefined();
    expect(stale.error_code).toBe('unavailable');
});

it('stops cleanly if Exchange cannot return the next node', async () => {
    // Arrange
    const s = await setup();
    const args = await first(s);
    items(s, [s.fake.message], 2);
    items(s, [s.fake.message], 2);
    // Act
    const firstPage = await s.call('get_mail_thread', args);
    const last = await s.call('get_mail_thread', { ...args, cursor: firstPage.next_cursor });
    // Assert
    expect(last.messages).toEqual([]);
    expect(last.truncated).toBe(true);
    expect(last.next_cursor).toBeUndefined();
    expect(last.note).toContain('Outlook');
});
