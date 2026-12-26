import { alternatives, shorter } from '../../shared/alternatives';
import { conflictsOf } from '../../shared/conflicts';
import { emailKey } from '../../shared/email';
import { isEffectivelyCancelled, isEngaged } from '../../shared/events';
import { periodRange } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { slotStatus } from '../../shared/seriesPlanner';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
} from '../../shared/types';

import { type ToolContext } from './toolbox';
import {
    displayedTitle,
    loadedEvent,
    requireCapability,
    selectAccount,
    toolMetadata,
} from './toolCommon';
import { type McpEventTarget, type NewToolDeps } from './toolTypes';

export async function resolveConflicts(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    const data = workflowInput('resolve_calendar_conflicts', args);
    const id = selectAccount(ctx, data.account_id);
    const now = deps.now();
    const range = periodRange(data, { from: now.getTime(), to: now.getTime() + 7 * 86_400_000 });
    const events = ctx.view.events.filter(
        (e) => e.showAs !== 'free' && isEngaged(e) && !isEffectivelyCancelled(e),
    );
    const target = data.event_id ? loadedEvent(ctx, data.event_id) : undefined;
    if (data.event_id && (!target || (id && target.accountId !== id)))
        throw new McpToolError('not_found', 'Select a loaded meeting.');
    const describe = (e: CalendarEvent) => ({
        event_id: ctx.ids.idFor(e.id),
        title: displayedTitle(e, ctx),
        start: e.start,
        end: e.end,
    });
    const meetings = target
        ? [target]
        : events.filter(
              (e) =>
                  (!id || id === e.accountId) &&
                  Date.parse(e.start) < range.to &&
                  Date.parse(e.end) > range.from,
          );
    const conflicts = [];
    for (const e of meetings) {
        if (e.showAs === 'free' || e.responseType === 'declined') continue;
        const blockers = conflictsOf(e, events);
        if (!blockers.length) continue;
        conflicts.push({
            meeting: describe(e),
            overlaps: blockers.slice(0, 5).map(describe),
            total: blockers.length,
            shorten: shorter(e, blockers),
            suggestion: e.isOrganizer ? 'reschedule_meeting' : 'ask_organizer',
        });
        if (conflicts.length === 30) break;
    }
    const result = { conflicts, truncated: conflicts.length === 30, metadata: toolMetadata(ctx) };
    if (!target || !conflicts.length || !data.event_id) return result;
    const selected = deps.findEvent(data.event_id, ctx);
    if (!selected) throw new McpToolError('not_found', 'Meeting unavailable.');
    const options = await suggestions(selected, ctx, deps, events);
    return { ...result, alternatives: options };
}

async function suggestions(
    selected: McpEventTarget,
    ctx: ToolContext,
    deps: NewToolDeps,
    events: CalendarEvent[],
    inspect?: (req: AvailabilityRequest, result: AvailabilityResult) => void,
) {
    const target = selected.event;
    const now = deps.now();
    requireCapability(
        ctx,
        'allowDetails',
        'Enable details to check required attendees.',
        target.accountId,
    );
    requireCapability(ctx, 'allowAvailability', 'Enable availability.', target.accountId);
    const details = await deps.details(selected);
    ctx.assertActive();
    const options = await alternatives({
        event: target,
        events,
        attendees: details.attendees,
        now,
        from: 9,
        until: 18,
        load: async (request) => {
            ctx.assertActive();
            const response = await deps.availability(request, target.accountId);
            if (!response) throw new McpToolError('unavailable', 'Missing availability.');
            inspect?.(request, response);
            return response;
        },
    });
    ctx.assertActive();
    return options;
}

export async function previewMove(
    target: McpEventTarget,
    times: Pick<CalendarEvent, 'start' | 'end'>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    const start = Date.parse(times.start);
    const end = Date.parse(times.end);
    const duration = (end - start) / 60_000;
    if (!Number.isInteger(duration) || duration < 15 || duration > 240)
        throw new McpToolError('invalid_argument', 'Choose a 15–240 minute slot for a preview.');
    const event = { ...target.event, ...times };
    const events = ctx.view.events.filter((e) => e.showAs !== 'free' && isEngaged(e));
    const overlaps = conflictsOf(event, events);
    const states: string[] = [];
    const options = await suggestions({ ...target, event }, ctx, deps, events, (req, answer) => {
        if (answer.start !== req.start || answer.end !== req.end) {
            states.push('unknown');
            return;
        }
        states.push(slotStatus(answer.self, answer, start, end));
        for (const email of req.emails) {
            if (answer.self && emailKey(email) === emailKey(answer.self.email)) continue;
            const person = answer.people.find((p) => emailKey(p.email) === emailKey(email));
            states.push(slotStatus(person, answer, start, end));
        }
    });
    const partial = options.partial || states.includes('unknown');
    return {
        updated: false,
        partial,
        available: !partial && !overlaps.length && states.every((state) => state === 'free'),
        busy: states.filter((state) => state === 'busy').length,
        conflicts: overlaps.slice(0, 5).map((e) => ({
            event_id: ctx.ids.idFor(e.id),
            start: e.start,
            end: e.end,
            title: displayedTitle(e, ctx),
        })),
        total_conflicts: overlaps.length,
        alternatives: options.choices.filter((item) => Date.parse(item.start) !== start),
    };
}
