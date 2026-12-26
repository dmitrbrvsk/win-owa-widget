// Write tools: create, cancel and answer meetings. The native dialog is in the factory; the
// capability and session are checked again right before the Exchange call, after the dialog.
import { isEmail, normalizeEmail } from '../../shared/email';
import { checkKeys, optionalBoolean, optionalString, stringList } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { allDayRange } from '../../shared/meetingOptions';
import { type CreateMeetingInput, type RsvpAction } from '../../shared/types';
import { parseIsoInstant, parseMeetingRange } from '../../shared/validate';

import { type ToolContext } from './toolbox';
import { chooseAccount, displayedTitle, requireCapability, toolMetadata } from './toolCommon';
import { type NewToolDeps } from './toolTypes';

const SHOW_AS = new Set(['free', 'tentative', 'busy', 'oof']);
const ACTIONS: Record<string, { action: RsvpAction; response: string }> = {
    accept: { action: 'accept', response: 'accepted' },
    tentative: { action: 'tentative', response: 'tentative' },
    decline: { action: 'decline', response: 'declined' },
};

const CREATE_KEYS = [
    'title',
    'start',
    'end',
    'required',
    'optional',
    'location',
    'agenda',
    'is_all_day',
    'show_as',
    'account_id',
];

function normalizeEmails(list: string[], field: string): string[] {
    const out: string[] = [];
    for (const item of list) {
        if (!isEmail(item.trim()))
            throw new McpToolError('invalid_argument', `Invalid address in ${field}`);
        const email = normalizeEmail(item);
        if (!out.includes(email)) out.push(email);
    }
    return out;
}

function meetingWindow(args: Record<string, unknown>, now: Date): { start: number; end: number } {
    const startRaw = optionalString(args, 'start', 40);
    const endRaw = optionalString(args, 'end', 40);
    if (!startRaw || !endRaw)
        throw new McpToolError('invalid_argument', 'start and end are required');
    const startMs = parseIsoInstant(startRaw);
    const endMs = parseIsoInstant(endRaw);
    if (startMs === null || endMs === null || endMs <= startMs)
        throw new McpToolError('invalid_argument', 'end must be later than start');
    if (endMs - startMs > 24 * 3_600_000)
        throw new McpToolError('invalid_argument', 'A meeting can last at most 24 hours');
    if (startMs <= now.getTime()) throw new McpToolError('past_event', 'start is in the past');
    return { start: startMs, end: endMs };
}

export async function createMeeting(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, CREATE_KEYS);
    const title = optionalString(args, 'title', 500)?.trim();
    if (!title) throw new McpToolError('invalid_argument', 'title is required');
    const allDay = optionalBoolean(args, 'is_all_day') === true;
    const window = allDay ? allDayWindow(args, deps.now()) : meetingWindow(args, deps.now());
    const required = normalizeEmails(stringList(args, 'required', 100), 'required');
    const optional = normalizeEmails(stringList(args, 'optional', 100), 'optional').filter(
        (email) => !required.includes(email),
    );
    const showAs = optionalString(args, 'show_as', 20);
    const input: CreateMeetingInput = {
        title,
        start: new Date(window.start).toISOString(),
        end: new Date(window.end).toISOString(),
        requiredAttendees: required,
        optionalAttendees: optional,
        location: optionalString(args, 'location', 500)?.trim() ?? '',
        body: optionalString(args, 'agenda', 20_000) ?? '',
        recurrence: { kind: 'none' },
        isAllDay: allDay,
        ...(showAs && SHOW_AS.has(showAs)
            ? { showAs: showAs as CreateMeetingInput['showAs'] }
            : {}),
    };
    const accountId = chooseAccount(
        ctx,
        'allowCreate',
        'Creating meetings is turned off in OWA Widget MCP settings.',
        optionalString(args, 'account_id', 100),
    );
    const check = () => {
        ctx.assertActive();
        requireCapability(
            ctx,
            'allowCreate',
            'Creating meetings is turned off in OWA Widget MCP settings.',
            accountId,
        );
    };
    const result = await deps.createMeeting(input, accountId, check);
    return {
        created: result.created,
        invited: required.length + optional.length,
        title,
        start: input.start,
        end: input.end,
        metadata: toolMetadata(ctx),
    };
}

