import { htmlToText } from '../shared/html-text';
import {
    MAIL_BODY_LIMIT,
    MAIL_PAGE_SIZE,
    type MailCheck,
    type MailFilter,
    type MailFolderView,
    type MailMessage,
    mailOffset,
    type MailPage,
    type MailThreadView,
} from '../shared/mail';
import { oneLine } from '../shared/text';

import { type MessageHandle } from './mcp/mail-handles';
import { messageHandle } from './mcp/mail-messages';
import { SYSTEM_FOLDERS, WHOLE_MAILBOX } from './owa/mail-payloads';
import { type MailAddress, type MailMessage as Item } from './owa/mail-types';
import { type MailOperations } from './mail-service';

const THREAD_LIMIT = 20;

export async function folderList(client: MailOperations): Promise<MailFolderView[]> {
    const folders = await client.folders();
    const seen = new Set<string>();
    const result: MailFolderView[] = [];
    for (const f of folders) {
        const id = SYSTEM_FOLDERS.find((name) => name === f.distinguishedId) ?? f.id;
        if (seen.has(id) || id === WHOLE_MAILBOX || f.distinguishedId === WHOLE_MAILBOX) continue;
        seen.add(id);
        result.push({
            id,
            ...(id !== f.id && { exchangeId: f.id }),
            name: oneLine(f.name, 256),
            unread: f.unreadCount,
        });
    }
    return result;
}

async function searchPage(client: MailOperations, folder: string, text: string, cursor?: string) {
    const offset = mailOffset(Number(cursor ?? 0));
    const { page, sessionId } = await client.search(
        { folder, text, from: [] },
        offset,
        MAIL_PAGE_SIZE,
    );
    // A user can close the window or switch folders at any point. Do not retain server sessions.
    const more = page.moreAvailable && page.rowCount > 0;
    if (more) await client.endSearch(sessionId).catch(() => {});
    const next = offset + page.rowCount;
    return {
        conversations: page.conversations,
        nextCursor: more && next <= 10_000 ? String(next) : undefined,
    };
}

export async function conversationList(
    client: MailOperations,
    folder: string,
    query: string,
    cursor?: string,
    filter: MailFilter = 'all',
): Promise<MailPage> {
    const page = query
        ? await searchPage(client, folder, query, cursor)
        : await client.conversations(folder, cursor, filter, MAIL_PAGE_SIZE);
    return {
        cursor: page.nextCursor === cursor ? undefined : page.nextCursor,
        messages: page.conversations.map((c) => ({
            id: c.id,
            changeKey: '',
            subject: oneLine(c.topic, 500),
            from: { name: oneLine(c.senders[0] ?? '', 200), address: c.senderEmail ?? '' },
            received: c.lastDelivery ?? '',
            isRead: c.unreadCount === 0,
            isFlagged: c.isFlagged,
            isImportant: c.importance === 'High',
            hasAttachments: c.hasAttachments,
            count: c.messageCount,
            preview: oneLine(c.preview, 240),
        })),
    };
}

export async function inboxCheck(client: MailOperations): Promise<MailCheck> {
    const folders = await folderList(client);
    const page = await conversationList(client, 'inbox', '', undefined, 'unread');
    return {
        unread: folders.find((folder) => folder.id === 'inbox')?.unread ?? 0,
        items: page.messages,
    };
}

const address = (a?: MailAddress) => ({ name: a?.name ?? '', address: a?.email ?? '' });

/** The text of a letter; the addresses of its links take only the room the text leaves. */
function bodyOf({ bodyHtml, preview }: Item) {
    if (!bodyHtml) return preview;
    const spare = MAIL_BODY_LIMIT - htmlToText(bodyHtml).length;
    return htmlToText(bodyHtml, { linkBudget: spare });
}

function toMessage(item: Item): MailMessage {
    const body = bodyOf(item);
    const files = item.attachments.filter((file) => !file.isItemAttachment);
    return {
        id: item.ref.id,
        changeKey: item.ref.changeKey ?? '',
        subject: item.subject,
        from: address(item.from),
        received: item.received ?? item.sent ?? '',
        isRead: item.isRead,
        isFlagged: item.isFlagged,
        parentFolderId: item.parentFolderId,
        body: body.slice(0, MAIL_BODY_LIMIT),
        truncated: item.bodyTruncated || body.length > MAIL_BODY_LIMIT,
        to: item.to.map(address),
        cc: item.cc.map(address),
        replyTo: item.replyTo?.map(address) ?? [],
        replyToIncomplete: item.replyTo?.length === 0,
        recipientsIncomplete: item.hiddenRecipientCount > 0,
        isDraft: item.isDraft,
        hasAttachments: item.attachments.length > 0 || !!item.attachmentsIncomplete,
        attachmentsIncomplete:
            item.attachmentsIncomplete || files.length !== item.attachments.length,
        attachments: files.map(({ id, name, size, contentType }) => ({
            id,
            name: oneLine(name, 256),
            size,
            contentType,
        })),
    };
}

async function fetchMessage(client: MailOperations, id: string) {
    const item = await client.message({ id });
    if (!item) throw new Error('Письмо недоступно / Message unavailable');
    return item;
}

export async function expandedMessage(client: MailOperations, id: string) {
    return toMessage(await fetchMessage(client, id));
}

/** The message as the send confirmation describes it, read right before asking. */
export async function originalMessage(client: MailOperations, id: string): Promise<MessageHandle> {
    return messageHandle(await fetchMessage(client, id));
}

export async function conversation(
    client: MailOperations,
    id: string,
    includeDeleted: boolean,
): Promise<MailThreadView> {
    const thread = await client.thread(id, THREAD_LIMIT, includeDeleted);
    // Exchange may return only the first body or omit file metadata in a thread.
    // Fetch individual details on demand, without triggering a request per message.
    const messages = thread.messages.slice(0, THREAD_LIMIT).map((item) => ({
        ...toMessage(item),
        canExpand: !!(item.attachmentsIncomplete || item.bodyTruncated || !item.bodyHtml),
    }));
    return {
        messages,
        incomplete: thread.incomplete || thread.totalMessageCount > messages.length,
        ...(thread.totalMessageCount > THREAD_LIMIT && { hasOlder: true }),
    };
}
