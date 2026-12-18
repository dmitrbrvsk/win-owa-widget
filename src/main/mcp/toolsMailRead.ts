// Mail MCP read tools: folders, list, thread, message, search, digest.
import { normalizeEmail } from '../../shared/email';
import {
    checkKeys,
    optionalBoolean,
    optionalInt,
    optionalString,
    stringList,
} from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import {
    type MailConversation,
    type MailConversationPage,
    type MailThread,
} from '../owa/mailTypes';

import { conversationJson, messageJson, senderOf } from './mailFormat';
import { type MailHandles } from './mailHandles';
import { type MailSearchResult, type MailToolDeps } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { chooseAccount, toolMetadata } from './toolCommon';

const READ_DENIED = 'Reading mail is turned off in OWA Widget MCP settings.';
export const MAX_TOTAL_CHARS = 40_000;

function meta(ctx: ToolContext) {
    return { metadata: toolMetadata(ctx), mode: 'mail' };
}

function account(args: Record<string, unknown>, ctx: ToolContext) {
    return chooseAccount(
        ctx,
        'allowMailRead',
        READ_DENIED,
        optionalString(args, 'account_id', 100),
    );
}

/** Counts the conversations a `only` filter leaves out. */
function skippedByFilter(page: MailConversationPage, only: string | undefined): number {
    if (!only) return 0;
    const wanted = only === 'systems';
    return page.conversations.filter((c) => senderOf(c).automated !== wanted).length;
}

function threadJson(thread: MailThread, handle: (raw: string) => string) {
    let remaining = MAX_TOTAL_CHARS;
    const messages = thread.messages.map((message) => {
        const out = messageJson(message, remaining, handle);
        remaining = Math.max(0, remaining - out.used);
        return out.json;
    });
    return { total_messages: thread.totalMessageCount, messages };
}

function systemGroups(unread: readonly MailConversation[], handle: (raw: string) => string) {
    const systems = new Map<
        string,
        { sender: string; conversations: number; unread: number; latest: MailConversation }
    >();
    for (const conversation of unread.filter((c) => senderOf(c).automated)) {
        const sender = senderOf(conversation);
        const key = sender.name ?? sender.email ?? 'unknown';
        const entry = systems.get(key);
        if (entry) {
            entry.conversations += 1;
            entry.unread += conversation.unreadCount;
        } else {
            systems.set(key, {
                sender: key,
                conversations: 1,
                unread: conversation.unreadCount,
                latest: conversation,
            });
        }
    }
    return [...systems.values()]
        .toSorted((a, b) => b.unread - a.unread)
        .slice(0, 15)
        .map((entry) => ({
            sender: entry.sender.slice(0, 120),
            conversations: entry.conversations,
            unread: entry.unread,
            latest_subject: entry.latest.topic.slice(0, 300),
            latest_thread_id: handle(entry.latest.id),
        }));
}

export class MailReadTools {
    constructor(
        private readonly deps: Pick<
            MailToolDeps,
            'folders' | 'conversations' | 'thread' | 'message' | 'search'
        >,
        private readonly handles: MailHandles,
    ) {}

    private handle(raw: string): string {
        return this.handles.handle(raw);
    }

