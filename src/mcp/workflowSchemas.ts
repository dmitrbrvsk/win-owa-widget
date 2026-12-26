import { z } from 'zod';

import { type Field, workflowFields } from '../shared/mcpWorkflows';

// Only the standalone adapter needs Zod. Build its public schema from the same
// field constraints used at the local bridge boundary.
function schema(field: Field): z.ZodType {
    switch (field.kind) {
        case 'flag':
            return z.boolean();
        case 'number':
            return z.number().int().min(field.min).max(field.max);
        case 'date':
            return z.iso.date();
        case 'instant':
            return z.iso.datetime({ offset: true }).max(40);
        case 'list':
            return z.array(z.string().min(1).max(256)).min(field.min).max(field.max);
        case 'text':
            return z.string().min(field.min).max(field.max);
        case 'choice':
            return z.literal(field.values);
    }
}

function object(fields: Record<string, Field>) {
    return z.strictObject(
        Object.fromEntries(
            Object.entries(fields).map(([key, field]) => {
                const value = schema(field);
                return [key, field.optional ? value.optional() : value];
            }),
        ),
    );
}

export const workflowSchemas = Object.fromEntries(
    Object.entries(workflowFields).map(([key, fields]) => [key, object(fields)]),
) as Record<keyof typeof workflowFields, ReturnType<typeof object>>;

export const workflowDescriptions = {
    get_weekly_review:
        'Build a weekly report from one mailbox and calendar for the local Monday–Sunday week containing week_of. Summarize themes, possible decisions, blockers, commitments and upcoming plans. Cite threads. Verify results before claiming completion or attendance.',
    catch_up:
        'Return after an absence. Gather prioritized mail, possible requests and decisions, calendar changes visible as cancelled events, meetings during absence and upcoming invitations. Inclusive local dates, default past 14 days. Cite sources. Never infer attendance or decisions from a title.',
    cancel_scheduled_mail:
        'Cancel a waiting widget outbox item after native confirmation. Cannot recall sent mail. Use outbox_id from get_outbox.',
    get_outbox:
        'List scheduled messages in the local widget outbox, due times, states and temporary outbox_id values. Requires outbox access.',
    create_meeting_from_mail:
        'Invite the sender and To of one selected message, Cc optional. Excludes yourself. Supply a short agenda derived from the thread. No automatic copying of email bodies or files. Preview before booking. Requires mail read and calendar creation.',
    schedule_mail:
        'Queue a new email in the local widget outbox after confirmation. Requires mail send and outbox permissions. Use a future timestamp with zone. Delivery requires a running, connected widget.',
    save_mail_draft:
        'Save an unsent message in Exchange Drafts after native confirmation. Defaults to new. Reply and forward require a message_id and mail read permission. Never sends.',
    create_all_day_event:
        'Create an all-day event. Dates are local YYYY-MM-DD. Last date is inclusive and defaults to first date. Requires creation permission and native confirmation.',
    resolve_calendar_conflicts:
        'Read-only conflict plan for the loaded week or selected event. Pass event_id to check up to three alternate times with required participants. Never changes the calendar.',
    create_recurring_meeting:
        'Check up to the first 12 occurrences and create the series after native confirmation. Requires creation and availability permissions. Conflicts or missing required availability block creation. Set preview to true for checks only.',
    find_best_slots:
        'Rank up to five common time slots over at most 14 days. Unknown or busy required attendees block a slot. Optional guests affect ranking. Working hours are local.',
    update_meeting:
        'Patch a timed meeting you organize. Omitted fields stay unchanged. Provide both dates to move. Attendee arrays replace the given role. Requires edit permission and native confirmation.',
    watch_free_slots:
        'Start a background Windows notification for a common slot, up to 14 days. Working hours are local. Manage or stop in the availability window. Requires availability and native consent. Does not book.',
    find_unanswered_requests:
        'Find possible outgoing requests with no subsequent reply in the same conversation. Defaults to 14 days and minimum age 24h. Use next_cursor alone to continue. Confirm intent from the excerpt.',
    reschedule_meeting:
        'Move a timed meeting you organize, only the selected occurrence. Use preview=true first for availability, conflicts and alternatives (15–240 min, details and availability permissions). Requires edit permission and native confirmation.',
};
