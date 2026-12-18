import { describe, expect, it, vi } from 'vitest';

import { type McpCalendarView } from '../src/main/mcp/catalogProjection';
import { ChangeFeed } from '../src/main/mcp/changeFeed';
import { type MailToolDeps } from '../src/main/mcp/mailToolTypes';
import { OpaqueIds } from '../src/main/mcp/opaqueIds';
import { type ToolContext } from '../src/main/mcp/toolbox';
import { MailTools } from '../src/main/mcp/toolsMail';
import { type McpAccess } from '../src/shared/mcp';
import { McpToolError } from '../src/shared/mcpErrors';

function mailAccess(patch: Partial<McpAccess> = {}): McpAccess {
    return {
        enabled: true,
        allowTitles: true,
        allowMailRead: true,
        allowMailSend: true,
        allowMailMark: true,
        allowMailArrange: true,
        allowMailAttachments: true,
        ...patch,
    };
}

function context(access: McpAccess = mailAccess()): ToolContext {
    const view: McpCalendarView = {
        account: 'acct',
        revision: 1,
        events: [],
        privacyMode: false,
        sync: { phase: 'ok' },
        version: '1',
        demo: false,
    };
    return {
        view,
        access,
        ids: new OpaqueIds(),
        feed: new ChangeFeed(),
        accessFor: () => access,
        assertActive: () => {},
    };
}

function deps(): MailToolDeps {
    return {
        folders: vi.fn(async () => [
            {
                id: 'folder-inbox',
                distinguishedId: 'inbox',
                name: 'Inbox',
                unreadCount: 3,
                totalCount: 10,
            },
        ]),
        conversations: vi.fn(async () => ({
            conversations: [
                {
                    id: 'conv-1',
                    topic: 'Quarterly plan',
                    senders: ['Alice'],
                    senderEmail: 'alice@example.test',
                    preview: 'Can we meet?',
                    lastDelivery: '2026-10-16T09:00:00.000Z',
                    messageCount: 2,
                    unreadCount: 1,
                    hasAttachments: false,
                    importance: 'Normal',
                    isFlagged: false,
                    isProtected: false,
                    categories: [],
                    itemRefs: [],
                },
            ],
            totalInView: 1,
            hasMore: false,
        })),
        thread: vi.fn(async () => ({
            id: 'conv-1',
            totalMessageCount: 1,
            messages: [
                {
                    ref: { id: 'msg-1', changeKey: 'ck-1' },
                    itemClass: 'IPM.Note',
                    subject: 'Quarterly plan',
                    from: { name: 'Alice', email: 'alice@example.test' },
                    to: [],
                    cc: [],
                    bcc: [],
                    hiddenRecipientCount: 0,
                    received: '2026-10-16T09:00:00.000Z',
                    isRead: false,
                    isDraft: false,
                    importance: 'Normal',
                    bodyHtml: '<p>Hello <b>world</b></p>',
                    preview: 'Hello world',
                    attachments: [],
                    categories: [],
                    isFlagged: false,
                    isProtected: false,
                },
            ],
        })),
        message: vi.fn(async (): Promise<undefined> => undefined),
        updateItems: vi.fn(async (targets: Array<{ id: string }>) => targets),
        moveItems: vi.fn(async (refs: Array<{ id: string }>) =>
            refs.map((ref) => ({ ok: true as const, ref })),
        ),
        search: vi.fn(async () => ({
            page: {
                conversations: [],
                moreAvailable: false,
                searchTerms: [],
                refiners: [],
                offset: 0,
            },
            sessionId: 's1',
        })),
        attachment: vi.fn(async () => Buffer.from('file-data')),
        send: vi.fn(async () => ({ sent: true })),
    };
}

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
        testDeps.send = vi.fn(async () => ({ sent: false, cancelled: true }));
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
        expect(marked).toMatchObject({ updated: 1, requested: 1 });
        const attachment = await tools
            .handle('get_mail_attachment', { attachment_id: 'unknown' }, context())
            .catch((error: unknown) => error);
        expect(attachment).toBeInstanceOf(McpToolError);
    });
});