    async listFolders(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['account_id']);
        const accountId = account(args, ctx);
        const folders = await this.deps.folders(accountId);
        return {
            folders: folders.map((folder) => ({
                folder_id: this.handle(folder.id),
                name: folder.name.slice(0, 120),
                ...(folder.distinguishedId ? { system: folder.distinguishedId } : {}),
                unread: folder.unreadCount,
                total: folder.totalCount,
                ...(folder.parentId ? { parent_id: this.handle(folder.parentId) } : {}),
            })),
            ...meta(ctx),
        };
    }

    async listMail(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, [
            'folder',
            'unread_only',
            'only',
            'since',
            'limit',
            'cursor',
            'account_id',
        ]);
        const accountId = account(args, ctx);
        const folderRaw = optionalString(args, 'folder', 200);
        const folder = folderRaw ? (this.handles.resolve(folderRaw) ?? folderRaw) : undefined;
        const unreadOnly = optionalBoolean(args, 'unread_only') ?? false;
        const only = optionalString(args, 'only', 30);
        if (only && !['people', 'systems', 'awaiting_reply'].includes(only))
            throw new McpToolError(
                'invalid_argument',
                'only must be people, systems or awaiting_reply',
            );
        const limit = optionalInt(args, 'limit', 1, 50) ?? 20;
        const cursorRaw = optionalString(args, 'cursor', 200);
        const cursor = cursorRaw ? this.handles.resolve(cursorRaw) : undefined;
        const page = await this.deps.conversations(
            folder,
            cursor,
            unreadOnly,
            limit + 1,
            accountId,
        );
        return {
            threads: page.conversations
                .slice(0, limit)
                .map((c) => conversationJson(c, (raw) => this.handle(raw))),
            total_in_view: page.totalInView,
            ...(page.hasMore && page.nextCursor
                ? { next_cursor: this.handle(page.nextCursor) }
                : {}),
            skipped_not_matching: skippedByFilter(page, only),
            ...meta(ctx),
        };
    }

    async getThread(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['thread_id', 'max_messages', 'account_id']);
        const accountId = account(args, ctx);
        const raw = optionalString(args, 'thread_id', 200);
        const conversationId = raw ? this.handles.resolve(raw) : undefined;
        if (!conversationId)
            throw new McpToolError(
                'not_found',
                'Unknown thread_id; call list_mail or search_mail again.',
            );
        const maxMessages = optionalInt(args, 'max_messages', 1, 20) ?? 10;
        const thread = await this.deps.thread(conversationId, maxMessages, accountId);
        return {
            thread_id: this.handle(conversationId),
            ...threadJson(thread, (rawId) => this.handle(rawId)),
            ...meta(ctx),
        };
    }

    resolveMessageId(raw: string | undefined): { id: string; changeKey?: string } | undefined {
        const resolved = raw ? this.handles.resolve(raw) : undefined;
        if (!resolved) return undefined;
        const [id, changeKey] = resolved.split('|', 2);
        return id ? { id, ...(changeKey ? { changeKey } : {}) } : undefined;
    }

    async getMessage(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['message_id', 'account_id']);
        const accountId = account(args, ctx);
        const ref = this.resolveMessageId(optionalString(args, 'message_id', 300));
        if (!ref)
            throw new McpToolError('not_found', 'Unknown message_id; call get_mail_thread again.');
        const message = await this.deps.message(ref, accountId);
        if (!message)
            throw new McpToolError(
                'not_found',
                'Message not found; it may have been moved or deleted.',
            );
        const out = messageJson(message, MAX_TOTAL_CHARS, (raw) => this.handle(raw));
        return { ...out.json, ...meta(ctx) };
    }

    async searchMail(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, [
            'query',
            'from',
            'since',
            'until',
            'has_attachments',
            'folder',
            'only',
            'limit',
            'cursor',
            'account_id',
        ]);
        const accountId = account(args, ctx);
        const query = optionalString(args, 'query', 200) ?? '';
        const folderRaw = optionalString(args, 'folder', 200);
        const folder = folderRaw ? (this.handles.resolve(folderRaw) ?? folderRaw) : undefined;
        const limit = optionalInt(args, 'limit', 1, 50) ?? 25;
        const result = await this.deps.search(
            {
                text: query,
                folder,
                from: stringList(args, 'from', 20).map(normalizeEmail),
                hasAttachments: optionalBoolean(args, 'has_attachments'),
                receivedFrom: optionalString(args, 'since', 40),
                receivedTo: optionalString(args, 'until', 40),
            },
            0,
            limit,
            accountId,
        );
        return this.searchResultJson(result, ctx);
    }

    private searchResultJson(result: MailSearchResult, ctx: ToolContext) {
        const handle = (raw: string) => this.handle(raw);
        return {
            threads: result.page.conversations.map((c) => conversationJson(c, handle)),
            more_available: result.page.moreAvailable,
            search_terms: result.page.searchTerms,
            suggested_filters: result.page.refiners.map((refiner) => {
                if (refiner.kind === 'sender')
                    return {
                        kind: 'sender',
                        email: refiner.email,
                        name: refiner.name,
                        count: refiner.count,
                    };
                if (refiner.kind === 'folder')
                    return {
                        kind: 'folder',
                        folder_id: refiner.folderId ? handle(refiner.folderId) : undefined,
                        count: refiner.count,
                    };
                return {
                    kind: 'attachments',
                    has_attachment: refiner.hasAttachment,
                    count: refiner.count,
                };
            }),
            ...meta(ctx),
        };
    }

    async digest(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['limit', 'awaiting_days', 'account_id']);
        const accountId = account(args, ctx);
        const limit = optionalInt(args, 'limit', 1, 30) ?? 10;
        const days = optionalInt(args, 'awaiting_days', 1, 30) ?? 7;
        const unreadPage = await this.deps.conversations('inbox', undefined, true, 50, accountId);
        const recentPage = await this.deps.conversations('inbox', undefined, false, 50, accountId);
        const unread = unreadPage.conversations;
        const people = unread.filter((c) => !senderOf(c).automated);
        const since = Date.now() - days * 86_400_000;
        const awaiting = recentPage.conversations.filter(
            (c) =>
                !senderOf(c).automated &&
                (c.lastDelivery ? Date.parse(c.lastDelivery) : 0) >= since,
        );
        const handle = (raw: string) => this.handle(raw);
        return {
            unread_from_people: people.slice(0, limit).map((c) => conversationJson(c, handle)),
            awaiting_reply: awaiting.slice(0, limit).map((c) => conversationJson(c, handle)),
            unread_from_systems: systemGroups(unread, handle),
            note: 'People/system split and awaiting_reply are heuristics; say so if it matters.',
            ...meta(ctx),
        };
    }
}
