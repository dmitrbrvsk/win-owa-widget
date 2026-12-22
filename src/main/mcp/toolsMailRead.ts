// Mail MCP read tools: folders, list, thread, message, search, digest.
import { checkKeys, optionalBoolean, optionalInt, optionalString } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { searchBounds } from '../owa/mailSearchPayloads';
import { type MailConversation } from '../owa/mailTypes';

import { messagePage, threadPage } from './mailContent';
import { filterMail, listProgress, mailOnly, mailSince, searchQuery } from './mailFilters';
import { MailFolderPages } from './mailFolderPages';
import { conversationJson, senderOf, systemGroups } from './mailFormat';
import { ALL_FOLDERS, type FolderRef, INBOX, type MailHandles } from './mailHandles';
import { type MailToolDeps } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { chooseAccount } from './toolCommon';

const LIST_FILTERS = ['folder', 'unread_only', 'only', 'since', 'limit'];
const READ_DENIED = 'Reading mail is turned off in OWA Widget MCP settings.';

function account(args: Record<string, unknown>, ctx: ToolContext) {
    return chooseAccount(
        ctx,
        'allowMailRead',
        READ_DENIED,
        optionalString(args, 'account_id', 100),
    );
}

function sameFolder(a?: FolderRef, b?: FolderRef) {
    return (a?.id ?? 'inbox') === (b?.id ?? 'inbox');
}

function losses(page: { rowCount?: number; conversations: MailConversation[] }, matched: number) {
    const invalid = (page.rowCount ?? page.conversations.length) - page.conversations.length;
    return {
        skipped_not_matching: page.conversations.length - matched,
        ...(invalid > 0 && { skipped_invalid: invalid, truncated: true }),
    };
}

export class MailReadTools {
    private readonly folderPages: MailFolderPages;
    constructor(
        private readonly deps: Pick<
            MailToolDeps,
            'folders' | 'conversations' | 'thread' | 'message' | 'search' | 'endSearch'
        >,
        private readonly handles: MailHandles,
    ) {
        this.folderPages = new MailFolderPages(handles);
    }