function eventTargetFor(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    const handle = optionalString(args, 'event_id', 200);
    if (!handle) throw new McpToolError('invalid_argument', 'event_id is required');
    const target = deps.findEvent(handle, ctx);
    if (!target) throw new McpToolError('not_found', 'Event not found; list events again.');
    return target;
}

export async function cancelMeeting(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, ['event_id']);
    const target = eventTargetFor(args, ctx, deps);
    const { event } = target;
    requireCapability(
        ctx,
        'allowCancel',
        'Cancelling meetings is turned off in OWA Widget MCP settings.',
        target.accountId,
    );
    if (!event.isOrganizer)
        throw new McpToolError(
            'not_supported',
            'Only meetings you organize can be cancelled here.',
        );
    if (Date.parse(event.end) <= deps.now().getTime())
        throw new McpToolError('past_event', 'This meeting is already over.');
    const check = () => {
        ctx.assertActive();
        requireCapability(
            ctx,
            'allowCancel',
            'Cancelling meetings is turned off in OWA Widget MCP settings.',
            target.accountId,
        );
    };
    const result = await deps.cancelMeeting(target, check);
    return {
        removed: result.removed,
        title: displayedTitle(event, ctx),
        start: event.start,
        end: event.end,
        metadata: toolMetadata(ctx),
    };
}

export async function respondToMeeting(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, ['event_id', 'action', 'comment']);
    const actionRaw = optionalString(args, 'action', 20);
    const chosen = actionRaw ? ACTIONS[actionRaw] : undefined;
    if (!actionRaw || !chosen)
        throw new McpToolError('invalid_argument', 'action must be accept, tentative or decline');
    const comment = optionalString(args, 'comment', 2000);
    const target = eventTargetFor(args, ctx, deps);
    const { event } = target;
    requireCapability(
        ctx,
        'allowRespond',
        'Answering invitations is turned off in OWA Widget MCP settings.',
        target.accountId,
    );
    if (event.isOrganizer)
        throw new McpToolError('not_supported', 'Meetings you organize are not invitations.');
    if (event.isCancelled) throw new McpToolError('past_event', 'This meeting is cancelled.');
    if (Date.parse(event.end) <= deps.now().getTime())
        throw new McpToolError('past_event', 'This meeting is already over.');
    if (event.responseType === chosen.response && !comment?.trim()) {
        return {
            responded: false,
            unchanged: true,
            my_response: chosen.response,
            metadata: toolMetadata(ctx),
        };
    }
    const check = () => {
        ctx.assertActive();
        requireCapability(
            ctx,
            'allowRespond',
            'Answering invitations is turned off in OWA Widget MCP settings.',
            target.accountId,
        );
    };
    const result = await deps.respond(target, chosen.action, comment, check);
    if (!result.responded)
        return {
            responded: false,
            cancelled: true,
            my_response: chosen.response,
            metadata: toolMetadata(ctx),
        };
    return {
        responded: true,
        my_response: chosen.response,
        comment_sent: !!comment?.trim(),
        title: displayedTitle(event, ctx),
        start: event.start,
        end: event.end,
        metadata: toolMetadata(ctx),
    };
}

function allDayWindow(args: Record<string, unknown>, now: Date) {
    let range;
    try {
        range = parseMeetingRange(args.start, args.end, true, now);
    } catch {
        throw new McpToolError(
            'invalid_argument',
            'Use local midnight boundaries up to 366 days apart.',
        );
    }
    if (range.start < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime())
        throw new McpToolError('past_event', 'Choose today or a later date.');
    return range;
}

export function createAllDay(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    const {
        first_date: firstDate,
        last_date: lastDate = firstDate,
        ...fields
    } = workflowInput('create_all_day_event', args);
    const range = allDayRange(firstDate, lastDate);
    if (!range) throw new McpToolError('invalid_argument', 'Check the dates.');
    return createMeeting(
        {
            ...fields,
            is_all_day: true,
            start: range.start.toISOString(),
            end: range.end.toISOString(),
        },
        ctx,
        deps,
    );
}
