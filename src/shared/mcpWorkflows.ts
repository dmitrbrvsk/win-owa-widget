import { z } from 'zod';
import { McpToolError } from './mcpErrors';

const account_id = z.string().min(1).max(100).optional();
const people = z.array(z.string().min(1).max(256)).max(20);
const preferences = {
    account_id,
    duration_minutes: z.number().int().min(15).max(240),
    work_start: z.number().int().min(0).max(23).optional(),
    work_end: z.number().int().min(1).max(24).optional(),
    weekends: z.boolean().optional(),
    skip_lunch: z.boolean().optional(),
    buffer_minutes: z.literal([0, 5, 10, 15, 30]).optional(),
};
const instant = z.iso.datetime({ offset: true }).max(40);
const guests = z.array(z.string().min(1).max(256)).max(100);
const meetingFields = {
    required: guests.optional(),
    optional: guests.optional(),
    location: z.string().max(500).optional(),
    agenda: z.string().max(20000).optional(),
};
const letterFields = {
    account_id,
    to: guests.optional(),
    cc: guests.optional(),
    subject: z.string().max(255).optional(),
    body: z.string().min(1).max(20000),
};
const eventId = z.string().min(1).max(200);
const times = { start: instant, end: instant };
export const workflowSchemas = {
    get_weekly_review: z.strictObject({ account_id, week_of: z.iso.date().optional() }),
    catch_up: z.strictObject({
        account_id,
        from: z.iso.date().optional(),
        to: z.iso.date().optional(),
    }),
    cancel_scheduled_mail: z.strictObject({ account_id, outbox_id: eventId }),
    get_outbox: z.strictObject({ account_id }),
    create_meeting_from_mail: z.strictObject({
        ...times,
        account_id,
        message_id: z.string().min(1).max(300),
        title: z.string().min(1).max(500).optional(),
        agenda: z.string().max(20000).optional(),
        location: z.string().max(500).optional(),
        preview: z.boolean().optional(),
    }),
    schedule_mail: z.strictObject({
        ...letterFields,
        to: guests.min(1),
        subject: z.string().min(1).max(255),
        send_at: instant,
    }),
    save_mail_draft: z.strictObject({
        ...letterFields,
        kind: z.enum(['new', 'reply', 'reply_all', 'forward']).optional(),
        message_id: z.string().min(1).max(300).optional(),
    }),
    create_all_day_event: z.strictObject({
        account_id,
        ...meetingFields,
        title: z.string().min(1).max(500),
        first_date: z.iso.date(),
        last_date: z.iso.date().optional(),
        show_as: z.enum(['busy', 'free', 'tentative', 'oof']).optional(),
    }),
    resolve_calendar_conflicts: z.strictObject({
        event_id: eventId.optional(),
        from: z.string().max(40).optional(),
        to: z.string().max(40).optional(),
        account_id,
    }),
    create_recurring_meeting: z.strictObject({
        ...meetingFields,
        ...times,
        account_id,
        title: z.string().min(1).max(500),
        frequency: z.enum(['daily', 'weekdays', 'weekly', 'biweekly']),
        count: z.number().int().min(2).max(100),
        preview: z.boolean().optional(),
    }),
    find_best_slots: z.strictObject({
        ...preferences,
        ...times,
        required: people,
        optional: people.optional(),
        preferred: z.enum(['morning', 'afternoon', 'any']).optional(),
    }),
    update_meeting: z.strictObject({
        event_id: eventId,
        ...meetingFields,
        title: z.string().min(1).max(500).optional(),
        start: instant.optional(),
        end: instant.optional(),
    }),
    watch_free_slots: z.strictObject({ ...preferences, ...times, emails: people.min(1) }),
    find_unanswered_requests: z.strictObject({
        account_id,
        days: z.number().int().min(1).max(90).optional(),
        min_age_hours: z.number().int().min(0).max(2160).optional(),
        cursor: z.string().min(1).max(200).optional(),
    }),
    reschedule_meeting: z.strictObject({ event_id: eventId, ...times }),
};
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
