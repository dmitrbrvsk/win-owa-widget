import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { parseWatch, type WatchInput } from '../../shared/slotWatch';
import { type ToolContext } from './toolbox';
import { chooseAccount, requireCapability } from './toolCommon';
import { type NewToolDeps } from './toolTypes';

export type StartWatch = (
    input: WatchInput,
    account: string | undefined,
    check: () => void,
) => Promise<boolean>;

export async function watchFreeSlots(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    const data = workflowInput('watch_free_slots', args);
    const denied = 'Enable availability for slot watches.';
    const account = chooseAccount(ctx, 'allowAvailability', denied, data.account_id);
    if (!deps.startWatch) throw new McpToolError('unavailable', 'Watches unavailable.');
    let input: WatchInput;
    try {
        input = parseWatch(
            {
                emails: data.emails,
                start: data.start,
                end: data.end,
                minutes: data.duration_minutes,
                from: data.work_start ?? 9,
                until: data.work_end ?? 18,
                weekends: data.weekends ?? false,
                skipLunch: data.skip_lunch ?? true,
                buffer: data.buffer_minutes ?? 0,
            },
            deps.now(),
        );
    } catch {
        throw new McpToolError(
            'invalid_argument',
            'Check addresses, time range and working hours.',
        );
    }
    const started = await deps.startWatch(input, account, () => {
        ctx.assertActive();
        requireCapability(ctx, 'allowAvailability', denied, account);
    });
    return { started, expires: input.end, notification: 'Windows', manage_in: 'OWA Widget' };
}