    async listFolders(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['account_id', 'limit', 'cursor']);
        return this.folderPages.list(args, account(args, ctx), this.deps);
    }

    private async listOptions(args: Record<string, unknown>, accountId?: string) {
        const cursor = optionalString(args, 'cursor', 200);
        const previous =
            cursor === undefined ? undefined : this.handles.get(accountId, 'list', cursor);
        const source = await this.source(args, accountId, previous?.source);
        const unreadOnly = optionalBoolean(args, 'unread_only') ?? previous?.unreadOnly ?? false;
        if (
            previous &&
            (unreadOnly !== previous.unreadOnly || !sameFolder(source, previous.source))
        )
            throw new McpToolError(
                'invalid_argument',
                'Keep the same folder and unread filter with a cursor.',
            );
        const only = mailOnly(args) ?? previous?.only;
        const since = mailSince(args) ?? previous?.since;
        const limit = optionalInt(args, 'limit', 1, 50) ?? previous?.limit ?? 20;
        return {
            source,
            unreadOnly,
            only,
            since,
            limit,
            key: previous?.key,
            position: previous?.position ?? 0,
        };
    }

    async listMail(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, [...LIST_FILTERS, 'cursor', 'account_id']);
        const accountId = account(args, ctx);
        const options = await this.listOptions(args, accountId);
        const { source, unreadOnly, only, since, limit, key } = options;
        const page = await this.deps.conversations(source?.id, key, unreadOnly, limit, accountId);
        const matches = await filterMail(page.conversations, this.deps, { accountId, since, only });
        const { position, more, continuation } = listProgress(page, options.position, key);
        return {
            threads: matches
                .slice(0, limit)
                .map((c) => conversationJson(c, this.handles, accountId, source)),
            total_in_view: page.totalInView,
            more_available: more,
            ...(more && !continuation && { truncated: true }),
            ...(continuation
                ? {
                      next_cursor: this.handles.put(accountId, 'list', {
                          ...options,
                          position,
                          key: continuation,
                      }),
                  }
                : {}),
            ...losses(page, matches.length),
        };
    }

    getThread(args: Record<string, unknown>, ctx: ToolContext) {
        return threadPage(args, account(args, ctx), this.deps, this.handles);
    }

    getMessage(args: Record<string, unknown>, ctx: ToolContext) {
        return messagePage(args, account(args, ctx), this.deps, this.handles);
    }

    private async source(args: Record<string, unknown>, accountId?: string, previous?: FolderRef) {
        const raw = optionalString(args, 'folder', 200);
        if (!raw) return previous;
        const folder = this.handles.folder(accountId, raw);
        // Resolve search suggestions only when used, in the same mailbox as the search.
        if (folder.fromSearch) {
            folder.system = await this.folderPages.systemFor(accountId, folder.id, this.deps);
            folder.fromSearch = false;
        }
        return folder;
    }

    private async searchOptions(args: Record<string, unknown>, ctx: ToolContext) {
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
        const cursor = optionalString(args, 'cursor', 200);
        const previous =
            cursor === undefined ? undefined : this.handles.get(accountId, 'search', cursor);
        const limit = optionalInt(args, 'limit', 1, 50) ?? previous?.limit ?? 25;
        const only = mailOnly(args) ?? previous?.only;
        const old = previous?.query;
        const source =
            optionalString(args, 'folder', 200)?.trim().toLowerCase() === 'all'
                ? ALL_FOLDERS
                : await this.source(args, accountId, previous?.source);
        const query = searchQuery(args, source, old);
        if (previous && (JSON.stringify(query) !== JSON.stringify(old) || only !== previous.only))
            throw new McpToolError(
                'invalid_argument',
                'Use the same search filters with a cursor.',
            );
        try {
            searchBounds(query.receivedFrom, query.receivedTo);
        } catch {
            throw new McpToolError('invalid_argument', 'Invalid search date or date range.');
        }
        const offset = previous?.offset ?? 0;
        if (cursor) this.handles.consumeSearch(cursor);
        return { accountId, limit, offset, only, source, query, sessionId: previous?.sessionId };
    }

    async searchMail(args: Record<string, unknown>, ctx: ToolContext) {
        const { accountId, limit, offset, only, source, query, sessionId } =
            await this.searchOptions(args, ctx);
        const result = await this.deps.search(query, offset, limit, accountId, sessionId);
        const advanced = result.page.rowCount;
        const more = result.page.moreAvailable && advanced > 0;
        let matches: MailConversation[];
        try {
            matches = await filterMail(result.page.conversations, this.deps, { only, accountId });
            ctx.assertActive();
        } catch (error) {
            // The caller never received a continuation. Close only a session left open by search().
            if (more) await this.deps.endSearch(result.sessionId, accountId).catch(() => {});
            throw error;
        }
        const next = more
            ? this.handles.put(accountId, 'search', {
                  query,
                  only,
                  source,
                  sessionId: result.sessionId,
                  limit,
                  offset: offset + advanced,
              })
            : undefined;
        return {
            searched_folder: source ? (source.name ?? source.system) : INBOX.system,
            threads: matches.map((c) => conversationJson(c, this.handles, accountId, source)),
            more_available: result.page.moreAvailable,
            ...losses(result.page, matches.length),
            ...(result.page.moreAvailable && !more && { truncated: true }),
            ...(next ? { next_cursor: next } : {}),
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
                        folder_id: refiner.folderId
                            ? this.handles.put(accountId, 'folder', {
                                  id: refiner.folderId,
                                  fromSearch: true,
                              })
                            : undefined,
                        count: refiner.count,
                    };
                return {
                    kind: 'attachments',
                    has_attachment: refiner.hasAttachment,
                    count: refiner.count,
                };
            }),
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
        const awaiting = await filterMail(recentPage.conversations, this.deps, {
            only: 'awaiting_reply',
            since,
            accountId,
        });
        const project = (c: MailConversation) => conversationJson(c, this.handles, accountId);
        return {
            unread_from_people: people.slice(0, limit).map(project),
            awaiting_reply: awaiting.slice(0, limit).map(project),
            unread_from_systems: systemGroups(unread, this.handles, accountId),
            note: 'Heuristic based on recent inbox and sent conversations. Missing or older mail can affect the result.',
        };
    }
}
