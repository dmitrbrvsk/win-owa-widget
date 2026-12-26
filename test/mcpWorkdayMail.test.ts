import { afterEach, expect, it, vi } from 'vitest';

import { MailTools } from '../src/main/mcp/tools-mail';
import { OwaError } from '../src/main/owa/errors';

import { event, UUID } from './mcpCatalogFixtures';
import { context, deps, mailAccess } from './mcpMailEnv';

afterEach(() => vi.useRealTimers());

async function fixture() {
    vi.useFakeTimers().setSystemTime(new Date('2026-10-16T12:00:00Z'));
    const ctx = context();
    ctx.view.events = [event({ id: 'secret', title: 'Quarterly plan', accountId: 'b' })];
    ctx.view.allowedAccounts = new Set(['a', 'b']);
    ctx.view.primaryAccountId = 'a';
    ctx.mailAccounts = new Map([
        ['a', 'alpha'],
        ['b', 'beta'],
    ]);
    const d = deps();
    const conversation = (await d.conversations('sentitems', undefined, false, 1)).conversations[0];
    const thread = await d.thread(conversation.id, 10);
    const message = thread.messages[0];
    const search = await d.search({ text: '', from: [] }, 0, 3);
    vi.mocked(d.search).mockResolvedValue({
        ...search,
        page: { ...search.page, moreAvailable: true, conversations: [conversation], rowCount: 1 },
    });
    vi.clearAllMocks();
    return {
        d,
        ctx,
        thread,
        message,
        conversation,
        tools: new MailTools(d),
        eventId: ctx.ids.idFor('secret'),
    };
}

it('prepares from the event mailbox and emits only readable plain text with opaque references', async () => {
    const { d, tools, ctx, eventId, thread, message } = await fixture();
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [
            message,
            { ...message, isProtected: true, bodyHtml: 'hidden' },
            { ...message, isDraft: true, bodyHtml: 'draft' },
        ],
    });
    const result = await tools.handle('prepare_meeting', { event_id: eventId }, ctx);
    expect(d.search).toHaveBeenCalledWith(
        expect.objectContaining({
            text: '"Quarterly" "plan"',
            receivedFrom: '2026-09-16T12:00:00.000Z',
        }),
        0,
        3,
        'b',
    );
    expect(d.endSearch).toHaveBeenCalledWith('s1', 'b');
    expect(result).toMatchObject({
        account_id: 'beta',
        event_id: eventId,
        partial: true,
        threads: [
            {
                thread_id: expect.stringMatching(UUID) as unknown,
                messages: [
                    { message_id: expect.stringMatching(UUID) as unknown, excerpt: 'Hello world' },
                ],
            },
        ],
    });
    expect(JSON.stringify(result)).not.toMatch(/hidden|draft|conv-1|msg-1|<b>|secret/);
});

it('refuses cross-account preparation, hidden titles, and revoked mail reads before searching', async () => {
    const { d, tools, ctx, eventId } = await fixture();
    const run = () => tools.handle('prepare_meeting', { event_id: eventId }, ctx);
    ctx.accessFor = (id) => mailAccess({ allowMailRead: id !== 'b' });
    await expect(run()).rejects.toMatchObject({ code: 'setting_disabled' });
    ctx.view.privacyMode = true;
    await expect(run()).rejects.toMatchObject({ code: 'unavailable' });
    ctx.view.allowedAccounts = new Set(['a']);
    await expect(run()).rejects.toMatchObject({ code: 'not_found' });
    expect(d.search).not.toHaveBeenCalled();
});

it('closes the server search even if the session is revoked before thread loading', async () => {
    const { d, tools, ctx, eventId } = await fixture();
    ctx.assertActive = () => {
        if (vi.mocked(d.search).mock.calls.length) throw new Error('revoked');
    };
    await expect(tools.handle('prepare_meeting', { event_id: eventId }, ctx)).rejects.toThrow(
        'revoked',
    );
    expect(d.endSearch).toHaveBeenCalledWith('s1', 'b');
    expect(d.thread).not.toHaveBeenCalled();
});

