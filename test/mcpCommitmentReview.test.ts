import { afterEach, expect, it, vi } from 'vitest';

import { MailTools } from '../src/main/mcp/tools-mail';

import { UUID } from './mcpCatalogFixtures';
import { context, deps } from './mcpMailEnv';

afterEach(() => vi.useRealTimers());

async function sentItems() {
    vi.useFakeTimers().setSystemTime(new Date('2026-10-16T12:00:00Z'));
    const ctx = context();
    const d = deps();
    const conversation = (await d.conversations('sentitems', undefined, false, 1)).conversations[0];
    const thread = await d.thread(conversation.id, 10);
    const message = { ...thread.messages[0], bodyHtml: 'Отвечу в четверг.' };
    vi.mocked(d.thread).mockResolvedValue({ ...thread, messages: [message] });
    const tools = new MailTools(d);
    return {
        d,
        conversation,
        thread,
        message,
        call: (args: Record<string, unknown> = {}) => tools.handle('find_commitments', args, ctx),
    };
}

it('continues past a full page of old renewed conversations to recent promises', async () => {
    const { d, conversation, call } = await sentItems();
    vi.mocked(d.conversations).mockResolvedValueOnce({
        conversations: [{ ...conversation, lastDelivery: '2026-01-10T00:00:00Z' }],
        hasMore: true,
        nextCursor: 'raw-key',
    });
    const first = await call();
    expect(first).toMatchObject({
        next_cursor: expect.stringMatching(UUID) as unknown,
        candidates: [],
        partial: true,
    });
    const second = await call({ cursor: first?.next_cursor });
    expect(second?.candidates).toHaveLength(1);
});

it('reports visible copies and incomplete recipients without disclosing blind copies', async () => {
    const { d, message, thread, call } = await sentItems();
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [
            {
                ...message,
                cc: [{ name: 'Bob', email: 'bob@example.test' }],
                bcc: [{ name: 'Secret' }],
                hiddenRecipientCount: 1,
            },
        ],
    });
    const result = await call();
    expect(result).toMatchObject({
        candidates: [{ to: [], cc: ['bob@example.test'], more_recipients: true }],
    });
    expect(JSON.stringify(result)).not.toContain('Secret');
});

it('caps message inspection when Exchange returns multiple items per conversation node', async () => {
    const { d, thread, message, call, conversation } = await sentItems();
    const messages = Array.from({ length: 13 }, (_, index) => ({
        ...message,
        ref: { id: String(index) },
        received: new Date(Date.now() - 1000 * index).toISOString(),
    }));
    vi.mocked(d.conversations).mockResolvedValue({
        conversations: [{ ...conversation, itemRefs: messages.map((m) => m.ref) }],
        hasMore: false,
    });
    vi.mocked(d.thread).mockResolvedValue({ ...thread, messages, totalMessageCount: 13 });
    const result = await call();
    expect(result?.candidates).toHaveLength(12);
    expect(result?.partial).toBe(true);
});

it('returns every match across the candidate limit before advancing to the next Exchange page', async () => {
    const { d, thread, message, call, conversation } = await sentItems();
    const rows = Array.from({ length: 3 }, (_, n) => ({
        ...conversation,
        id: `c${n}`,
        itemRefs: Array.from({ length: 10 }, (_item, i) => ({ id: `${n}-${i}` })),
    }));
    vi.mocked(d.conversations).mockResolvedValueOnce({
        conversations: rows,
        hasMore: true,
        nextCursor: 'raw-next',
    });
    for (const row of rows)
        vi.mocked(d.thread).mockResolvedValueOnce({
            ...thread,
            id: row.id,
            messages: row.itemRefs.map((ref) => ({ ...message, ref, subject: ref.id })),
        });
    const first = await call();
    const second = await call({ cursor: first?.next_cursor });
    expect(first?.candidates).toHaveLength(25);
    expect(second?.candidates).toMatchObject([
        { subject: '2-5' },
        { subject: '2-6' },
        { subject: '2-7' },
        { subject: '2-8' },
        { subject: '2-9' },
    ]);
    expect(second?.next_cursor).toMatch(UUID);
    const third = await call({ cursor: second?.next_cursor });
    expect(third?.candidates).toHaveLength(1);
});

it('does not turn a negated promise into a positive commitment', async () => {
    const { d, thread, message, call } = await sentItems();
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [{ ...message, bodyHtml: 'Не обещаю, что отвечу сегодня.' }],
    });
    expect(await call()).toMatchObject({ candidates: [] });
});
