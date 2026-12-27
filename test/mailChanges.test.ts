import { expect, it, vi } from 'vitest';

import { type MailDraft as OutgoingDraft } from '../src/main/mail-confirm';
import { MailService } from '../src/main/mail-service';
import { MailSession } from '../src/main/mail-session';
import { type OwaClient } from '../src/main/owa/client';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { DemoMailbox } from '../src/shared/mail-demo';

import { batch, mailbox } from './mcpMailExchange';

/** A conversation of several messages: the first one repeated under numbered ids. */
async function repeatThreadMessage(client: ReturnType<typeof mailbox>['client'], count: number) {
    const thread = await client.thread('private-thread', 20);
    const [first] = thread.messages;
    vi.spyOn(client, 'thread').mockResolvedValue({
        ...thread,
        totalMessageCount: count,
        messages: Array.from({ length: count }, (_, index) =>
            index ? { ...first, ref: { id: `item-${index}`, changeKey: 'v1' } } : first,
        ),
    });
}

function movedTo(...ids: string[]) {
    return ids.map((id) => ({ ok: true as const, ref: { id, changeKey: 'moved' } }));
}

async function setup({ messages = 1 } = {}) {
    const exchange = mailbox();
    Object.assign(exchange.message, {
        ParentFolderId: { Id: 'private-root' },
        Flag: { FlagStatus: 'Flagged' },
    });
    Object.assign(exchange.conversation, { FlagStatus: 'Flagged' });
    const settings = { ...DEFAULT_SETTINGS, mailEnabled: true };
    const service = new MailService({
        demo: false,
        settings,
        requestMail: async (call) => call({ mail: () => exchange.client } as unknown as OwaClient),
    });
    const confirm = vi.fn<(ctx: unknown, mail: OutgoingDraft) => Promise<boolean>>(
        async () => true,
    );
    const session = new MailSession(
        (account) => ({
            key: String(account),
            label: 'Work',
            backend: service.desktop,
            check: () => {
                if (settings.privacyMode) throw new Error('Private');
            },
        }),
        confirm,
    );
    if (messages > 1) await repeatThreadMessage(exchange.client, messages);
    await session.folders('work');
    const page = await session.list('work', 'inbox', '');
    const thread = await session.thread('work', page.messages[0].id);
    const ids = thread.messages.map((message) => message.id);
    const [id] = ids;
    exchange.service.mockClear();
    return { exchange, session, confirm, id, ids, thread, page, settings };
}

it('marks only one message and uses the updated Exchange version for subsequent changes', async () => {
    const { exchange, session, confirm, id, thread, page } = await setup();
    expect(page.messages[0].isFlagged).toBe(true);
    expect(thread.messages[0].isFlagged).toBe(true);
    const update = vi.spyOn(exchange.client, 'updateItems');
    await expect(session.change('work', [id], 'read')).resolves.toEqual({ status: 'changed' });
    await session.change('work', [id], 'unread');
    await session.change('work', [id], 'unflag');
    await session.change('work', [id], 'flag');
    expect(update.mock.calls[0][0]).toEqual([{ id, changeKey: 'private-version' }]);
    expect(update.mock.calls[1][0]).toEqual([{ id, changeKey: 'private-new' }]);
    expect(update.mock.calls.map(([, field]) => field)).toEqual([
        { field: 'IsRead', isRead: true },
        { field: 'IsRead', isRead: false },
        { field: 'Flag', flagged: false },
        { field: 'Flag', flagged: true },
    ]);
    expect(confirm).not.toHaveBeenCalled();
    expect(exchange.service.mock.calls[0][1]).toMatchObject({
        Body: { SuppressReadReceipts: true },
    });
});

it('rejects forged actions, foreign messages and invalid destinations without a request', async () => {
    const { exchange, session, confirm, id } = await setup();
    await expect(session.change('work', [id], 'delete')).rejects.toThrow('Invalid mail action');
    await expect(session.change('work', [id], 'read', 'private-folder')).rejects.toThrow(
        'Invalid mail action',
    );
    await expect(session.change('work', ['unseen'], 'flag')).rejects.toThrow('Refresh mail');
    await expect(session.change('work', [id], 'move', 'inbox')).rejects.toThrow(
        'Choose another folder',
    );
    await expect(session.change('work', [id], 'move', 'msgfolderroot')).rejects.toThrow(
        'Choose another folder',
    );
    await expect(session.change('other', [id], 'move', 'private-folder')).rejects.toThrow(
        'Refresh mail',
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(exchange.service).not.toHaveBeenCalled();
});

it('moves to a loaded custom folder and drops the stale message id', async () => {
    const { exchange, session, confirm, id } = await setup();
    const result = await session.change('work', [id], 'move', 'private-folder');
    expect(result.status).toBe('changed');
    expect(confirm).not.toHaveBeenCalled();
    expect(exchange.service.mock.calls[0][0]).toBe('MoveItem');
    expect(exchange.service.mock.calls[0][1]).toMatchObject({
        Body: { ItemIds: [{ Id: id }], ToFolderId: { BaseFolderId: { Id: 'private-folder' } } },
    });
    await expect(session.change('work', [id], 'unread')).rejects.toThrow('Refresh mail');
});

it('blocks a second change while one is running and rechecks privacy', async () => {
    const { exchange, session, id, settings } = await setup();
    const pending = Promise.withResolvers<never>();
    const update = vi.spyOn(exchange.client, 'updateItems').mockReturnValueOnce(pending.promise);
    const first = session.change('work', [id], 'read');
    await expect(session.change('work', [id], 'flag')).rejects.toThrow();
    settings.privacyMode = true;
    pending.resolve([] as never);
    await expect(first).rejects.toThrow('Private');
    expect(update).toHaveBeenCalledOnce();
});

it('changes several messages in one request without asking', async () => {
    const { exchange, session, confirm, ids } = await setup({ messages: 2 });
    const update = vi
        .spyOn(exchange.client, 'updateItems')
        .mockImplementation(async (refs) => refs);
    await expect(session.change('work', ids, 'read')).resolves.toEqual({ status: 'changed' });
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.calls[0][0].map((ref) => ref.id)).toEqual(ids);
    expect(confirm).not.toHaveBeenCalled();
});