it('reports commitments made this local week, separates later replies and continues only in the same mailbox', async () => {
    const { d, tools, ctx, thread, message, conversation } = await fixture();
    const sent = {
        ...message,
        to: [{ name: 'Bob', email: 'bob@example.test' }],
        bodyHtml: '<div>Я пришлю ответ в пятницу.</div><blockquote>Чужое обещание</blockquote>',
    };
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [
            sent,
            { ...sent, ref: { id: 'msg-2' }, sent: '2026-10-16T10:00:00Z', bodyHtml: 'Готово' },
            { ...sent, ref: { id: 'incoming' }, bodyHtml: 'Отвечу за коллегу' },
        ],
    });
    vi.mocked(d.conversations).mockResolvedValue({
        conversations: [conversation],
        hasMore: true,
        nextCursor: 'raw-key',
    });
    const result = await tools.handle('find_commitments', { account_id: 'beta' }, ctx);
    expect(result).toMatchObject({
        start: new Date(2026, 9, 12).toISOString(),
        account_id: 'beta',
        candidates: [
            {
                to: ['bob@example.test'],
                excerpt: 'Я пришлю ответ в пятницу.',
                later_sent: true,
                message_id: expect.stringMatching(UUID) as unknown,
            },
        ],
        next_cursor: expect.stringMatching(UUID) as unknown,
    });
    expect(JSON.stringify(result)).not.toMatch(/Чужое|коллегу|msg-1|raw-key/);
    const cursor = result?.next_cursor;
    await expect(
        tools.handle('find_commitments', { cursor, account_id: 'alpha' }, ctx),
    ).rejects.toMatchObject({ code: 'not_found' });
    await tools.handle('find_commitments', { cursor }, ctx);
    expect(d.conversations).toHaveBeenLastCalledWith('sentitems', 'raw-key', false, 10, 'b');
});

it.each([
    'Не отвечу завтра',
    'Спасибо!<div>От: Bob</div>Отвечу позже',
    '<blockquote>I will send it</blockquote>',
    'Не обещаю ответить',
])('ignores negatives and quoted promises: %s', async (bodyHtml) => {
    const { d, tools, ctx, thread, message } = await fixture();
    vi.mocked(d.thread).mockResolvedValue({ ...thread, messages: [{ ...message, bodyHtml }] });
    expect(await tools.handle('find_commitments', {}, ctx)).toMatchObject({ candidates: [] });
});

it('stops mailbox reads on server throttling and closes the temporary search', async () => {
    const { d, tools, ctx, eventId } = await fixture();
    vi.mocked(d.thread).mockRejectedValue(new OwaError('server', 'private-error', 429));
    await expect(tools.handle('prepare_meeting', { event_id: eventId }, ctx)).rejects.toMatchObject(
        { code: 'unavailable' },
    );
    expect(d.endSearch).toHaveBeenCalledWith('s1', 'b');
});

it('uses Sent Items folder membership when item references are missing, respects dates and skips quoted fragments', async () => {
    const { d, tools, ctx, thread, message, conversation } = await fixture();
    vi.mocked(d.conversations).mockResolvedValue({
        conversations: [{ ...conversation, itemRefs: [] }],
        hasMore: false,
    });
    vi.mocked(d.folders).mockResolvedValue([
        { id: 'out', name: 'Sent', distinguishedId: 'sentitems', totalCount: 3, unreadCount: 0 },
    ]);
    const sent = {
        ...message,
        parentFolderId: 'out',
        bodyHtml: "I'll get back to you on Monday.<div id='divRplyFwdMsg'>Чужое обещание</div>",
    };
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [
            sent,
            { ...sent, sent: '2026-10-01T10:00:00Z' },
            { ...message, bodyHtml: 'Я отвечу' },
        ],
    });
    const result = await tools.handle(
        'find_commitments',
        { from: '2026-10-15', to: '2026-10-17' },
        ctx,
    );
    expect(result).toMatchObject({
        candidates: [{ excerpt: "I'll get back to you on Monday.", later_sent: false }],
    });
});

