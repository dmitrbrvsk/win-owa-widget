import { describe, expect, it, vi } from 'vitest';

import { MailTools } from '../src/main/mcp/tools-mail';
import { McpToolError } from '../src/shared/mcp-errors';

import { context, deps, mailAccess } from './mcpMailEnv';

describe('mail MCP tools', () => {
    it('requires the matching permission for each mail tool', async () => {
        const tools = new MailTools(deps());
        await expect(
            tools.handle('list_mail_folders', {}, context(mailAccess({ allowMailRead: false }))),
        ).rejects.toMatchObject({ code: 'setting_disabled' });
        await expect(
            tools.handle(
                'prepare_mail',
                { kind: 'new', to: ['a@example.test'], subject: 'Hi', body: 'Text' },
                context(mailAccess({ allowMailSend: false })),
            ),
        ).rejects.toMatchObject({ code: 'setting_disabled' });
    });

    it('lists folders and conversations with temporary handles', async () => {
        const tools = new MailTools(deps());
        const folders = await tools.handle('list_mail_folders', {}, context());
        expect(folders?.folders).toEqual([
            expect.objectContaining({ name: 'Inbox', system: 'inbox', unread: 3, total: 10 }),
        ]);
        const listed = await tools.handle('list_mail', { folder: 'inbox' }, context());
        expect(listed?.threads).toEqual([
            expect.objectContaining({ subject: 'Quarterly plan', unread: 1, from_system: false }),
        ]);
    });

    it('reads a thread by its handle and rejects an unknown message id', async () => {
        const tools = new MailTools(deps());
        const listed = await tools.handle('list_mail', {}, context());
        const threadId = (listed?.threads as Array<{ thread_id: string }>)[0].thread_id;
        const thread = await tools.handle('get_mail_thread', { thread_id: threadId }, context());
        expect(thread?.messages).toEqual([
            expect.objectContaining({ subject: 'Quarterly plan', text: 'Hello world' }),
        ]);
        const missing = await tools
            .handle('get_mail_message', { message_id: 'unknown' }, context())
            .catch((error: unknown) => error);
        expect(missing).toBeInstanceOf(McpToolError);
    });

    it('sends mail through the deps and reports a declined confirmation', async () => {
        const testDeps = deps();
        const tools = new MailTools(testDeps);
        const sent = await tools.handle(
            'prepare_mail',
            { kind: 'new', to: ['a@example.test'], subject: 'Hi', body: 'Text' },
            context(),
        );
        expect(sent).toMatchObject({ sent: true });
        expect(testDeps.send).toHaveBeenCalledTimes(1);
        testDeps.approve = vi.fn(async () => {
            throw new McpToolError('setting_disabled', 'cancelled');
        });
        await expect(
            new MailTools(testDeps).handle(
                'prepare_mail',
                { kind: 'new', to: ['a@example.test'], subject: 'Hi', body: 'Text' },
                context(),
            ),
        ).rejects.toMatchObject({ code: 'setting_disabled' });
    });

    it('rejects invalid outgoing mail before any send', async () => {
        const testDeps = deps();
        const tools = new MailTools(testDeps);
        await expect(
            tools.handle(
                'prepare_mail',
                { kind: 'new', to: ['not-an-address'], subject: 'Hi', body: 'Text' },
                context(),
            ),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
        await expect(
            tools.handle('prepare_mail', { kind: 'reply', body: 'Text' }, context()),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
        expect(testDeps.send).not.toHaveBeenCalled();
    });

    it('marks conversations and treats an unknown attachment id as not found', async () => {
        const testDeps = deps();
        const tools = new MailTools(testDeps);
        const listed = await tools.handle('list_mail', {}, context());
        const threadId = (listed?.threads as Array<{ thread_id: string }>)[0].thread_id;
        const marked = await tools.handle(
            'set_mail_read',
            { thread_ids: [threadId], read: true },
            context(),
        );
        expect(marked).toMatchObject({ updated: 2, requested: 2 });
        const attachment = await tools
            .handle('get_mail_attachment', { attachment_id: 'unknown' }, context())
            .catch((error: unknown) => error);
        expect(attachment).toBeInstanceOf(McpToolError);
    });
});
