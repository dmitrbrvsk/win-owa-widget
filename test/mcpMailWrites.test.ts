import { describe, expect, it, vi } from 'vitest';

import { type CalendarService } from '../src/main/calendar-service';
import { createMailToolbox } from '../src/main/mcp/mail-tools-factory';
import { createMailClient, type MailClient } from '../src/main/owa/mail-client';
import { createMailTransport, type MailTransportHost } from '../src/main/owa/mail-transport';

import { context, deps } from './mcpMailEnv';

const outgoing = {
    kind: 'new' as const,
    to: ['alice@example.test'],
    cc: [],
    subject: 'Plan',
    body: 'Hello',
};
function fixture() {
    const mail = deps();
    const confirm = vi.fn<(dialog: Electron.MessageBoxOptions) => Promise<boolean>>(
        async () => true,
    );
    const client = mail as unknown as MailClient;
    const service = {
        accountRevision: 1,
        settings: { account: { username: 'my mailbox' } },
        mail: {
            run: (call: (client: MailClient) => unknown) => call(client),
            send: (payload: Parameters<MailClient['send']>[0], check: () => void) => {
                check();
                return client.send(payload);
            },
        },
    };
    const tools = createMailToolbox({
        service: service as unknown as CalendarService,
        confirm,
        english: () => true,
    });
    const ctx = context();
    const call = (name: string, args: Record<string, unknown>) => tools.handle(name, args, ctx);
    async function list() {
        const result = await call('list_mail', {});
        const [{ thread_id: threadId }] = result?.threads as Array<{ thread_id: string }>;
        return { thread_ids: [threadId, threadId] };
    }
    return { mail, confirm, ctx, service, call, list };
}

