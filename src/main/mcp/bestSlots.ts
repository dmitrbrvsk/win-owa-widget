import { buildGrid, SLOT_MINUTES } from '../../shared/availability';
import { emailKey } from '../../shared/email';
import { McpToolError } from '../../shared/mcpErrors';
import { workflowInput } from '../../shared/mcpWorkflows';
import { DEFAULT_SMART_PREFERENCES, smartOptions } from '../../shared/smartAvailability';
import { parseAvailabilityRequest } from '../../shared/validate';

import { type ToolContext } from './toolbox';
import { chooseAccount, titleVisible } from './toolCommon';
import { type NewToolDeps } from './toolTypes';

export async function bestSlots(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    const data = workflowInput('find_best_slots', args);
    const id = chooseAccount(ctx, 'allowAvailability', 'Enable availability.', data.account_id);
    const now = deps.now();
    const from = data.work_start ?? 9;
    const until = data.work_end ?? 18;
    const optional = (data.optional ?? []).filter((e) =>
        data.required.every((r) => emailKey(r) !== emailKey(e)),
    );
    let req;
    try {
        req = parseAvailabilityRequest({ ...data, emails: [...data.required, ...optional] }, now);
    } catch {
        throw new McpToolError(
            'invalid_argument',
            'Check addresses and range (up to 20 people and 14 days).',
        );
    }
    if (from >= until || Date.parse(req.end) <= now.getTime())
        throw new McpToolError('invalid_argument', 'Check working hours and end time.');
    const result = await deps.availability(req, id);
    ctx.assertActive();
    if (
        !result?.self ||
        result.self.failed ||
        result.slotMinutes !== SLOT_MINUTES ||
        result.start !== req.start ||
        result.end !== req.end
    )
        return { slots: [], partial: true };
    const { self } = result;
    const people = req.emails
        .filter((e) => emailKey(e) !== emailKey(self.email))
        .map(
            (email) =>
                result.people.find((p) => emailKey(p.email) === emailKey(email)) ?? {
                    email,
                    failed: true,
                    digits: '',
                },
        );
    const grid = buildGrid(
        Date.parse(req.start),
        Date.parse(req.end),
        [{ ...self, self: true }, ...people],
        { workdayStartHour: from, workdayEndHour: until, showWeekends: data.weekends ?? false },
    );
    const slots = smartOptions(grid, data.duration_minutes, now, {
        optionalEmails: optional,
        ownEvents: ctx.view.events.filter((e) => titleVisible(e, ctx)),
        preferences: {
            ...DEFAULT_SMART_PREFERENCES,
            preferredTime: data.preferred ?? 'any',
            bufferMinutes: data.buffer_minutes ?? 0,
            strictRequired: true,
            avoidLunch: data.skip_lunch ?? true,
        },
    });
    const length = Math.ceil(
        (Date.parse(req.end) - Date.parse(req.start)) / (SLOT_MINUTES * 60_000),
    );
    return {
        slots: slots.map((slot) => ({
            start: new Date(slot.start).toISOString(),
            end: new Date(slot.end).toISOString(),
            score: slot.score,
            preferred: slot.preferred,
            required_tentative: slot.tentative.length,
            optional_free: slot.optionalFree,
            optional_total: slot.optionalCount,
            optional_unknown: slot.optionalUnknown.length,
        })),
        partial: [self, ...people].some(
            (p) => p.failed || p.digits.length < length || /[^0-3]/.test(p.digits),
        ),
    };
}
