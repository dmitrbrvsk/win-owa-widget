import { expect, it } from 'vitest';

import { workflowDescriptions, workflowSchemas } from '../src/mcp/workflowSchemas';
import { isMcpWriteTool, MCP_TOOL_NAMES } from '../src/shared/mcp';
import { type workflowFields, type WorkflowInput, workflowInput } from '../src/shared/mcpWorkflows';

type Name = keyof typeof workflowFields;
const range = { start: '2027-01-12T10:00:00+03:00', end: '2027-01-12T11:00:00+03:00' };
const title = 'Review';
const attendees = ['guest@example.test'];
const samples = {
    reschedule_meeting: [{ event_id: 'event', ...range, preview: true }, true],
    find_unanswered_requests: [{ days: 10, min_age_hours: 12 }, false],
    watch_free_slots: [{ ...range, emails: attendees, duration_minutes: 30 }, true],
    update_meeting: [{ event_id: 'event', title }, true],
    find_best_slots: [
        { ...range, required: attendees, duration_minutes: 20, buffer_minutes: 5 },
        false,
    ],
    create_recurring_meeting: [{ ...range, title, frequency: 'weekly', count: 3 }, true],
    resolve_calendar_conflicts: [{ event_id: 'event' }, false],
    create_all_day_event: [{ title, first_date: '2027-01-12' }, true],
    save_mail_draft: [{ body: 'Draft' }, true],
    schedule_mail: [{ body: 'Text', to: attendees, subject: title, send_at: range.start }, true],
    create_meeting_from_mail: [{ message_id: 'message', ...range }, true],
    get_outbox: [{}, false],
    cancel_scheduled_mail: [{ outbox_id: 'opaque' }, true],
    catch_up: [{ from: '2026-10-12', to: '2026-10-14' }, false],
    get_weekly_review: [{ week_of: '2026-10-12' }, false],
} satisfies { [K in Name]: [WorkflowInput<K>, boolean] };

it.each(Object.keys(samples) as Name[])(
    'validates %s at the adapter and bridge boundaries',
    (name) => {
        const [args, write] = samples[name];
        expect(MCP_TOOL_NAMES).toContain(name);
        expect(isMcpWriteTool(name)).toBe(write);
        expect(workflowDescriptions[name]).toBeTruthy();
        expect(workflowSchemas[name].parse(args)).toEqual(args);
        expect(workflowInput(name, args)).toEqual(args);
        const extra = { ...args, unknown: 'do not echo' };
        expect(workflowSchemas[name].safeParse(extra).success).toBe(false);
        expect(() => workflowInput(name, extra)).toThrow('Invalid workflow arguments.');
    },
);

it.each([
    ['create_all_day_event', { first_date: '2027-02-29' }],
    ['schedule_mail', { send_at: '2027-01-12T10:00:00' }],
    ['watch_free_slots', { emails: [] }],
    ['create_recurring_meeting', { count: 101 }],
    ['find_best_slots', { buffer_minutes: 25 }],
    ['find_unanswered_requests', { days: -1 }],
    ['update_meeting', { title: 'x'.repeat(501) }],
    ['catch_up', { to: '2026-13-02' }],
] as const)('rejects invalid %s fields consistently', (name, patch) => {
    const args = { ...samples[name][0], ...patch };
    expect(workflowSchemas[name].safeParse(args).success).toBe(false);
    expect(() => workflowInput(name, args)).toThrow('Invalid workflow arguments.');
});
