import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { type Delivery, dueTime, parseLetter } from '../../shared/outbox';
import { type MailHandles } from './mailHandles';
import { type MailToolDeps } from './mailToolTypes';
import { type ToolContext } from './toolbox';
import { chooseAccount, requireCapability } from './toolCommon';

export class OutboxTools {
    constructor(
        private readonly deps: MailToolDeps,
        private readonly handles: MailHandles,
    ) {}
    private open(ctx: ToolContext, requested?: string) {
        const denied = 'Enable widget outbox access for this account.';
        const id = chooseAccount(ctx, 'allowMailOutbox', denied, requested);
        if (!this.deps.outbox) throw new McpToolError('unavailable', 'Outbox unavailable.');
        const box = this.deps.outbox(id);
        const check = () => {
            ctx.assertActive();
            requireCapability(ctx, 'allowMailOutbox', denied, id);
            if (this.deps.outbox?.(id) !== box)
                throw new McpToolError('unavailable', 'Outbox changed.');
        };
        return { id, box, check };
    }
    async schedule(args: Record<string, unknown>, ctx: ToolContext) {
        const data = workflowInput('schedule_mail', args);
        const { id, box, check } = this.open(ctx, data.account_id);
        const guard = () => {
            check();
            requireCapability(ctx, 'allowMailSend', 'Enable email sending.', id);
        };
        guard();
        const at = Date.parse(data.send_at);
        let input: Delivery;
        try {
            input = { ...parseLetter({ ...data, cc: data.cc ?? [] }), at, undo: 10 };
            dueTime(input, Date.now());
        } catch {
            throw new McpToolError(
                'invalid_argument',
                'Check recipients, text and future delivery time.',
            );
        }
        await this.deps.approve({ ...input, scheduledFor: at, kind: 'new' }, id, guard);
        guard();
        if (at < Date.now() + 10000)
            throw new McpToolError('unavailable', 'Choose a later delivery time.');
        ctx.onApproved?.();
        const item = box.enqueue(input);
        return {
            scheduled: true,
            sent: false,
            outbox_id: this.handles.put(id, 'scheduled', item.id),
            due: new Date(item.due).toISOString(),
        };
    }
}
