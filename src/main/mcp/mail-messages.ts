import { createHash } from 'node:crypto';

import { MAX_RESPONSE_BYTES } from '../../mcp/wire';
import { isEmail } from '../../shared/email';
import { htmlToText } from '../../shared/html-text';
import { McpToolError } from '../../shared/mcp-errors';
import { clean, oneLine } from '../../shared/text';
import { type MailAddress, type MailMessage } from '../owa/mail-types';

import { type MailHandles, type MessageHandle } from './mail-handles';

// Leave space for the base64 envelope, the request id and the result metadata.
const PAGE_BYTES = (MAX_RESPONSE_BYTES * 3) / 4 - 8192;
const MAX_MESSAGE_TEXT = 8000;
const jsonSize = (data: unknown) => Buffer.byteLength(JSON.stringify(data));

function addressJson(address: MailAddress): { name: string; email?: string } {
    const name = oneLine(address.name, 120);
    const email = address.email?.slice(0, 254);
    return email ? { name: name || email, email } : { name };
}

export function bodyHash(message: MailMessage) {
    return createHash('sha256')
        .update(message.bodyHtml ?? '')
        .digest('base64');
}

function clippedText(message: MailMessage, remaining: number, offset = 0) {
    const source = htmlToText(message.bodyHtml ?? '');
    const text = clean(source, source.length).trim().toWellFormed();
    if (offset && (offset >= text.length || /[\uDC00-\uDFFF]/.test(text.charAt(offset))))
        throw new McpToolError('invalid_argument', 'Invalid message text offset.');
    const limit = Math.min(MAX_MESSAGE_TEXT * 2, remaining);
    const excerpt = oneLine(text || message.preview, 180);
    const chunk = text.slice(offset, offset + limit).replace(/[\uD800-\uDBFF]$/, '');
    return { text: chunk, truncated: offset + chunk.length < text.length, excerpt };
}

// The thread and single-message projections need not list inline files in the same order.
export function attachmentList(message: MailMessage) {
    return createHash('sha256')
        .update(JSON.stringify(message.attachments.map((item) => item.id)))
        .digest('base64');
}

export function messageHandle(
    message: MailMessage,
    excerpt = clippedText(message, 0).excerpt,
): MessageHandle {
    const visible = [...message.to, ...message.cc];
    return {
        ref: message.ref,
        conversationId: message.conversationId,
        received: message.received ?? message.sent,
        excerpt,
        files: message.attachments.slice(0, 5).map((a) => oneLine(a.name, 100)),
        hasFiles: message.attachmentsIncomplete || message.attachments.length > 0,
        filesIncomplete: message.attachmentsIncomplete,
        fileCount: message.attachments.length,
        attachmentList: attachmentList(message),
        bodyHash: bodyHash(message),
        sender: oneLine(message.from?.email ?? message.from?.name ?? '', 254),
        replyTo: message.replyTo?.map((address) => address.email ?? '') ?? [
            message.from?.email ?? '',
        ],
        subject: oneLine(message.subject, 300),
        recipients: visible.slice(0, 100).map((a) => oneLine(a.email ?? a.name, 254)),
        incomplete:
            message.hiddenRecipientCount > 0 ||
            visible.length > 100 ||
            visible.some((a) => !isEmail(a.email)),
    };
}
function messageJson(
    message: MailMessage,
    remaining: number,
    handles: MailHandles,
    options: { accountId?: string; textOffset?: number },
) {
    const { accountId, textOffset } = options;
    const { text: clipped, truncated, excerpt } = clippedText(message, remaining, textOffset);
    const json = {
        message_id: handles.put(accountId, 'message', messageHandle(message, excerpt)),
        subject: oneLine(message.subject, 300),
        from: message.from ? addressJson(message.from) : undefined,
        to: message.to.slice(0, 100).map(addressJson),
        cc: message.cc.slice(0, 100).map(addressJson),
        recipients_truncated:
            message.to.length > 100 || message.cc.length > 100 || message.hiddenRecipientCount > 0,
        received: message.received,
        sent: message.sent,
        is_draft: message.isDraft,
        ...(textOffset !== undefined &&
            truncated && { next_text_offset: textOffset + clipped.length }),
        ...(textOffset !== undefined &&
            !truncated &&
            message.bodyTruncated && {
                note: 'Exchange returned partial text. Open the original in Outlook.',
            }),
        read: message.isRead,
        text: clipped,
        text_truncated: truncated || message.bodyTruncated === true,
        protected: message.isProtected,
    };
    return { json, used: clipped.length };
}

function attachmentPage(
    message: MailMessage,
    handles: MailHandles,
    accountId: string | undefined,
    page: { bytes: number; count: number; offset: number },
) {
    const { offset } = page;
    if (offset > 0 && offset >= message.attachments.length)
        throw new McpToolError('invalid_argument', 'Invalid attachment list offset.');
    let remaining = page.bytes;
    const attachments = [];
    for (const item of message.attachments.slice(offset, offset + page.count)) {
        const info = {
            name: oneLine(item.name, 200),
            type: oneLine(item.contentType, 120),
            size: item.size,
        };
        // Include the UUID, JSON key and separator before allocating an opaque handle.
        remaining -= jsonSize(info) + 60;
        if (remaining < 0) break;
        attachments.push({ ...info, attachment_id: handles.put(accountId, 'attachment', item.id) });
    }
    const next = offset + attachments.length;
    return {
        attachments,
        ...(next < message.attachments.length && { next_attachment_offset: next }),
    };
}

export function messagesJson(
    messages: MailMessage[],
    handles: MailHandles,
    accountId?: string,
    offsets?: { attachment: number; text: number },
) {
    const offset = offsets?.attachment ?? 0;
    let remaining = 40_000;
    const rows = messages.map((message) => {
        const { json, used } = messageJson(message, remaining, handles, {
            accountId,
            textOffset: offsets?.text,
        });
        remaining -= used;
        return json;
    });
    // Reserve all message headers and text before distributing space to attachments.
    // Wide recipient lists can be read one message at a time.
    if (jsonSize(rows) > PAGE_BYTES - rows.length * 2048) {
        for (const row of rows) {
            if (row.to.length + row.cc.length) row.recipients_truncated = true;
            row.to = [];
            row.cc = [];
        }
    }
    let bytes = PAGE_BYTES - jsonSize(rows);
    return rows.map((row, i) => {
        const page = attachmentPage(messages[i], handles, accountId, {
            bytes: Math.floor(bytes / (rows.length - i)) - 128,
            // Keep every id returned by this response inside the 2000-entry session cache.
            count: Math.floor(1500 / rows.length),
            offset,
        });
        bytes -= jsonSize(page) + 1;
        return { ...row, ...page };
    });
}
