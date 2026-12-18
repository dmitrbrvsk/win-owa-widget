// Mail MCP write tools: marks, moves, flags, attachment download and sending (confirmed natively).
import { isEmail, normalizeEmail } from '../../shared/email';
import { checkKeys, optionalBoolean, optionalString, stringList } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';

import { type MailHandles } from './mailHandles';
import { type MailToolDeps, type OutgoingMail } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { chooseAccount, toolMetadata } from './toolCommon';

const ARRANGE_DENIED = 'Arranging mail is turned off in OWA Widget MCP settings.';
const SEND_DENIED = 'Preparing emails is turned off in OWA Widget MCP settings.';
const MARK_DENIED = 'Marking mail read or unread is turned off in OWA Widget MCP settings.';
const ATTACH_DENIED = 'Downloading attachments is turned off in OWA Widget MCP settings.';

/** Longest base64 chunk returned to a client in one attachment piece. */
const ATTACHMENT_PIECE = 200_000;
const KINDS = new Set(['new', 'reply', 'reply_all', 'forward']);

function meta(ctx: ToolContext) {
    return { metadata: toolMetadata(ctx), mode: 'mail' };
}

function account(
    args: Record<string, unknown>,
    ctx: ToolContext,
    capability: keyof ToolContext['access'],
    message: string,
) {
    return chooseAccount(ctx, capability, message, optionalString(args, 'account_id', 100));
}

function threadHandles(ids: readonly string[], handles: MailHandles): string[] {
    // A thread handle maps to the conversation id; threads are moved by their newest message id.
    return ids.map((id) => handles.resolve(id)).filter((raw): raw is string => !!raw);
}

function normalizeBody(text: string): string {
    return text
        .replaceAll('\r\n', '\n')
        .replaceAll(/[ \t]+\n/g, '\n')
        .replaceAll(/\n{3,}/g, '\n\n')
        .trim();
}

function normalizeAddresses(list: readonly string[], field: string): string[] {
    const out: string[] = [];
    for (const item of list) {
        const address = normalizeEmail(item);
        if (!isEmail(address))
            throw new McpToolError('invalid_argument', `Invalid email address in ${field}`);
        if (!out.includes(address)) out.push(address);
    }
    return out;
}

function referenceFor(
    args: Record<string, unknown>,
    handles: MailHandles,
    kind: string,
): { id: string; changeKey?: string } | undefined {
    if (kind === 'new') return undefined;
    const resolved = optionalString(args, 'message_id', 300);
    const raw = resolved ? handles.resolve(resolved) : undefined;
    if (!raw)
        throw new McpToolError('invalid_argument', 'message_id is required for reply and forward');
    const [id, changeKey] = raw.split('|', 2);
    if (!id) throw new McpToolError('invalid_argument', 'Unknown message_id');
    return changeKey ? { id, changeKey } : { id };
}

function outgoingOf(args: Record<string, unknown>, handles: MailHandles): OutgoingMail {
    const kindRaw = optionalString(args, 'kind', 20);
    if (!kindRaw || !KINDS.has(kindRaw))
        throw new McpToolError('invalid_argument', 'kind must be new, reply, reply_all or forward');
    const subject = (optionalString(args, 'subject', 300) ?? '').trim();
    if (subject.length > 255)
        throw new McpToolError('invalid_argument', 'subject is limited to 255 characters');
    const body = normalizeBody(optionalString(args, 'body', 20_000) ?? '');
    if (!body) throw new McpToolError('invalid_argument', 'body is required');
    const to = normalizeAddresses(stringList(args, 'to', 100), 'to');
    const cc = normalizeAddresses(stringList(args, 'cc', 100), 'cc').filter(
        (address) => !to.includes(address),
    );
    if (to.length + cc.length > 100)
        throw new McpToolError('invalid_argument', 'Too many recipients');
    const reference = referenceFor(args, handles, kindRaw);
    if (kindRaw === 'new' && !subject)
        throw new McpToolError('invalid_argument', 'subject is required for a new message');
    if (!to.length && (kindRaw === 'new' || kindRaw === 'forward'))
        throw new McpToolError('invalid_argument', 'to is required');
    return {
        kind: kindRaw as OutgoingMail['kind'],
        reference,
        to,
        cc,
        subject,
        body,
    };
}

