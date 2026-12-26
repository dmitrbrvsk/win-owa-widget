import { z } from 'zod';
import { McpToolError } from './mcpErrors';

const instant = z.iso.datetime({ offset: true }).max(40);
const eventId = z.string().min(1).max(200);
const times = { start: instant, end: instant };
export const workflowSchemas = {
    reschedule_meeting: z.strictObject({ event_id: eventId, ...times }),
};
export const workflowDescriptions = {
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
