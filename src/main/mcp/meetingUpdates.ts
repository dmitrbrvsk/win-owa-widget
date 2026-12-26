import { isEffectivelyCancelled } from '../../shared/events';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { type ConfirmLang, meetingChangeText } from '../../shared/meetingConfirm';
import { type EditMeetingInput, type MeetingBefore } from '../../shared/types';
import { parseMeetingRange } from '../../shared/validate';
import { changedFields } from '../owa/ewsChanges';
import { recipientLines } from './calendarConfirm';
import { pagedDialogs } from './dialogPages';
import { type ToolContext } from './toolbox';
import { checkCalendarPrivacy, requireCapability } from './toolCommon';
import { type NewToolDeps } from './toolTypes';

export interface MeetingPatch {
    start?: string;
    end?: string;
}

export function reschedule(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    const { event_id, ...patch } = workflowInput('reschedule_meeting', args);
    return edit(event_id, patch, ctx, deps);
}

async function edit(id: string, patch: MeetingPatch, ctx: ToolContext, deps: NewToolDeps) {
    const target = deps.findEvent(id, ctx);
    if (!target) throw new McpToolError('not_found', 'Refresh the event list.');
    const check = () => {
        ctx.assertActive();
        checkCalendarPrivacy(ctx.view);
        requireCapability(
            ctx,
            'allowEdit',
            'Enable meeting edits for this account.',
            target.accountId,
        );
    };
    check();
    const { event } = target;
    if (
        !deps.editMeeting ||
        !event.isOrganizer ||
        isEffectivelyCancelled(event) ||
        event.isAllDay ||
        !event.changeKey
    )
        throw new McpToolError('not_supported', 'Select a current timed meeting you organize.');
    if (patch.start && Date.parse(patch.start) <= deps.now().getTime())
        throw new McpToolError('past_event', 'Choose a future start.');
    const updated = await deps.editMeeting(target, patch, check);
    return { updated, event_id: id, occurrence: event.isRecurring };
}

export function prepareUpdate(
    before: MeetingBefore,
    patch: MeetingPatch,
    lang: ConfirmLang,
    account?: string,
    own?: string,
) {
    const after: EditMeetingInput = { ...before, recurrence: { kind: 'none' } };
    if (patch.start || patch.end) {
        if (!patch.start || !patch.end || before.isAllDay || Date.parse(patch.start) <= Date.now())
            throw new McpToolError('invalid_argument', 'Provide a future start and end.');
        const { start, end } = parseMeetingRange(patch.start, patch.end);
        after.start = new Date(start).toISOString();
        after.end = new Date(end).toISOString();
    }
    const fields = changedFields(before, after);
    if (!fields.length) throw new McpToolError('invalid_argument', 'Nothing changed.');
    const en = lang === 'en';
    const text = meetingChangeText(before, after, fields, lang);
    const unknown = before.withoutEmail?.length ?? 0;
    const recipients =
        new Set(
            [
                ...before.requiredAttendees,
                ...before.optionalAttendees,
                ...after.requiredAttendees,
                ...after.optionalAttendees,
            ].map((e) => e.toLowerCase()),
        ).size + unknown;
    const detail = [
        text.detail,
        before.occurrence ? (en ? 'Only this occurrence' : 'Только выбранный повтор') : '',
        ...recipientLines(after, own, en),
        unknown ? (en ? 'Without email: ' : 'Без адреса: ') + unknown : '',
    ]
        .filter(Boolean)
        .join('\n');
    return {
        after,
        fields,
        recipients,
        pages: pagedDialogs({ ...text, detail, account, en, type: 'question' }),
    };
}
