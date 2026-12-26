// Mail MCP write tools: marks, moves, flags, attachment download and sending (confirmed natively).
import { checkKeys, optionalBoolean, optionalString, stringList } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { MailSendRejected } from '../owa/mailSendSoap';
import { type MailItemRef } from '../owa/mailTypes';

import { type MailChange } from './mailConfirm';
import { outgoingOf } from './mailDraft';
import { mailToolError, notSubmitted } from './mailErrors';
import { type MailHandles } from './mailHandles';
import { type MailToolDeps } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { chooseAccount, requireCapability } from './toolCommon';

const ARRANGE_DENIED = 'Arranging mail is turned off in OWA Widget MCP settings.';
const SEND_DENIED = 'Preparing emails is turned off in OWA Widget MCP settings.';
const MARK_DENIED = 'Marking mail read or unread is turned off in OWA Widget MCP settings.';

function account(
    args: Record<string, unknown>,
    ctx: ToolContext,
    capability: keyof ToolContext['access'],
    message: string,
) {
    return chooseAccount(ctx, capability, message, optionalString(args, 'account_id', 100));
}

export class MailActionTools {
    constructor(
        private readonly deps: MailToolDeps,
        private readonly handles: MailHandles,
    ) {}

    private async targets(ids: string[], accountId?: string) {
        if (!ids.length) throw new McpToolError('invalid_argument', 'thread_ids is required');
        const threads = [...new Set(ids)].map((id) => this.handles.get(accountId, 'thread', id));
        const items = new Map<string, MailItemRef>();
        let systemIds: Map<string | undefined, string> | undefined;
        for (const thread of threads) {
            if (thread.invalidItemRefs)
                throw new McpToolError(
                    'unavailable',
                    'Incomplete message ids. No messages changed.',
                );
            let refs = thread.itemRefs;
            if (!refs.length) {
                // Some search projections omit ItemIds. Resolve them before showing the count.
                // eslint-disable-next-line no-await-in-loop -- Keep mailbox requests within the shared gate.
                const details = await this.deps.thread(
                    thread.id,
                    50,
                    accountId,
                    thread.source.system === 'deleteditems',
                );
                const includeDrafts = thread.source.system === 'drafts';
                if (
                    details.id !== thread.id ||
                    details.incomplete ||
                    details.totalMessageCount > details.messages.length ||
                    details.messages.some(
                        (message) => (!message.isDraft || includeDrafts) && !message.parentFolderId,
                    )
                )
                    throw new McpToolError(
                        'unavailable',
                        'Incomplete thread. No messages changed.',
                    );
                // GetConversationItems can include copies from other folders (notably Sent).
                const { source } = thread;
                let folderId = source.id;
                if (
                    source.system &&
                    source.id === source.system &&
                    details.messages.every((m) => m.parentFolderId !== source.id)
                ) {
                    if (!systemIds) {
                        // eslint-disable-next-line no-await-in-loop -- Resolve the mailbox's system ids once per batch.
                        const folders = await this.deps.folders(accountId);
                        systemIds = new Map(folders.map((f) => [f.distinguishedId, f.id]));
                    }
                    folderId = systemIds.get(source.system) ?? source.id;
                }
                refs = details.messages
                    .filter((m) => (!m.isDraft || includeDrafts) && m.parentFolderId === folderId)
                    .map((m) => m.ref);
            }
            if (
                !refs.length ||
                (thread.messageCount > 0 && refs.length !== thread.messageCount) ||
                new Set(refs.map((r) => r.id)).size !== refs.length
            )
                throw new McpToolError('unavailable', 'Missing message ids. No messages changed.');
            for (const ref of refs) items.set(ref.id, ref);
        }
        return { refs: [...items.values()], topics: threads.map((t) => t.topic) };
    }