describe('native mail confirmations', () => {
    it('shows the entire draft, including the last character, before sending', async () => {
        const { call, confirm, mail } = fixture();
        const body = `${'a'.repeat(1499)}📨${'b'.repeat(18_494)}FINAL`;
        await call('prepare_mail', { ...outgoing, body });
        const pages = confirm.mock.calls.map(([dialog]) => dialog);
        expect(pages.length).toBeGreaterThan(1);
        expect(pages.map((page) => page.detail).join('')).toContain(body);
        expect(pages.slice(0, -1).every((p) => p.buttons?.[1] === 'Next')).toBe(true);
        expect(pages.at(-1)?.buttons).toEqual(['Cancel', 'Send']);
        expect(mail.send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body }));
    });

    it('cancelling the last page prevents submission', async () => {
        const { call, confirm, mail } = fixture();
        confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        await expect(
            call('prepare_mail', { ...outgoing, body: 'x'.repeat(1750) }),
        ).rejects.toMatchObject({ code: 'cancelled' });
        expect(mail.send).not.toHaveBeenCalled();
    });

    it('stops if access changes while the user is reviewing the message', async () => {
        const { call, confirm, mail, ctx } = fixture();
        confirm.mockImplementationOnce(async () => {
            ctx.access.allowMailSend = false;
            return true;
        });
        await expect(call('prepare_mail', outgoing)).rejects.toMatchObject({
            code: 'setting_disabled',
        });
        expect(mail.send).not.toHaveBeenCalled();
    });

    const actions = [
        ['set_mail_read', { read: false }, 'Mark as unread?'],
        ['set_mail_flag', { flagged: true }, 'Flag messages?'],
        ['move_mail', { folder: 'archive' }, 'Move messages?'],
    ] as const;
    it.each(actions)(
        'confirms %s and submits only the two distinct message ids',
        async (name, args, prompt) => {
            const { call, confirm, mail, list } = fixture();
            const ids = await list();
            await call(name, { ...args, ...ids });
            expect(confirm).toHaveBeenCalledTimes(1);
            const dialog = confirm.mock.calls[0][0];
            expect(dialog).toMatchObject({ defaultId: 0, cancelId: 0 });
            expect(dialog.message).toContain(prompt);
            expect(dialog.detail).toContain('Quarterly plan');
            const refs = [{ id: 'msg-1', changeKey: 'ck-1' }, { id: 'msg-2' }];
            if (name === 'move_mail') {
                expect(mail.moveItems).toHaveBeenCalledExactlyOnceWith(refs, 'archive');
                expect(confirm.mock.calls[0][0].detail).toContain('archive');
            } else {
                expect(mail.updateItems).toHaveBeenCalledExactlyOnceWith(
                    refs,
                    name === 'set_mail_flag'
                        ? { field: 'Flag', flagged: true }
                        : { field: 'IsRead', isRead: false },
                );
            }
        },
    );
    it.each(actions)(
        'does not execute %s after cancellation or account change',
        async (name, args) => {
            const { call, confirm, mail, list, service } = fixture();
            const params = { ...args, ...(await list()) };
            confirm.mockResolvedValueOnce(false);
            await expect(call(name, params)).rejects.toMatchObject({ code: 'cancelled' });
            confirm.mockImplementationOnce(async () => {
                service.accountRevision += 1;
                return true;
            });
            await expect(call(name, params)).rejects.toMatchObject({ code: 'unavailable' });
            expect(mail.updateItems).not.toHaveBeenCalled();
            expect(mail.moveItems).not.toHaveBeenCalled();
        },
    );

    it('rejects unknown, wrong-kind and cross-mailbox handles before prompting', async () => {
        const { call, list, confirm, ctx } = fixture();
        const ids = await list();
        const folders = await call('list_mail_folders', {});
        const [{ folder_id: folderId }] = folders?.folders as Array<{ folder_id: string }>;
        await expect(
            call('set_mail_flag', { flagged: true, thread_ids: [folderId] }),
        ).rejects.toMatchObject({ code: 'not_found' });
        await expect(
            call('set_mail_read', { read: true, thread_ids: [...ids.thread_ids, 'missing'] }),
        ).rejects.toMatchObject({ code: 'not_found' });
        ctx.view.allowedAccounts = new Set(['other']);
        await expect(
            call('move_mail', { ...ids, folder: 'archive', account_id: 'other' }),
        ).rejects.toMatchObject({ code: 'not_found' });
        expect(confirm).not.toHaveBeenCalled();
    });

    it('resolves missing ItemIds and refuses a partial thread', async () => {
        const { mail, list, call } = fixture();
        const page = await mail.conversations(undefined, undefined, false, 1);
        page.conversations[0].itemRefs = [];
        page.conversations[0].messageCount = 1;
        vi.mocked(mail.conversations).mockResolvedValue(page);
        await call('set_mail_read', { ...(await list()), read: true });
        expect(mail.updateItems).toHaveBeenCalledWith(
            [{ id: 'msg-1', changeKey: 'ck-1' }],
            expect.anything(),
        );
        page.conversations[0].messageCount = 2;
        await expect(
            call('set_mail_read', { ...(await list()), read: true }),
        ).rejects.toMatchObject({ code: 'unavailable' });
        expect(mail.updateItems).toHaveBeenCalledTimes(1);
    });
});

describe('EWS send', () => {
    it('uses CreateItem and accepts SendAndSaveCopy success without an item id', async () => {
        const ewsSend = vi.fn(async () => ({
            status: 200,
            text: (): string =>
                '<m:CreateItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode></m:CreateItemResponseMessage>',
        }));
        const mail = createMailClient(
            createMailTransport({ ewsSend } as unknown as MailTransportHost),
        );
        await mail.send(outgoing);
        expect(ewsSend).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('<m:CreateItem MessageDisposition="SendAndSaveCopy">'),
            '"http://schemas.microsoft.com/exchange/services/2006/messages/CreateItem"',
        );
        ewsSend.mockResolvedValueOnce({
            status: 200,
            text: (): string =>
                '<m:CreateItemResponseMessage ResponseClass="Error"><m:ResponseCode>ErrorAccessDenied</m:ResponseCode></m:CreateItemResponseMessage>',
        });
        await expect(mail.send(outgoing)).rejects.toMatchObject({ kind: 'server' });
        ewsSend.mockResolvedValueOnce({ status: 200, text: (): string => '<html>sign in</html>' });
        await expect(mail.send(outgoing)).rejects.toMatchObject({ kind: 'server' });
        expect(ewsSend).toHaveBeenCalledTimes(3);
    });
});
