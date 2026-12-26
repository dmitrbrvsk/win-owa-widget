import { argumentRecord, checkKeys, parseBound } from './mcpArgs';
import { McpToolError } from './mcpErrors';
import { parseIsoInstant } from './validateRecurrence';

const int = (min: number, max: number) => ({ kind: 'number', min, max }) as const;
const text = (max: number, min = 0) => ({ kind: 'text', min, max }) as const;
const list = (max: number, min = 0) => ({ kind: 'list', min, max }) as const;
const choice = <const T extends ReadonlyArray<string | number>>(values: T) =>
    ({ kind: 'choice', values }) as const;
const optional = <T extends object>(field: T) => ({ ...field, optional: true }) as const;
const flag = { kind: 'flag' } as const;
const date = { kind: 'date' } as const;
export type Field = (
    | ReturnType<typeof int | typeof text | typeof list | typeof choice>
    | typeof flag
    | typeof date
    | { kind: 'instant' }
) & { optional?: boolean };

const accountId = optional(text(100, 1));
const people = list(20);
const preferences = {
    account_id: accountId,
    duration_minutes: int(15, 240),
    work_start: optional(int(0, 23)),
    work_end: optional(int(1, 24)),
    weekends: optional(flag),
    skip_lunch: optional(flag),
    buffer_minutes: optional(choice([0, 5, 10, 15, 30])),
};
const instant = { kind: 'instant' } as const;
const guests = list(100);
const meetingFields = {
    required: optional(guests),
    optional: optional(guests),
    location: optional(text(500)),
    agenda: optional(text(20_000)),
};
const letterFields = {
    account_id: accountId,
    to: optional(guests),
    cc: optional(guests),
    subject: optional(text(255)),
    body: text(20_000, 1),
};
const eventId = text(200, 1);
const times = { start: instant, end: instant };
export const workflowFields = {
    get_weekly_review: { account_id: accountId, week_of: optional(date) },
    catch_up: {
        account_id: accountId,
        from: optional(date),
        to: optional(date),
    },
    cancel_scheduled_mail: { account_id: accountId, outbox_id: eventId },
    get_outbox: { account_id: accountId },
    create_meeting_from_mail: {
        ...times,
        account_id: accountId,
        message_id: text(300, 1),
        title: optional(text(500, 1)),
        agenda: optional(text(20_000)),
        location: optional(text(500)),
        preview: optional(flag),
    },
    schedule_mail: {
        ...letterFields,
        to: list(100, 1),
        subject: text(255, 1),
        send_at: instant,
    },
    save_mail_draft: {
        ...letterFields,
        kind: optional(choice(['new', 'reply', 'reply_all', 'forward'])),
        message_id: optional(text(300, 1)),
    },
    create_all_day_event: {
        account_id: accountId,
        ...meetingFields,
        title: text(500, 1),
        first_date: date,
        last_date: optional(date),
        show_as: optional(choice(['busy', 'free', 'tentative', 'oof'])),
    },
    resolve_calendar_conflicts: {
        event_id: optional(eventId),
        from: optional(text(40)),
        to: optional(text(40)),
        account_id: accountId,
    },
    create_recurring_meeting: {
        ...meetingFields,
        ...times,
        account_id: accountId,
        title: text(500, 1),
        frequency: choice(['daily', 'weekdays', 'weekly', 'biweekly']),
        count: int(2, 100),
        preview: optional(flag),
    },
    find_best_slots: {
        ...preferences,
        ...times,
        required: people,
        optional: optional(people),
        preferred: optional(choice(['morning', 'afternoon', 'any'])),
    },
    update_meeting: {
        event_id: eventId,
        ...meetingFields,
        title: optional(text(500, 1)),
        start: optional(instant),
        end: optional(instant),
    },
    watch_free_slots: { ...preferences, ...times, emails: list(20, 1) },
    find_unanswered_requests: {
        account_id: accountId,
        days: optional(int(1, 90)),
        min_age_hours: optional(int(0, 2160)),
        cursor: optional(text(200, 1)),
    },
    reschedule_meeting: { event_id: eventId, ...times, preview: optional(flag) },
};

type Value<F> = F extends { kind: 'number' }
    ? number
    : F extends { kind: 'flag' }
      ? boolean
      : F extends { kind: 'list' }
        ? string[]
        : F extends { kind: 'choice'; values: ReadonlyArray<infer T> }
          ? T
          : string;
type Input<T> = { [K in keyof T as T[K] extends { optional: true } ? never : K]: Value<T[K]> } & {
    [K in keyof T as T[K] extends { optional: true } ? K : never]?: Value<T[K]>;
};
export type WorkflowInput<K extends keyof typeof workflowFields> = Input<
    (typeof workflowFields)[K]
>;

function matches(field: Field, value: unknown): boolean {
    if (field.optional && value === undefined) return true;
    switch (field.kind) {
        case 'number':
            return (
                typeof value === 'number' &&
                Number.isInteger(value) &&
                value >= field.min &&
                value <= field.max
            );
        case 'text':
            return (
                typeof value === 'string' && value.length >= field.min && value.length <= field.max
            );
        case 'instant':
            return parseIsoInstant(value) !== null;
        case 'date':
            return (
                typeof value === 'string' &&
                value.length === 10 &&
                Number.isFinite(parseBound(value, 'date'))
            );
        case 'flag':
            return typeof value === 'boolean';
        case 'list':
            return (
                Array.isArray(value) &&
                value.length >= field.min &&
                value.length <= field.max &&
                value.every((e) => typeof e === 'string' && e.length > 0 && e.length <= 256)
            );
        case 'choice':
            return field.values.some((item) => item === value);
    }
}

export function workflowInput<K extends keyof typeof workflowFields>(
    tool: K,
    input: unknown,
): WorkflowInput<K> {
    try {
        const args = argumentRecord(input);
        const fields: Record<string, Field> = workflowFields[tool];
        checkKeys(args, Object.keys(fields));
        if (
            Object.entries(fields).every(([key, field]) =>
                matches(field, Object.hasOwn(args, key) ? args[key] : undefined),
            )
        )
            return args as WorkflowInput<K>;
    } catch {
        // Never forward a validation error containing caller data.
    }
    throw new McpToolError('invalid_argument', 'Invalid workflow arguments.');
}