export class MailActionTools {
    constructor(
        private readonly deps: Pick<
            MailToolDeps,
            'updateItems' | 'moveItems' | 'attachment' | 'send'
        >,
        private readonly handles: MailHandles,
    ) {}

    async setRead(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['thread_ids', 'read', 'account_id']);
        const accountId = account(args, ctx, 'allowMailMark', MARK_DENIED);
        const ids = stringList(args, 'thread_ids', 50);
        const read = optionalBoolean(args, 'read');
        if (!ids.length) throw new McpToolError('invalid_argument', 'thread_ids is required');
        if (read === undefined) throw new McpToolError('invalid_argument', 'read is required');
        const refs = threadHandles(ids, this.handles).map((id) => ({ id }));
        const updated = await this.deps.updateItems(
            refs,
            { field: 'IsRead', isRead: read },
            accountId,
        );
        return { updated: updated.length, requested: ids.length, ...meta(ctx) };
    }

    async setFlag(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['thread_ids', 'flagged', 'account_id']);
        const accountId = account(args, ctx, 'allowMailArrange', ARRANGE_DENIED);
        const ids = stringList(args, 'thread_ids', 50);
        const flagged = optionalBoolean(args, 'flagged');
        if (!ids.length) throw new McpToolError('invalid_argument', 'thread_ids is required');
        if (flagged === undefined)
            throw new McpToolError('invalid_argument', 'flagged is required');
        const refs = threadHandles(ids, this.handles).map((id) => ({ id }));
        const updated = await this.deps.updateItems(refs, { field: 'Flag', flagged }, accountId);
        return { updated: updated.length, requested: ids.length, ...meta(ctx) };
    }

    async moveMail(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['thread_ids', 'folder', 'account_id']);
        const accountId = account(args, ctx, 'allowMailArrange', ARRANGE_DENIED);
        const ids = stringList(args, 'thread_ids', 50);
        const folderRaw = optionalString(args, 'folder', 200)?.trim();
        if (!folderRaw) throw new McpToolError('invalid_argument', 'folder is required');
        if (!ids.length) throw new McpToolError('invalid_argument', 'thread_ids is required');
        const folder = this.handles.resolve(folderRaw) ?? folderRaw;
        const refs = threadHandles(ids, this.handles).map((id) => ({ id }));
        const outcomes = await this.deps.moveItems(refs, folder, accountId);
        const moved = outcomes.filter((o) => o.ok).length;
        return { moved, failed: outcomes.length - moved, ...meta(ctx) };
    }

    async prepareMail(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['kind', 'message_id', 'to', 'cc', 'subject', 'body', 'account_id']);
        const accountId = account(args, ctx, 'allowMailSend', SEND_DENIED);
        const outgoing = outgoingOf(args, this.handles);
        const check = () => ctx.assertActive();
        const outcome = await this.deps.send(outgoing, accountId, check);
        if (outcome.cancelled)
            throw new McpToolError(
                'setting_disabled',
                'The user did not confirm sending; nothing was sent.',
            );
        return {
            sent: outcome.sent,
            ...(outcome.duplicate ? { duplicate: true } : {}),
            ...meta(ctx),
        };
    }

    async getAttachment(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['attachment_id', 'account_id']);
        const accountId = account(args, ctx, 'allowMailAttachments', ATTACH_DENIED);
        const raw = optionalString(args, 'attachment_id', 400);
        const resolved = raw ? this.handles.resolve(raw) : undefined;
        if (!resolved) throw new McpToolError('not_found', 'Unknown attachment_id.');
        const data = await this.deps.attachment(resolved.replace(/^att:/, ''), accountId);
        const piece = data.subarray(0, ATTACHMENT_PIECE);
        return {
            attachment_id: raw,
            size: data.length,
            content_base64: piece.toString('base64'),
            truncated: piece.length < data.length,
            ...meta(ctx),
        };
    }
}