    private async change(
        args: Record<string, unknown>,
        ctx: ToolContext,
        action: MailChange['action'],
        folder?: string,
    ) {
        const mark = action === 'read' || action === 'unread';
        const capability = mark ? 'allowMailMark' : 'allowMailArrange';
        const denied = mark ? MARK_DENIED : ARRANGE_DENIED;
        const accountId = account(args, ctx, capability, denied);
        const destination = folder ? this.handles.folder(accountId, folder) : undefined;
        if (destination && !destination.name)
            throw new McpToolError(
                'invalid_argument',
                'Select a named folder from list_mail_folders.',
            );
        const { refs, topics } = await this.targets(stringList(args, 'thread_ids', 50), accountId);
        const check = () => {
            ctx.assertActive();
            requireCapability(ctx, capability, denied, accountId);
        };
        await this.deps.approve(
            { action, count: refs.length, topics, destination: destination?.name },
            accountId,
            check,
        );
        check();
        ctx.onApproved?.();
        try {
            return await this.apply(action, refs, destination?.id, accountId, check);
        } catch (error) {
            if (notSubmitted(error)) throw mailToolError(error, 'No messages changed. ');
            throw new McpToolError(
                'unavailable',
                'Change unconfirmed. Check the messages before retrying.',
            );
        }
    }

    private async apply(
        action: MailChange['action'],
        refs: MailItemRef[],
        folderId: string | undefined,
        accountId: string | undefined,
        check: () => void,
    ) {
        if (folderId) {
            const outcomes = await this.deps.moveItems(refs, folderId, accountId, check);
            const moved = outcomes.filter((o) => o.ok).length;
            return { moved, failed: refs.length - moved };
        }
        const updated = await this.deps.updateItems(
            refs,
            action === 'read' || action === 'unread'
                ? { field: 'IsRead', isRead: action === 'read' }
                : { field: 'Flag', flagged: action === 'flag' },
            accountId,
            check,
        );
        this.handles.updateRefs(accountId, updated);
        return { updated: updated.length, requested: refs.length };
    }

    setRead(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['thread_ids', 'read', 'account_id']);
        const read = optionalBoolean(args, 'read');
        if (read === undefined) throw new McpToolError('invalid_argument', 'read is required');
        return this.change(args, ctx, read ? 'read' : 'unread');
    }

    setFlag(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['thread_ids', 'flagged', 'account_id']);
        const flagged = optionalBoolean(args, 'flagged');
        if (flagged === undefined)
            throw new McpToolError('invalid_argument', 'flagged is required');
        return this.change(args, ctx, flagged ? 'flag' : 'unflag');
    }

    moveMail(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['thread_ids', 'folder', 'account_id']);
        const folder = optionalString(args, 'folder', 200)?.trim();
        if (!folder) throw new McpToolError('invalid_argument', 'folder is required');
        return this.change(args, ctx, 'move', folder);
    }

    async prepareMail(args: Record<string, unknown>, ctx: ToolContext, saveOnly = false) {
        checkKeys(args, ['kind', 'message_id', 'to', 'cc', 'subject', 'body', 'account_id']);
        const permission = saveOnly ? 'allowMailDraft' : 'allowMailSend';
        const denied = saveOnly ? 'Enable saving drafts for this account.' : SEND_DENIED;
        const accountId = account(args, ctx, permission, denied);
        if (saveOnly && !this.deps.saveDraft)
            throw new McpToolError('not_supported', 'Draft storage unavailable.');
        const read: MailToolDeps['message'] = async (ref, id) => {
            ctx.assertActive();
            requireCapability(ctx, 'allowMailRead', 'Reading mail is turned off.', id);
            const message = await this.deps.message(ref, id);
            ctx.assertActive();
            requireCapability(ctx, 'allowMailRead', 'Reading mail is turned off.', id);
            return message;
        };
        const { original, ...payload } = await outgoingOf(args, this.handles, read, accountId);
        const check = () => {
            ctx.assertActive();
            requireCapability(ctx, permission, denied, accountId);
        };
        check();
        await this.deps.approve(
            { ...payload, original, ...(saveOnly ? { saveOnly: true } : {}) },
            accountId,
            check,
        );
        check();
        ctx.onApproved?.();
        try {
            if (saveOnly) {
                await this.deps.saveDraft!(payload, accountId, check);
                return { saved: true, sent: false };
            }
            await this.deps.send(payload, accountId, check);
        } catch (error) {
            if (saveOnly)
                throw new McpToolError(
                    'unavailable',
                    'Save unconfirmed. Check Drafts before retrying.',
                );
            if (error instanceof MailSendRejected)
                throw new McpToolError(
                    'send_rejected',
                    'Exchange rejected the email. Review the recipients and message.',
                );
            if (notSubmitted(error)) throw mailToolError(error, 'Email not sent. ');
            throw new McpToolError(
                'unavailable',
                'Send unconfirmed. Check Sent Items before retrying.',
            );
        }
        return { sent: true };
    }
}
