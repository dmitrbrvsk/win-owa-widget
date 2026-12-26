import { alternatives, shorter } from '../../shared/alternatives';
import { conflictsOf } from '../../shared/conflicts';
import { isEffectivelyCancelled, isEngaged } from '../../shared/events';
import { periodRange } from '../../shared/mcpArgs';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { type CalendarEvent } from '../../shared/types';

import { type ToolContext } from './toolbox';
import {
    displayedTitle,
    loadedEvent,
    requireCapability,
    selectAccount,
    toolMetadata,
} from './toolCommon';
import { type NewToolDeps } from './toolTypes';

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
    requireCapability(
        ctx,
        'allowDetails',
        'Enable details to check required attendees.',
        target.accountId,
    );
    requireCapability(ctx, 'allowAvailability', 'Enable availability.', target.accountId);
    const selected = deps.findEvent(data.event_id, ctx);
    if (!selected) throw new McpToolError('not_found', 'Meeting unavailable.');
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
            return response;
        },
    });
    ctx.assertActive();
    return { ...result, alternatives: options };
}
