import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { dateText, localDate, timeText } from '../../shared/meetingForm';
import { checkSeries } from '../../shared/seriesPlanner';
import { parseCreateMeeting } from '../../shared/validate';

import { type ToolContext } from './toolbox';
import { chooseAccount, requireCapability } from './toolCommon';
import { type NewToolDeps } from './toolTypes';

export async function createSeries(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    const data = workflowInput('create_recurring_meeting', args);
    const id = chooseAccount(ctx, 'allowCreate', 'Enable meeting creation.', data.account_id);
    const check = () => {
        ctx.assertActive();
        requireCapability(ctx, 'allowCreate', 'Enable meeting creation.', id);
        requireCapability(ctx, 'allowAvailability', 'Enable availability checks.', id);
    };
    check();
    const now = deps.now();
    const start = new Date(data.start);
    const end = new Date(data.end);
    const duration = (end.getTime() - start.getTime()) / 60_000;
    const slot = { date: dateText(start), start: timeText(start), end: timeText(end), duration };
    if (
        start <= now ||
        dateText(end) !== slot.date ||
        localDate(slot.date, slot.start)?.getTime() !== start.getTime() ||
        !Number.isInteger(duration) ||
        (data.frequency === 'weekdays' && [0, 6].includes(start.getDay())) ||
        (data.required?.length ?? 0) + (data.optional?.length ?? 0) > 20
    )
        throw new McpToolError(
            'invalid_argument',
            'Use a future same-day meeting, whole minutes, up to 20 attendees and a valid first occurrence.',
        );
    let meeting;
    try {
        meeting = parseCreateMeeting(
            {
                ...data,
                body: data.agenda,
                requiredAttendees: data.required,
                optionalAttendees: data.optional,
                recurrence: { kind: data.frequency, end: { kind: 'count', count: data.count } },
            },
            now,
        );
    } catch {
        throw new McpToolError('invalid_argument', 'Invalid meeting or recurrence.');
    }
    const report = await checkSeries(
        {
            startDate: slot.date,
            recurrence: meeting.recurrence,
            duration,
            fromHour: 0,
            toHour: 24,
            required: meeting.requiredAttendees,
            optional: meeting.optionalAttendees,
        },
        slot,
        async (req) => {
            check();
            const answer = await deps.availability(req, id);
            if (!answer) throw new McpToolError('unavailable', 'Missing availability.');
            return answer;
        },
    );
    check();
    const summary = {
        checked: report.total,
        free: report.free,
        conflicts: report.conflicts,
        unknown: report.unknown,
        unchecked: data.count - report.total,
    };
    if (data.preview || !report.total || report.free !== report.total)
        return { ...summary, created: false };
    return { ...summary, ...(await deps.createMeeting(meeting, id, check)) };
}
