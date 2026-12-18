// Mail tool JSON formatting and sender heuristics. Pure functions over mail models.
import { htmlToText } from '../../shared/htmlText';
import { oneLine } from '../../shared/text';
import { type MailAddress, type MailConversation, type MailMessage } from '../owa/mailTypes';

export const MAX_MESSAGE_TEXT = 8000;

/** Heuristic: system senders look like no-reply addresses, CI, trackers, or a bare single-word name. */
export function looksAutomated(name: string | undefined, email: string | undefined): boolean {
    const mail = (email ?? '').toLowerCase();
    if (
        /(no-?reply|donotreply|jira|confluence|gitlab|github|bitbucket|jenkins|notifications?|robot|tracker|noreply)/.test(
            mail,
        )
    )
        return true;
    if (!email) return !!name && /^[a-z0-9-]+$/i.test(name);
    return /[._-]/.test(email.split('@', 1)[0] ?? '');
}

export function senderOf(conversation: MailConversation) {
    const name = conversation.senders[0];
    const email = conversation.senderEmail;
    return { name, email, automated: looksAutomated(name, email) };
}

export function addressJson(address: MailAddress): { name: string; email?: string } {
    const name = oneLine(address.name, 120);
    return address.email ? { name: name || address.email, email: address.email } : { name };
}

export function messageText(message: MailMessage): string {
    return oneLine(htmlToText(message.bodyHtml ?? ''), MAX_MESSAGE_TEXT * 2).slice(
        0,
        MAX_MESSAGE_TEXT * 2,
    );
}

export function messageJson(
    message: MailMessage,
    remaining: number,
    handle: (raw: string) => string,
) {
    const text = messageText(message);
    const clipped = text.length > remaining ? `${text.slice(0, Math.max(0, remaining))}…` : text;
    const json = {
        message_id: handle(`${message.ref.id}|${message.ref.changeKey ?? ''}`),
        subject: oneLine(message.subject, 300),
        from: message.from ? addressJson(message.from) : undefined,
        to: message.to.map(addressJson),
        cc: message.cc.map(addressJson),
        received: message.received,
        read: message.isRead,
        attachments: message.attachments.map((attachment) => ({
            attachment_id: handle(`att:${attachment.id}`),
            name: oneLine(attachment.name, 200),
            type: attachment.contentType,
            size: attachment.size,
        })),
        text: clipped,
        text_truncated: text.length > remaining,
        protected: message.isProtected,
    };
    return { json, used: clipped.length };
}

export function conversationJson(conversation: MailConversation, handle: (raw: string) => string) {
    const sender = senderOf(conversation);
    const from = sender.email
        ? { name: sender.name ? oneLine(sender.name, 120) : sender.email, email: sender.email }
        : { name: oneLine(sender.name ?? '', 120) };
    return {
        thread_id: handle(conversation.id),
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
