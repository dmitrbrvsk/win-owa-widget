// Mail tool JSON formatting and sender heuristics. Pure functions over mail models.
import { oneLine } from '../../shared/text';
import { type MailConversation } from '../owa/mail-types';

import { type FolderRef, INBOX, type MailHandles } from './mail-handles';

// Match a service account, not a person's surname or the domain hosting their mail.
const SYSTEM_SENDER =
    /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|jira|confluence|gitlab|github|bitbucket|jenkins|notifications?|robot|tracker)(?:$|[-_.+])/i;
export function looksAutomated(name: string | undefined, email: string | undefined): boolean {
    return SYSTEM_SENDER.test(email?.split('@', 1)[0] ?? name ?? '');
}

export function senderOf(conversation: MailConversation) {
    const name = conversation.senders[0];
    const email = conversation.senderEmail;
    return { name, email, automated: looksAutomated(name, email) };
}

export function systemGroups(
    unread: readonly MailConversation[],
    handles: MailHandles,
    accountId?: string,
) {
    const systems = new Map<
        string,
        {
            sender: string;
            email?: string;
            conversations: number;
            unread: number;
            latest: MailConversation;
        }
    >();
    for (const conversation of unread.filter((c) => senderOf(c).automated)) {
        const sender = senderOf(conversation);
        const key = sender.email?.toLowerCase() ?? sender.name ?? 'unknown';
        const entry = systems.get(key);
        if (entry) {
            entry.conversations += 1;
            entry.unread += conversation.unreadCount;
        } else {
            systems.set(key, {
                sender: sender.name ?? key,
                email: sender.email,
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
            email: entry.email?.slice(0, 254),
            conversations: entry.conversations,
            unread: entry.unread,
            latest_subject: entry.latest.topic.slice(0, 300),
            latest_thread_id: threadHandle(entry.latest, handles, accountId),
        }));
}

export function conversationJson(
    conversation: MailConversation,
    handles: MailHandles,
    accountId?: string,
    source: FolderRef = INBOX,
) {
    const sender = senderOf(conversation);
    const from = sender.email
        ? { name: sender.name ? oneLine(sender.name, 120) : sender.email, email: sender.email }
        : { name: oneLine(sender.name ?? '', 120) };
    return {
        thread_id: threadHandle(conversation, handles, accountId, source),
        subject: oneLine(conversation.topic, 300),
        from,
        preview: oneLine(conversation.preview, 400),
        last_delivery: conversation.lastDelivery,
        messages: conversation.messageCount,
        unread: conversation.unreadCount,
        has_attachments: conversation.hasAttachments,
        from_system: sender.automated,
        flagged: conversation.isFlagged,
        protected: conversation.isProtected,
    };
}

export function threadHandle(
    c: MailConversation,
    handles: MailHandles,
    accountId?: string,
    source: FolderRef = INBOX,
) {
    return handles.put(accountId, 'thread', {
        id: c.id,
        source,
        topic: [
            oneLine(c.topic, 120),
            oneLine(c.senderEmail ?? c.senders[0] ?? '', 254),
            c.lastDelivery,
            oneLine(source.name ?? source.system ?? '', 100),
        ]
            .filter(Boolean)
            .join(' · '),
        itemRefs: c.itemRefs,
        invalidItemRefs: c.invalidItemRefs,
        messageCount: c.messageCount,
    });
}
