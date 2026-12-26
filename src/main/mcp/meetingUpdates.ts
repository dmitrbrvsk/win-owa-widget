import { isEffectivelyCancelled } from '../../shared/events';
import { McpToolError } from '../../shared/mcpErrors';
import { type WorkflowInput, workflowInput } from '../../shared/mcpWorkflows';
import { type ConfirmLang, meetingChangeText } from '../../shared/meetingConfirm';
import { type EditMeetingInput, type MeetingBefore } from '../../shared/types';
import { parseCreateMeeting, parseMeetingRange } from '../../shared/validate';
import { changedFields } from '../owa/ewsChanges';

import { recipientLines } from './calendarConfirm';
import { pagedDialogs } from './dialogPages';
import { previewMove } from './resolveConflicts';
import { type ToolContext } from './toolbox';
import { checkCalendarPrivacy, requireCapability } from './toolCommon';
import { type NewToolDeps } from './toolTypes';

export type MeetingPatch = Omit<WorkflowInput<'update_meeting'>, 'event_id'>;

export function updateMeeting(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    const { event_id: eventId, ...patch } = workflowInput('update_meeting', args);
    return edit(eventId, patch, ctx, deps);
}

export function reschedule(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    const { event_id: eventId, preview, ...patch } = workflowInput('reschedule_meeting', args);
    return edit(eventId, patch, ctx, deps, preview);
}

async function edit(
    id: string,
    patch: MeetingPatch,
    ctx: ToolContext,
    deps: NewToolDeps,
    preview = false,
) {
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
    if (patch.start || patch.end) {
        if (!patch.start || !patch.end || Date.parse(patch.end) <= Date.parse(patch.start))
            throw new McpToolError('invalid_argument', 'Provide start and a later end.');
        if (preview) return previewMove(target, { start: patch.start, end: patch.end }, ctx, deps);
    }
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
    const after = applyPatch(before, patch);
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
    const single = en ? 'Only this occurrence' : 'Только выбранный повтор';
    const detail = [
        text.detail,
        before.occurrence ? single : '',
        fields.includes('title') ? after.title : '',
        fields.includes('location') ? after.location : '',
        fields.includes('body') ? after.body : '',
        ...(fields.includes('requiredAttendees') || fields.includes('optionalAttendees')
            ? [
                  en ? 'Previous recipients' : 'Получатели до изменения',
                  ...recipientLines(before, own, en),
                  en ? 'New recipients' : 'Получатели после изменения',
              ]
            : []),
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
function applyPatch(before: MeetingBefore, patch: MeetingPatch) {
    const after: EditMeetingInput = { ...before, recurrence: { kind: 'none' } };
    if (patch.start || patch.end) {
        if (!patch.start || !patch.end || before.isAllDay || Date.parse(patch.start) <= Date.now())
            throw new McpToolError('invalid_argument', 'Provide a future start and end.');
        const { start, end } = parseMeetingRange(patch.start, patch.end);
        after.start = new Date(start).toISOString();
        after.end = new Date(end).toISOString();
    }
    applyDetails(before, after, patch);
    return after;
}
function applyDetails(before: MeetingBefore, after: EditMeetingInput, patch: MeetingPatch) {
    if (
        patch.required ||
        patch.optional ||
        patch.title !== undefined ||
        patch.agenda !== undefined ||
        patch.location !== undefined
    ) {
        const validated = parseCreateMeeting({
            title: patch.title ?? 'unchanged',
            start: after.start,
            end: after.end,
            body: patch.agenda,
            location: patch.location,
            requiredAttendees: patch.required ?? before.requiredAttendees,
            optionalAttendees: patch.optional ?? before.optionalAttendees,
        });
        if (patch.title !== undefined) after.title = validated.title;
        if (patch.location !== undefined) after.location = validated.location;
        if (patch.agenda !== undefined) {
            after.body = validated.body;
            delete after.agenda;
        }
        if (patch.required || patch.optional) {
            if (before.withoutEmail?.length)
                throw new McpToolError(
                    'not_supported',
                    'Some attendees have no SMTP address. Edit in Outlook.',
                );
            after.requiredAttendees = validated.requiredAttendees;
            after.optionalAttendees = validated.optionalAttendees;
        }
    }
}
