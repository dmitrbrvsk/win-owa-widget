import { vi } from 'vitest';

import { type McpCalendarView } from '../src/main/mcp/catalog-projection';
import { ChangeFeed } from '../src/main/mcp/change-feed';
import { type MailToolDeps } from '../src/main/mcp/mail-tool-types';
import { OpaqueIds } from '../src/main/mcp/opaque-ids';
import { type ToolContext } from '../src/main/mcp/toolbox';
import { type McpAccess } from '../src/shared/mcp';

export function mailAccess(patch: Partial<McpAccess> = {}): McpAccess {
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

export function context(access: McpAccess = mailAccess()): ToolContext {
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

export function deps(): MailToolDeps {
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
                    itemRefs: [{ id: 'msg-1', changeKey: 'ck-1' }, { id: 'msg-2' }],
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
                    parentFolderId: 'folder-inbox',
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
                rowCount: 0,
            },
            sessionId: 's1',
        })),
        endSearch: vi.fn(async () => {}),
        attachment: vi.fn(async () => Buffer.from('file-data')),
        approve: vi.fn(async () => {}),
        send: vi.fn(async () => {}),
    };
}
