import { isEmail, normalizeEmail } from '../../shared/email';
import { optionalString, stringList } from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';
import { hasHiddenChars } from '../../shared/text';

import { type MailDraft } from './mail-confirm';
import { type MailHandles, type MessageHandle } from './mail-handles';
import { messageHandle } from './mail-messages';
import { type MailToolDeps } from './mail-tool-types';

const KINDS = new Set(['new', 'reply', 'reply_all', 'forward']);

function normalizeBody(text: string): string {
    return text
        .replaceAll('\r\n', '\n')
        .replaceAll(/[ \t]+\n/g, '\n')
        .replaceAll(/\n{3,}/g, '\n\n')
        .trim();
}

function normalizeAddresses(list: readonly string[], field: string): string[] {
    const out: string[] = [];
    for (const address of list) {
        if (!isEmail(address))
            throw new McpToolError('invalid_argument', `Invalid email address in ${field}`);
        if (!out.includes(normalizeEmail(address))) out.push(normalizeEmail(address));
    }
    return out;
}

function recipients(args: Record<string, unknown>, kind: string, original: MailDraft['original']) {
    const to = normalizeAddresses(stringList(args, 'to', 100), 'to');
    if (!to.length && original && (kind === 'reply' || kind === 'reply_all')) {
        if (kind === 'reply_all' && original.incomplete)
            throw new McpToolError(
                'unavailable',
                'Cannot verify all recipients. Specify the addresses explicitly.',
            );
        const targets = original.replyTo;
        if (!targets.length || targets.length > 100 || !targets.every(isEmail))
            throw new McpToolError('unavailable', 'Cannot verify the reply addresses.');
        // ReplyAllToItem also includes the original To/Cc and excludes the mailbox owner.
        if (kind === 'reply') to.push(...normalizeAddresses(targets, 'to'));
    }
    const cc = normalizeAddresses(stringList(args, 'cc', 100), 'cc').filter(
        (address) => !to.includes(address),
    );
    const automatic = original && kind === 'reply_all' && !to.length;
    const all = automatic ? [...original.replyTo, ...original.recipients, ...cc] : [...to, ...cc];
    if (new Set(all.map(normalizeEmail)).size > 100)
        throw new McpToolError('invalid_argument', 'Too many recipients');
    return { to, cc };
}

async function refresh(
    source: MessageHandle,
    read: MailToolDeps['message'],
    kind: string,
    accountId?: string,
) {
    const message = await read(source.ref, accountId);
    if (
        message?.ref.id !== source.ref.id ||
        (source.ref.changeKey && message.ref.changeKey !== source.ref.changeKey) ||
        (source.conversationId &&
            message.conversationId &&
            message.conversationId !== source.conversationId)
    )
        throw new McpToolError('unavailable', 'Original message changed. Open the message again.');
    const current = messageHandle(message);
    if (
        kind === 'forward' &&
        (message.attachmentsIncomplete ||
            (source.hasFiles && !current.fileCount) ||
            current.fileCount < source.fileCount)
    )
        throw new McpToolError('unavailable', 'Cannot verify the original attachments.');
    if (
        kind === 'reply_all' &&
        (!current.recipients.length ||
            source.recipients.some((address) => !current.recipients.includes(address)))
    )
        current.incomplete = true;
    return current;
}

/** ReplyAllToItem brings the original To and Cc along; an explicit list means exactly these people. */
function effectiveKind(kind: string, to: readonly string[]) {
    return (kind === 'reply_all' && to.length ? 'reply' : kind) as MailDraft['kind'];
}

export async function outgoingOf(
    args: Record<string, unknown>,
    handles: MailHandles,
    read: MailToolDeps['message'],
    accountId?: string,
): Promise<MailDraft> {
    const kindRaw = optionalString(args, 'kind', 20);
    if (!kindRaw || !KINDS.has(kindRaw))
        throw new McpToolError('invalid_argument', 'kind must be new, reply, reply_all or forward');
    const rawSubject = optionalString(args, 'subject', 300) ?? '';
    const subject = rawSubject.trim();
    if (rawSubject.length > 255)
        throw new McpToolError('invalid_argument', 'subject is limited to 255 characters');
    const body = normalizeBody(optionalString(args, 'body', 20_000) ?? '');
    if (!body) throw new McpToolError('invalid_argument', 'body is required');
    const source = optionalString(args, 'message_id', 300);
    if (kindRaw !== 'new' && !source)
        throw new McpToolError('invalid_argument', 'message_id is required for reply and forward');
    const original =
        kindRaw === 'new'
            ? undefined
            : await refresh(handles.get(accountId, 'message', source), read, kindRaw, accountId);
    const { to, cc } = recipients(args, kindRaw, original);
    if (hasHiddenChars(subject) || hasHiddenChars(body) || /[\r\n]/.test(subject))
        throw new McpToolError('invalid_argument', 'Invalid control characters in email.');
    if (kindRaw === 'new' && !subject)
        throw new McpToolError('invalid_argument', 'subject is required for a new message');
    if (!to.length && (kindRaw === 'new' || kindRaw === 'forward'))
        throw new McpToolError('invalid_argument', 'to is required');
    return {
        kind: effectiveKind(kindRaw, to),
        original,
        reference: original?.ref,
        to,
        cc,
        subject,
        body,
    };
}
