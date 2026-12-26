import { dedupeEmails, emailKey, isEmail } from '../../shared/email';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { oneLine } from '../../shared/text';
import { readAccount } from './mailAccounts';
import { type MailHandles } from './mailHandles';
import { type MailToolDeps } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { requireCapability } from './toolCommon';

export async function inviteFromMail(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: MailToolDeps,
    handles: MailHandles,
) {
    const data = workflowInput('create_meeting_from_mail', args);
    const id = readAccount(args, ctx);
    const check = () => {
        ctx.assertActive();
        requireCapability(ctx, 'allowMailRead', 'Enable mail reading.', id);
        requireCapability(ctx, 'allowCreate', 'Enable meeting creation for the same account.', id);
    };
    check();
    const original = handles.get(id, 'message', data.message_id);
    const message = await deps.message(original.ref, id);
    check();
    if (
        !message ||
        message.ref.id !== original.ref.id ||
        message.ref.changeKey !== original.ref.changeKey ||
        message.isDraft ||
        message.isProtected ||
        message.hiddenRecipientCount
    )
        throw new McpToolError('unavailable', 'Refresh the message and verify all recipients.');
    const owner = await deps.ownEmail?.(id);
    check();
    if (!owner || !isEmail(owner))
        throw new McpToolError('unavailable', 'Cannot identify the mailbox owner.');
    const addresses = (emails: (string | undefined)[]) =>
        dedupeEmails(
            emails.map((e) => {
                if (!e || !isEmail(e))
                    throw new McpToolError('unavailable', 'A participant has no verified address.');
                return e;
            }),
        ).filter((e) => emailKey(e) !== emailKey(owner));
    const required = addresses([message.from?.email, ...message.to.map((p) => p.email)]);
    const keys = new Set(required.map(emailKey));
    const optional = addresses(message.cc.map((p) => p.email)).filter(
        (e) => !keys.has(emailKey(e)),
    );
    if (required.length + optional.length < 1 || required.length + optional.length > 100)
        throw new McpToolError('invalid_argument', 'Select a message with 1 to 100 guests.');
    const title =
        data.title ?? oneLine(message.subject, 500).replace(/^(?:(?:re|fw|fwd):\s*)+/i, '');
    if (!title.trim()) throw new McpToolError('invalid_argument', 'Provide a title.');
    const { start, end } = data;
    const plan = {
        title,
        required,
        optional,
        start,
        end,
        agenda: data.agenda ?? '',
        location: data.location ?? '',
    };
    if (data.preview) return { created: false, plan };
    if (!deps.invite) throw new McpToolError('not_supported', 'Calendar unavailable.');
    return deps.invite({ ...plan, account_id: id }, ctx);
}
