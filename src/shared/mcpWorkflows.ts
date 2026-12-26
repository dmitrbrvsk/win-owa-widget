import { z } from 'zod';
import { McpToolError } from './mcpErrors';

const account_id = z.string().min(1).max(100).optional();
const instant = z.iso.datetime({ offset: true }).max(40);
const eventId = z.string().min(1).max(200);
const times = { start: instant, end: instant };
export const workflowSchemas = {
    find_unanswered_requests: z.strictObject({
        account_id,
        days: z.number().int().min(1).max(90).optional(),
        min_age_hours: z.number().int().min(0).max(2160).optional(),
        cursor: z.string().min(1).max(200).optional(),
    }),
    reschedule_meeting: z.strictObject({ event_id: eventId, ...times }),
};
export const workflowDescriptions = {
    find_unanswered_requests:
        'Find possible outgoing requests with no subsequent reply in the same conversation. Defaults to 14 days and minimum age 24h. Use next_cursor alone to continue. Confirm intent from the excerpt.',
    reschedule_meeting:
        'Move a timed meeting you organize, only the selected occurrence. Check availability with find_best_slots first. Requires edit permission and native confirmation.',
};
export type WorkflowInput<K extends keyof typeof workflowSchemas> = z.infer<
    (typeof workflowSchemas)[K]
>;

export function workflowInput<K extends keyof typeof workflowSchemas>(
    tool: K,
    input: unknown,
): WorkflowInput<K> {
    const result = workflowSchemas[tool].safeParse(input);
    if (!result.success) throw new McpToolError('invalid_argument', 'Invalid workflow arguments.');
    return result.data as WorkflowInput<K>;
}