it('never returns unrelated older mail from threads that matched a recent search', async () => {
    const { d, tools, ctx, thread, message, eventId } = await fixture();
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [
            message,
            { ...message, received: '2022-10-10T10:00:00Z', bodyHtml: 'ancient history' },
        ],
    });
    const result = await tools.handle(
        'prepare_meeting',
        { event_id: eventId, query: 'API" OR from:someone' },
        ctx,
    );
    expect(result?.query).toBe('"API" "OR" "from" "someone"');
    expect(JSON.stringify(result)).not.toContain('ancient history');
});

it('does not attribute another sender’s message filed in Sent Items to the mailbox owner', async () => {
    const { d, ctx, thread, message, tools } = await fixture();
    d.ownEmail = vi.fn(async () => 'me@example.test');
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [
            { ...message, bodyHtml: 'Отвечу за команду' },
            {
                ...message,
                ref: { id: 'msg-2' },
                from: { name: 'Me', email: 'ME@example.test' },
                bodyHtml: 'Дам обратную связь до среды.',
            },
        ],
    });
    const result = await tools.handle('find_commitments', { account_id: 'beta' }, ctx);
    expect(result).toMatchObject({
        candidates: [{ excerpt: 'Дам обратную связь до среды.', sender_verified: true }],
    });
    expect(d.ownEmail).toHaveBeenCalledWith('b');
});

it('skips protected or unavailable conversations and marks incomplete data', async () => {
    const { d, ctx, conversation, tools } = await fixture();
    vi.mocked(d.conversations).mockResolvedValue({
        conversations: [{ ...conversation, isProtected: true }, conversation],
        hasMore: false,
    });
    vi.mocked(d.thread).mockRejectedValue(new Error('private-error'));
    expect(await tools.handle('find_commitments', {}, ctx)).toMatchObject({
        partial: true,
        candidates: [],
    });
    expect(d.thread).toHaveBeenCalledOnce();
});

it('distinguishes disabled title access from an empty title', async () => {
    const { ctx, tools, eventId } = await fixture();
    ctx.accessFor = () => mailAccess({ allowTitles: false });
    await expect(
        tools.handle('prepare_meeting', { event_id: eventId, query: 'API' }, ctx),
    ).rejects.toMatchObject({ code: 'setting_disabled' });
});

it('uses explicit keywords for an untitled invitation when title access is granted', async () => {
    const { ctx, tools, eventId } = await fixture();
    ctx.view.events = [event({ id: 'secret', accountId: 'b', title: '' })];
    expect(
        await tools.handle('prepare_meeting', { event_id: eventId, query: 'API' }, ctx),
    ).toMatchObject({ query: '"API"' });
});

it('excludes future sent dates from the last 30 days of meeting context', async () => {
    const { ctx, tools, eventId, d, message, thread } = await fixture();
    vi.mocked(d.thread).mockResolvedValue({
        ...thread,
        messages: [message, { ...message, sent: '2026-10-17T00:00:00Z', bodyHtml: 'future' }],
    });
    expect(await tools.handle('prepare_meeting', { event_id: eventId }, ctx)).toMatchObject({
        threads: [{ messages: [{ excerpt: 'Hello world' }] }],
    });
});

it('keeps the single-digit API version in the Exchange query', async () => {
    const { ctx, tools, eventId } = await fixture();
    ctx.view.events = [event({ id: 'secret', accountId: 'b', title: 'API 2' })];
    expect(await tools.handle('prepare_meeting', { event_id: eventId }, ctx)).toMatchObject({
        query: '"API" "2"',
    });
});
