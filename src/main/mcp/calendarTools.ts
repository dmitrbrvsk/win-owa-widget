// Dispatcher for the tools beyond the original four read-only ones.
import { argumentRecord } from '../../shared/mcpArgs';

import { bestSlots } from './bestSlots';
import { createSeries } from './createSeries';
import { explicitAccount } from './mailAccounts';
import { reschedule, updateMeeting } from './meetingUpdates';
import { resolveConflicts } from './resolveConflicts';
import { type Toolbox, type ToolContext } from './toolbox';
import { cancelMeeting, createAllDay, createMeeting, respondToMeeting } from './toolsActions';
import { currentAndNext, getChanges, listEvents, matchEvent } from './toolsAgenda';
import { morningBriefing, searchMeetingContext } from './toolsBriefing';
import {
    eventDetails,
    findEventsWithPerson,
    findFreeSlotsTool,
    findPeople,
    orgChart,
    profileOf,
} from './toolsDetails';
import { scheduleStats } from './toolsStats';
import { type NewToolDeps } from './toolTypes';
import { watchFreeSlots } from './workflowWatch';

type ToolHandler = (
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) => Record<string, unknown> | Promise<Record<string, unknown>>;

function handlers(deps: NewToolDeps): Record<string, ToolHandler> {
    return {
        create_recurring_meeting: createSeries,
        resolve_calendar_conflicts: resolveConflicts,
        find_best_slots: bestSlots,
        watch_free_slots: watchFreeSlots,
        update_meeting: updateMeeting,
        reschedule_meeting: reschedule,
        get_morning_briefing: morningBriefing,
        search_meeting_context: searchMeetingContext,
        get_changes: (args, ctx) => getChanges(args, ctx),
        get_current_and_next: (args, ctx) => currentAndNext(args, ctx, deps),
        list_events: (args, ctx) => listEvents(args, ctx, deps),
        get_event_details: (args, ctx) => eventDetails(args, ctx, deps),
        find_people: (args, ctx) => findPeople(args, ctx, deps),
        find_free_slots: (args, ctx) => findFreeSlotsTool(args, ctx, deps),
        match_event: (args, ctx) => matchEvent(args, ctx, deps),
        get_schedule_stats: (args, ctx) => scheduleStats(args, ctx, deps),
        find_events_with_person: (args, ctx) => findEventsWithPerson(args, ctx, deps),
        get_my_org: (args, ctx) => orgChart(args, ctx, deps),
        get_person_profile: (args, ctx) => profileOf(args, ctx, deps),
        create_all_day_event: createAllDay,
        create_meeting: (args, ctx) => createMeeting(args, ctx, deps),
        cancel_meeting: (args, ctx) => cancelMeeting(args, ctx, deps),
        respond_to_meeting: (args, ctx) => respondToMeeting(args, ctx, deps),
    };
}

export class NewCalendarTools implements Toolbox {
    private readonly table: Record<string, ToolHandler>;

    constructor(private readonly deps: NewToolDeps) {
        this.table = handlers(deps);
    }

    close() {
        this.deps.close?.();
    }

    async handle(
        tool: string,
        raw: unknown,
        ctx: ToolContext,
    ): Promise<Record<string, unknown> | undefined> {
        const handler = this.table[tool];
        if (!handler) return undefined;
        const args = argumentRecord(raw);
        // The client knows accounts by the temporary ids of get_status.
        const account = args.account_id;
        return handler(
            typeof account === 'string'
                ? { ...args, account_id: explicitAccount(ctx, account) }
                : args,
            ctx,
            this.deps,
        );
    }
}

export type { NewToolDeps } from './toolTypes';
export { findFreeSlots } from './freeSlots';
