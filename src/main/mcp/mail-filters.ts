import { normalizeEmail } from '../../shared/email';
import { optionalBoolean, optionalString, parseBound, stringList } from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';
import { type SearchQueryInput } from '../owa/mail-search-payloads';
import { type MailConversation, type MailConversationPage } from '../owa/mail-types';

import { senderOf } from './mail-format';
import { type FolderRef } from './mail-handles';
import { type MailToolDeps } from './mail-tool-types';

export function mailOnly(args: Record<string, unknown>) {
    const only = optionalString(args, 'only', 30);
    if (only !== undefined && !['people', 'systems', 'awaiting_reply'].includes(only))
        throw new McpToolError('invalid_argument', 'Invalid mail filter.');
    return only;
}

export function mailSince(args: Record<string, unknown>) {
    const value = optionalString(args, 'since', 40);
    if (value === undefined) return;
    try {
        return parseBound(value, 'since');
    } catch {
        throw new McpToolError('invalid_argument', 'Use a local date or ISO timestamp for since.');
    }
}

function delivery(c: MailConversation) {
    return Date.parse(c.lastDelivery ?? '');
}

// Match by Exchange conversation id, never by topic. Outside the known coverage
// of Sent Items we cannot confidently say a conversation still needs a reply.
function pendingReply(sent: MailConversationPage) {
    const latest = new Map<string, number>();
    let oldest = Infinity;
    for (const c of sent.conversations) {
        const time = delivery(c);
        if (!Number.isFinite(time)) {
            // An undated reply makes its own conversation inconclusive.
            latest.set(c.id, Infinity);
            continue;
        }
        oldest = Math.min(oldest, time);
        latest.set(c.id, Math.max(time, latest.get(c.id) ?? -Infinity));
    }
    return (c: MailConversation) => {
        const received = delivery(c);
        return (
            Number.isFinite(received) &&
            (!sent.hasMore || received > oldest) &&
            received > (latest.get(c.id) ?? -Infinity)
        );
    };
}

export async function filterMail(
    conversations: MailConversation[],
    deps: Pick<MailToolDeps, 'conversations'>,
    options: { only?: string; since?: number; accountId?: string },
) {
    const { only, since, accountId } = options;
    const matches = conversations.filter(
        (c) =>
            (since === undefined || delivery(c) >= since) &&
            (!only || senderOf(c).automated === (only === 'systems')),
    );
    if (only !== 'awaiting_reply' || !matches.length) return matches;
    const sent = await deps.conversations('sentitems', undefined, false, 50, accountId);
    return matches.filter(pendingReply(sent));
}

export function searchQuery(
    args: Record<string, unknown>,
    source?: FolderRef,
    old?: SearchQueryInput,
) {
    return {
        text: optionalString(args, 'query', 200) ?? old?.text ?? '',
        folder: source?.id,
        from:
            args.from === undefined && old
                ? old.from
                : stringList(args, 'from', 20).map(normalizeEmail),
        hasAttachments: optionalBoolean(args, 'has_attachments') ?? old?.hasAttachments,
        receivedFrom: optionalString(args, 'since', 40) ?? old?.receivedFrom,
        receivedTo: optionalString(args, 'until', 40) ?? old?.receivedTo,
    };
}

// Count raw rows, including those filtered out locally or missing a conversation id.
export function listProgress(page: MailConversationPage, previous: number, key?: string) {
    const position = page.indexedOffset ?? previous + (page.rowCount ?? page.conversations.length);
    const more = page.totalInView === undefined ? page.hasMore : position < page.totalInView;
    const continuation = more && page.nextCursor !== key ? page.nextCursor : undefined;
    return { position, more, continuation };
}
