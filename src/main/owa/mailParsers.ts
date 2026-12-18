// OWA mail response parsing: folders, conversations, pages, search answers and result lists. Pure.
import { jsonObject as obj } from './boundedJson';
import {
    asArray,
    bool,
    dateStr,
    exchangeType,
    itemRefOf,
    messageOf,
    num,
    str,
} from './mailParsersCore';
import {
    type MailConversation,
    type MailConversationPage,
    type MailFolder,
    type MailItemRef,
    type MailMessage,
    type MailSearchPage,
    type MailSearchRefiner,
    type MailThread,
} from './mailTypes';

const MAIL_CLASS = /^IPF\.Note(\.|$)/;
const SKIP_CLASS = /OutlookHomepage/;

function folderOf(v: unknown): MailFolder | undefined {
    const dict = obj(v);
    if (!dict) return undefined;
    const id = str(dict.FolderId) ?? str(obj(dict.FolderId)?.Id);
    if (!id) return undefined;
    const distinguished = str(dict.DistinguishedFolderId);
    return {
        id,
        distinguishedId: distinguished,
        name: str(dict.DisplayName) ?? distinguished ?? '',
        parentId: str(dict.ParentFolderId),
        unreadCount: num(dict.UnreadCount) ?? 0,
        totalCount: num(dict.TotalCount) ?? 0,
    };
}

function mailFolderOf(v: unknown): MailFolder | undefined {
    const dict = obj(v);
    if (!dict) return undefined;
    const type = exchangeType(dict) ?? 'Folder';
    if (!type.startsWith('Folder')) return undefined;
    const folderClass = str(dict.FolderClass);
    if (folderClass && (!MAIL_CLASS.test(folderClass) || SKIP_CLASS.test(folderClass)))
        return undefined;
    return folderOf(dict);
}

/** Every mail folder found anywhere in the sessiondata tree. */
export function foldersIn(json: unknown): MailFolder[] {
    const seen = new Set<string>();
    const out: MailFolder[] = [];
    const walk = (value: unknown, depth: number) => {
        if (depth > 12) return;
        const dict = obj(value);
        if (dict) {
            const folder = mailFolderOf(dict);
            if (folder && !seen.has(folder.id)) {
                seen.add(folder.id);
                out.push(folder);
            }
            for (const child of Object.values(dict)) walk(child, depth + 1);
            return;
        }
        for (const child of asArray(value)) walk(child, depth + 1);
    };
    walk(json, 0);
    return out;
}

function conversationOf(v: unknown): MailConversation | undefined {
    const dict = obj(v);
    if (!dict) return undefined;
    const id = str(dict.ConversationId) ?? str(obj(dict.ConversationId)?.Id);
    if (!id) return undefined;
    const refs = asArray(dict.ItemIds)
        .map((item) => itemRefOf(obj(item)?.ItemId ?? item))
        .filter((r): r is MailItemRef => !!r);
    return {
        id,
        topic: str(dict.ConversationTopic) ?? '',
        senders: asArray(dict.UniqueSenders).filter((s): s is string => typeof s === 'string'),
        senderEmail: str(dict.SenderSMTPAddress) ?? str(obj(dict.From)?.EmailAddress),
        preview: str(dict.Preview) ?? '',
        lastDelivery: dateStr(dict.LastDeliveryTime ?? dict.LastDeliveryOrRenewTime),
        messageCount: num(dict.MessageCount) ?? refs.length,
        unreadCount: num(dict.UnreadCount) ?? 0,
        hasAttachments: bool(dict.HasAttachments),
        importance: str(dict.Importance) ?? 'Normal',
        isFlagged: str(dict.FlagStatus) === 'Flagged',
        isProtected: bool(dict.HasIrm),
        categories: asArray(dict.Categories).filter((c): c is string => typeof c === 'string'),
        instanceKey: str(dict.InstanceKey),
        itemRefs: refs,
    };
}

function responseItems(json: unknown): Array<Record<string, unknown>> {
    const body = responseBody(json);
    const messages = obj(body.ResponseMessages);
    return asArray(messages?.Items ?? messages?.ResponseMessages).map((item) => obj(item) ?? {});
}

function responseBody(json: unknown): Record<string, unknown> {
    return obj(obj(json)?.Body) ?? obj(json) ?? {};
}

