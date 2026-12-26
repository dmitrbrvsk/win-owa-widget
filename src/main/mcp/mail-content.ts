import { createHash } from 'node:crypto';

import { checkKeys, optionalInt, optionalString } from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';
import { type MailMessage } from '../owa/mail-types';

import { ALL_FOLDERS, type FolderRef, type MailHandles } from './mail-handles';
import { attachmentList, bodyHash, messagesJson } from './mail-messages';
import { type MailToolDeps } from './mail-tool-types';

// GetConversationItems accepts a count, not an offset. Bound rereads and verify
// the ordered prefix before returning another page from a changing thread.
const MAX_THREAD = 100;
function prefix(messages: MailMessage[], length: number) {
    return createHash('sha256')
        .update(JSON.stringify(messages.slice(0, length).map((m) => m.ref.id)))
        .digest('base64');
}

/** A hit of a mailbox-wide search may be in Deleted Items, so it must stay readable. */
function readsDeleted(source: FolderRef) {
    return source.system === 'deleteditems' || source.id === ALL_FOLDERS.id;
}

export async function threadPage(
    args: Record<string, unknown>,
    accountId: string | undefined,
    deps: Pick<MailToolDeps, 'thread'>,
    handles: MailHandles,
) {
    checkKeys(args, ['thread_id', 'cursor', 'max_messages', 'account_id']);
    const raw = optionalString(args, 'thread_id', 200) ?? '';
    const { id, source } = handles.get(accountId, 'thread', raw);
    const cursor = optionalString(args, 'cursor', 200);
    const old = cursor === undefined ? undefined : handles.get(accountId, 'threadPage', cursor);
    if (old && old.threadId !== raw)
        throw new McpToolError('invalid_argument', 'Keep the same thread_id with a cursor.');
    const limit = optionalInt(args, 'max_messages', 1, 20) ?? old?.limit ?? 10;
    const start = old?.position ?? 0;
    const end = Math.min(start + limit, MAX_THREAD);
    const thread = await deps.thread(id, end, accountId, readsDeleted(source));
    const { messages, totalMessageCount } = thread;
    if (old && old.prefix !== prefix(messages, start))
        throw new McpToolError('unavailable', 'Thread changed. Start again without cursor.');
    const page = messages.slice(start, end);
    const position = start + page.length;
    const more = position < totalMessageCount || position < messages.length;
    const partial = thread.incomplete || more;
    const advance = more && page.length > 0 && position < MAX_THREAD;
    return {
        thread_id: raw,
        total_messages: totalMessageCount,
        ...(partial && { truncated: true }),
        messages: messagesJson(page, handles, accountId),
        ...(advance && {
            next_cursor: handles.put(accountId, 'threadPage', {
                threadId: raw,
                position,
                limit,
                prefix: prefix(messages, position),
            }),
        }),
        ...(!advance &&
            partial && {
                note: 'Partial conversation. Open the original in Outlook.',
            }),
    };
}

export async function messagePage(
    args: Record<string, unknown>,
    accountId: string | undefined,
    deps: Pick<MailToolDeps, 'message'>,
    handles: MailHandles,
) {
    checkKeys(args, ['message_id', 'account_id', 'attachment_offset', 'text_offset']);
    const textOffset = optionalInt(args, 'text_offset', 0, Number.MAX_SAFE_INTEGER) ?? 0;
    const offset = optionalInt(args, 'attachment_offset', 0, Number.MAX_SAFE_INTEGER) ?? 0;
    const source = handles.get(accountId, 'message', optionalString(args, 'message_id', 300));
    const message = await deps.message(source.ref, accountId);
    if (!message)
        throw new McpToolError(
            'not_found',
            'Message not found; it may have been moved or deleted.',
        );
    if (
        source.conversationId &&
        message.conversationId &&
        message.conversationId !== source.conversationId
    )
        throw new McpToolError('unavailable', 'Unexpected conversation.');
    if (offset && source.attachmentList !== attachmentList(message))
        throw new McpToolError(
            'unavailable',
            'Attachment list changed. Restart get_mail_message without attachment_offset.',
        );
    if (textOffset && source.bodyHash !== bodyHash(message))
        throw new McpToolError(
            'unavailable',
            'Message text changed. Start again without text_offset.',
        );
    const [out] = messagesJson([message], handles, accountId, {
        text: textOffset,
        attachment: offset,
    });
    return { ...out };
}
