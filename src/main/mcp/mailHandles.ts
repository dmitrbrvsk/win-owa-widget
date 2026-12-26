// One bounded set of opaque references per MCP session. A folder, message or cursor
// must never be accepted in place of another kind or in another mailbox.
import { randomUUID } from 'node:crypto';

import { type ParsedPeriod } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { folderTarget, SYSTEM_FOLDERS, WHOLE_MAILBOX } from '../owa/mailPayloads';
import { type SearchQueryInput } from '../owa/mailSearchPayloads';
import { type MailConversation, type MailFolder, type MailItemRef } from '../owa/mailTypes';

export interface MessageHandle {
    ref: MailItemRef;
    sender: string;
    replyTo: string[];
    subject: string;
    recipients: string[];
    incomplete: boolean;
    conversationId?: string;
    received?: string;
    excerpt: string;
    files: string[];
    fileCount: number;
    hasFiles?: boolean;
    attachmentList: string;
    bodyHash: string;
}

export interface FolderRef {
    id: string;
    name?: string;
    system?: string;
    fromSearch?: boolean;
}

export const INBOX: FolderRef = { id: 'inbox', system: 'inbox' };
export const ALL_FOLDERS: FolderRef = { id: WHOLE_MAILBOX, name: 'all' };

interface Values {
    scheduled: string;
    unanswered: { key: string; from: number; to: number; position: number };
    commitments:
        | { page: Record<string, unknown> }
        | {
              key: string;
              range: ParsedPeriod;
              position: number;
          };
    folder: FolderRef;
    thread: Pick<
        MailConversation,
        'id' | 'itemRefs' | 'topic' | 'messageCount' | 'invalidItemRefs'
    > & {
        source: FolderRef;
    };
    threadPage: { threadId: string; position: number; limit: number; prefix: string };
    message: MessageHandle;
    attachment: string;
    list: {
        key: string;
        position: number;
        source?: FolderRef;
        unreadOnly: boolean;
        only?: string;
        since?: number;
        limit: number;
    };
    folders: { snapshot: string; offset: number; limit: number };
    search: {
        source?: FolderRef;
        query: SearchQueryInput;
        only?: string;
        sessionId: string;
        offset: number;
        limit: number;
    };
}

interface Entry {
    account?: string;
    kind: keyof Values;
    value: Values[keyof Values];
    timer?: NodeJS.Timeout;
}
export class MailHandles {
    private readonly entries = new Map<string, Entry>();
    private cleanup = Promise.resolve();

    constructor(
        private readonly endSearch?: (session: string, account?: string) => Promise<void>,
    ) {}

    private remove(id: string, finish = true) {
        const entry = this.entries.get(id);
        if (!entry) throw new McpToolError('not_found', 'Expired mail cursor.');
        this.entries.delete(id);
        if (entry.kind === 'search') {
            clearTimeout(entry.timer);
            const search = entry.value as Values['search'];
            // Closing a session can retire more searches than the account's concurrency limit.
            if (finish) {
                this.cleanup = this.cleanup
                    .then(() => this.endSearch?.(search.sessionId, entry.account))
                    .catch(() => {});
            }
        }
    }

    consumeSearch(id: string) {
        this.remove(id, false);
    }

    close() {
        for (const key of this.entries.keys()) this.remove(key);
    }

    put<K extends keyof Values>(account: string | undefined, kind: K, value: Values[K]): string {
        const id = randomUUID();
        const entry: Entry = { account, kind, value };
        if (kind === 'search') entry.timer = setTimeout(() => this.remove(id), 5 * 60_000).unref();
        this.entries.set(id, entry);
        if (this.entries.size > 2000) this.remove(this.entries.keys().next().value!);
        return id;
    }

    updateRefs(account: string | undefined, updated: MailItemRef[]) {
        const byId = new Map(updated.map((ref) => [ref.id, ref]));
        const current = (ref: MailItemRef) => byId.get(ref.id) ?? ref;
        for (const entry of this.entries.values()) {
            if (entry.account !== account) continue;
            if (entry.kind === 'thread') {
                const thread = entry.value as Values['thread'];
                thread.itemRefs = thread.itemRefs.map(current);
            } else if (entry.kind === 'message') {
                const message = entry.value as MessageHandle;
                message.ref = current(message.ref);
            }
        }
    }

    owner(id: unknown) {
        return typeof id === 'string' ? this.entries.get(id)?.account : undefined;
    }

    get<K extends keyof Values>(account: string | undefined, kind: K, id?: string): Values[K] {
        const entry = id ? this.entries.get(id) : undefined;
        if (entry?.kind !== kind || entry.account !== account)
            throw new McpToolError(
                'not_found',
                kind === 'attachment'
                    ? 'Expired attachment. After a permission change, repeat list_mail and get_mail_thread to get a new attachment_id.'
                    : `Unknown or expired mail ${kind} reference.`,
            );
        return entry.value as Values[K];
    }

    folderHandle(account: string | undefined, folder: MailFolder, previous?: string) {
        const existing = previous && this.entries.get(previous);
        if (previous && existing && existing.kind === 'folder' && existing.account === account) {
            // Refresh frequently used parent handles before the next page evicts them.
            this.entries.delete(previous);
            this.entries.set(previous, existing);
            return previous;
        }
        return this.put(account, 'folder', {
            id: folder.id,
            name: folder.name,
            system: folder.distinguishedId,
        });
    }

    folder(account: string | undefined, value: string): FolderRef {
        const alias = folderTarget(value);
        if (SYSTEM_FOLDERS.some((key) => key === alias))
            return { id: alias, name: alias, system: alias };
        return this.get(account, 'folder', value);
    }
}