export function conversationPage(json: unknown, requested: number): MailConversationPage {
    const body = responseBody(json);
    const conversations = asArray(body.Conversations)
        .map(conversationOf)
        .filter((c): c is MailConversation => !!c);
    const total = num(body.TotalConversationsInView);
    const offset = num(body.IndexedOffset);
    const hasMore =
        total === undefined || offset === undefined
            ? conversations.length >= requested
            : offset < total;
    return {
        conversations,
        totalInView: total,
        hasMore,
        nextCursor: hasMore ? conversations.at(-1)?.instanceKey : undefined,
    };
}

export function folderCounts(json: unknown): MailFolder[] {
    const out: MailFolder[] = [];
    for (const message of responseItems(json)) {
        for (const item of asArray(message.Folders)) {
            const folder = folderOf(item);
            if (folder) out.push(folder);
        }
    }
    return out;
}

export function threadOf(json: unknown, conversationId: string): MailThread {
    const item = responseItems(json)[0] ?? {};
    const conversation = obj(item.Conversation) ?? {};
    const messages = asArray(conversation.ConversationNodes)
        .flatMap((node) => asArray(obj(node)?.Items))
        .map(messageOf)
        .filter((m): m is MailMessage => !!m)
        .toSorted((a, b) => (b.received ?? '').localeCompare(a.received ?? ''));
    return {
        id: conversationId,
        messages,
        totalMessageCount: num(conversation.TotalConversationNodesCount) ?? messages.length,
    };
}

export function messagesIn(json: unknown): MailMessage[] {
    return responseItems(json)
        .flatMap((message) => asArray(message.Items))
        .map(messageOf)
        .filter((m): m is MailMessage => !!m);
}

export function updatedRefs(json: unknown): MailItemRef[] {
    const out: MailItemRef[] = [];
    for (const message of responseItems(json)) {
        const first = obj(asArray(message.Items)[0]);
        if (first) {
            const ref = itemRefOf(first.ItemId ?? first);
            if (ref) out.push(ref);
        } else {
            const ref = itemRefOf(message.ItemId);
            if (ref) out.push(ref);
        }
    }
    return out;
}

export type MoveOutcome = { ok: true; ref: MailItemRef } | { ok: false; reason: string };

export function moveResults(json: unknown, count: number): MoveOutcome[] {
    const items = responseItems(json);
    return Array.from({ length: count }, (_, index) => {
        const message = items[index];
        if (!message) return { ok: false as const, reason: 'NoAnswer' };
        const code = str(message.ResponseCode);
        if (code && code !== 'NoError') return { ok: false as const, reason: code };
        const first = obj(asArray(message.Items)[0]);
        const ref = first ? itemRefOf(first.ItemId ?? first) : undefined;
        return ref ? { ok: true as const, ref } : { ok: false as const, reason: 'NoNewId' };
    });
}

function refinerOf(raw: unknown): MailSearchRefiner | undefined {
    const dict = obj(raw);
    if (!dict) return undefined;
    const type = exchangeType(dict) ?? '';
    const count = num(dict.ResultCount) ?? 0;
    if (type.startsWith('PeopleRefinerType') && str(dict.SmtpAddress)) {
        return {
            kind: 'sender',
            name: str(dict.DisplayName) ?? str(dict.SmtpAddress),
            email: str(dict.SmtpAddress),
            count,
        };
    }
    if (type.startsWith('AttachmentRefinerType'))
        return { kind: 'attachments', hasAttachment: bool(dict.HasAttachment), count };
    if (type.startsWith('FolderRefinerType')) {
        return {
            kind: 'folder',
            folderId: str(dict.FolderId) ?? str(obj(dict.FolderId)?.Id),
            count,
        };
    }
    return undefined;
}

export function searchResults(json: unknown, offset: number): MailSearchPage {
    const results = obj(responseBody(json).SearchResults) ?? {};
    return {
        conversations: asArray(results.Conversations)
            .map(conversationOf)
            .filter((c): c is MailConversation => !!c),
        moreAvailable: bool(results.MoreResultsAvailable),
        searchTerms: asArray(results.SearchTerms).filter((t): t is string => typeof t === 'string'),
        refiners: asArray(results.SearchRefiners)
            .map(refinerOf)
            .filter((r): r is MailSearchRefiner => !!r),
        offset,
    };
}