it.each<{ list: string; build: (id: string) => unknown }>([
    { list: 'an empty list', build: () => [] },
    { list: 'a repeated id', build: (id) => [id, id] },
    { list: '51 ids', build: () => Array.from({ length: 51 }, (_, index) => `id-${index}`) },
    { list: 'a bare id', build: (id) => id },
])('rejects $list', async ({ build }) => {
    const { session, id } = await setup();
    await expect(session.change('work', build(id), 'read')).rejects.toThrow('Invalid');
});

it('returns moved messages to their folder once on undo', async () => {
    const { exchange, session, ids } = await setup({ messages: 2 });
    const move = vi
        .spyOn(exchange.client, 'moveItems')
        .mockResolvedValueOnce(movedTo('new-1', 'new-2'))
        .mockResolvedValueOnce(movedTo('back-1', 'back-2'));
    const result = await session.change('work', ids, 'move', 'private-folder');
    const { undo } = result as { undo: string };
    await expect(session.undo('work', undo)).resolves.toEqual({ status: 'changed' });
    expect(move.mock.calls[1]).toEqual([
        [
            { id: 'new-1', changeKey: 'moved' },
            { id: 'new-2', changeKey: 'moved' },
        ],
        'private-root',
    ]);
    await expect(session.undo('work', undo)).rejects.toThrow('Nothing to undo');
});

it('offers no undo and reports uncertainty when only part of a move succeeds', async () => {
    const { exchange, session, ids } = await setup({ messages: 2 });
    vi.spyOn(exchange.client, 'moveItems').mockResolvedValueOnce([
        ...movedTo('new-1'),
        { ok: false, reason: 'ErrorItemNotFound' },
    ]);
    await expect(session.change('work', ids, 'move', 'private-folder')).resolves.toEqual({
        status: 'uncertain',
    });
});

it('does not retry or report success for a lost response or missing move id', async () => {
    const { exchange, session, id } = await setup();
    exchange.service.mockRejectedValueOnce(new Error('Lost response'));
    await expect(session.change('work', [id], 'read')).resolves.toEqual({ status: 'uncertain' });
    await expect(session.change('work', [id], 'read')).rejects.toThrow('Refresh mail');
    expect(exchange.service).toHaveBeenCalledOnce();
    await session.thread('work', 'private-thread');
    exchange.service.mockResolvedValueOnce(batch(exchange.success));
    await expect(session.change('work', [id], 'move', 'private-folder')).resolves.toEqual({
        status: 'uncertain',
    });
    expect(exchange.service).toHaveBeenCalledTimes(3);
});

it('fails a quiet mark nobody confirmed and keeps the message usable', async () => {
    const { exchange, session, id } = await setup();
    exchange.service.mockRejectedValueOnce(new Error('Lost response'));
    await expect(session.seen('work', [id])).rejects.toThrow('not confirmed');
    vi.spyOn(exchange.client, 'updateItems').mockImplementation(async (refs) => refs);
    await expect(session.change('work', [id], 'flag')).resolves.toEqual({ status: 'changed' });
});

it('gives the demo mailbox a trash folder to delete into', () => {
    const demo = new DemoMailbox();
    demo.change('demo-mail-2', { action: 'move', folder: 'deleteditems' });
    expect(demo.message('demo-mail-2').parentFolderId).toBe('deleteditems');
});

it('marks messages read without blocking a user action', async () => {
    const { exchange, session, ids } = await setup({ messages: 2 });
    const update = vi
        .spyOn(exchange.client, 'updateItems')
        .mockImplementation(async (refs) => refs);
    const seen = session.seen('work', ids);
    await expect(session.change('work', ids, 'flag')).resolves.toEqual({ status: 'changed' });
    await seen;
    expect(update.mock.calls.map(([, field]) => field)).toContainEqual({
        field: 'IsRead',
        isRead: true,
    });
});

it('marks only loaded messages and keeps the undo of the last move', async () => {
    const { exchange, session, ids } = await setup({ messages: 2 });
    vi.spyOn(exchange.client, 'moveItems')
        .mockResolvedValueOnce(movedTo('new-1'))
        .mockResolvedValueOnce(movedTo('back-1'));
    vi.spyOn(exchange.client, 'updateItems').mockImplementation(async (refs) => refs);
    await expect(session.seen('work', ['unseen'])).rejects.toThrow('Refresh mail');
    const moved = await session.change('work', [ids[0]], 'move', 'private-folder');
    await session.seen('work', [ids[1]]);
    const { undo } = moved as { undo: string };
    await expect(session.undo('work', undo)).resolves.toEqual({ status: 'changed' });
});
