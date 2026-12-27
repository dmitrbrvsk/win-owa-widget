import { isEmail, normalizeEmail } from '../../shared/email';
import { MAIL_BODY_LIMIT, mailBody, mailRecipients, mailSubject } from '../../shared/mail-fields';
import { optionalString, stringList } from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';
import { type MailDraft } from '../mail-confirm';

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

function recipients(args: Record<string, unknown>, kind: string, original: MailDraft['original']) {
    let to = stringList(args, 'to', 100);
    const cc = stringList(args, 'cc', 100);
    if (!to.length && original && (kind === 'reply' || kind === 'reply_all')) {
        if (kind === 'reply_all' && original.incomplete)
            throw new McpToolError(
                'unavailable',
                'Cannot verify all recipients. Specify the addresses explicitly.',
            );
        const targets = original.replyTo;
        if (!targets.length || targets.length > 100 || !targets.every(isEmail))
            throw new McpToolError('unavailable', 'Cannot verify the reply addresses.');
        if (kind === 'reply') to = targets;
        else if (
            new Set([...targets, ...original.recipients, ...cc].map(normalizeEmail)).size > 100
        )
            throw new McpToolError('invalid_argument', 'Too many recipients');
    }
    const people = mailRecipients(to, cc, 100, kind !== 'reply_all');
    return { to: people.to.map(normalizeEmail), cc: people.cc.map(normalizeEmail) };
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

function validated<T>(parse: () => T): T {
    try {
        return parse();
    } catch (error) {
        if (error instanceof McpToolError) throw error;
        throw new McpToolError('invalid_argument', 'Invalid subject, body or recipients.');
    }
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
    const subject = validated(() =>
        mailSubject(optionalString(args, 'subject', 300) ?? '', 255, kindRaw === 'new'),
    );
    const body = validated(() =>
        mailBody(normalizeBody(optionalString(args, 'body', MAIL_BODY_LIMIT) ?? '')),
    );
    const source = optionalString(args, 'message_id', 300);
    if (kindRaw !== 'new' && !source)
        throw new McpToolError('invalid_argument', 'message_id is required for reply and forward');
    const original =
        kindRaw === 'new'
            ? undefined
            : await refresh(handles.get(accountId, 'message', source), read, kindRaw, accountId);
    const { to, cc } = validated(() => recipients(args, kindRaw, original));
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
