import { expect, it, vi } from 'vitest';

import { type MailChange } from '../src/main/mail-confirm';
import { MailService } from '../src/main/mail-service';
import { MailSession } from '../src/main/mail-session';
import { type OwaClient } from '../src/main/owa/client';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { type MailDelivery } from '../src/shared/mail';

import { batch, mailbox } from './mcpMailExchange';

async function setup() {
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
    const confirm = vi.fn<(ctx: unknown, mail: MailDelivery | MailChange) => Promise<boolean>>(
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
    await session.folders('work');
    const page = await session.list('work', 'inbox', '');
    const thread = await session.thread('work', page.messages[0].id);
    const { id } = thread.messages[0];
    exchange.service.mockClear();
    return { exchange, session, confirm, id, thread, page, settings };
}

it('marks only one message and uses the updated Exchange version for subsequent changes', async () => {
    const { exchange, session, confirm, id, thread, page } = await setup();
    expect(page.messages[0].isFlagged).toBe(true);
    expect(thread.messages[0].isFlagged).toBe(true);
    const update = vi.spyOn(exchange.client, 'updateItems');
    await expect(session.change('work', id, 'read')).resolves.toEqual({ status: 'changed' });
    await session.change('work', id, 'unread');
    await session.change('work', id, 'unflag');
    await session.change('work', id, 'flag');
    expect(update.mock.calls[0][0]).toEqual([{ id, changeKey: 'private-version' }]);
    expect(update.mock.calls[1][0]).toEqual([{ id, changeKey: 'private-new' }]);
    expect(update.mock.calls.map(([, field]) => field)).toEqual([
        { field: 'IsRead', isRead: true },
        { field: 'IsRead', isRead: false },
        { field: 'Flag', flagged: false },
        { field: 'Flag', flagged: true },
    ]);
    expect(confirm).toHaveBeenCalledTimes(4);
    expect(exchange.service.mock.calls[0][1]).toMatchObject({
        Body: { SuppressReadReceipts: true },
    });
});

it('rejects forged actions, foreign messages and invalid destinations before consent', async () => {
    const { exchange, session, confirm, id } = await setup();
    await expect(session.change('work', id, 'delete')).rejects.toThrow('Invalid mail action');
    await expect(session.change('work', id, 'read', 'private-folder')).rejects.toThrow(
        'Invalid mail action',
    );
    await expect(session.change('work', 'unseen', 'flag')).rejects.toThrow('Refresh mail');
    await expect(session.change('work', id, 'move', 'inbox')).rejects.toThrow(
        'Choose another folder',
    );
    await expect(session.change('work', id, 'move', 'msgfolderroot')).rejects.toThrow(
        'Choose another folder',
    );
    await expect(session.change('other', id, 'move', 'private-folder')).rejects.toThrow(
        'Refresh mail',
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(exchange.service).not.toHaveBeenCalled();
});

it('moves to a loaded custom folder and drops the stale message id', async () => {
    const { exchange, session, confirm, id } = await setup();
    const result = await session.change('work', id, 'move', 'private-folder');
    expect(result.status).toBe('changed');
    expect(confirm.mock.calls[0][1]).toMatchObject({
        count: 1,
        action: 'move',
        destination: 'Reports',
    });
    expect(exchange.service.mock.calls[0][0]).toBe('MoveItem');
    expect(exchange.service.mock.calls[0][1]).toMatchObject({
        Body: { ItemIds: [{ Id: id }], ToFolderId: { BaseFolderId: { Id: 'private-folder' } } },
    });
    await expect(session.change('work', id, 'unread')).rejects.toThrow('Refresh mail');
});

it('blocks concurrent changes and rechecks privacy after consent', async () => {
    const { exchange, session, confirm, id, settings } = await setup();
    const pending = Promise.withResolvers<boolean>();
    confirm.mockReturnValueOnce(pending.promise);
    const first = session.change('work', id, 'read');
    await expect(session.change('work', id, 'flag')).rejects.toThrow();
    settings.privacyMode = true;
    pending.resolve(true);
    await expect(first).rejects.toThrow('Private');
    expect(exchange.service).not.toHaveBeenCalled();
});

it('invalidates a pending approval when the message was reopened', async () => {
    const { exchange, session, confirm, id } = await setup();
    confirm.mockImplementationOnce(async () => {
        await session.thread('work', 'private-thread');
        return true;
    });
    await expect(session.change('work', id, 'flag')).rejects.toThrow('Refresh message');
    expect(exchange.service.mock.calls.map(([action]) => action)).toEqual(['GetConversationItems']);
});

it('does not retry or report success for a lost response or missing move id', async () => {
    const { exchange, session, id } = await setup();
    exchange.service.mockRejectedValueOnce(new Error('Lost response'));
    await expect(session.change('work', id, 'read')).resolves.toEqual({ status: 'uncertain' });
    await expect(session.change('work', id, 'read')).rejects.toThrow('Refresh mail');
    expect(exchange.service).toHaveBeenCalledOnce();
    await session.thread('work', 'private-thread');
    exchange.service.mockResolvedValueOnce(batch(exchange.success));
    await expect(session.change('work', id, 'move', 'private-folder')).resolves.toEqual({
        status: 'uncertain',
    });
    expect(exchange.service).toHaveBeenCalledTimes(3);
});
