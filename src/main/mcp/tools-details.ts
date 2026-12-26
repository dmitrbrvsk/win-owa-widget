// Directory and details tools: attendees, descriptions, people, free slots, org chart.
import { isEmail, normalizeEmail } from '../../shared/email';
import {
    checkKeys,
    optionalBoolean,
    optionalInt,
    optionalString,
    periodRange,
    stringList,
} from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';
import { oneLine } from '../../shared/text';
import { type CalendarEvent, type EventAttendee, type EventDetails } from '../../shared/types';

import { findFreeSlots, gridStart, upcomingWeek } from './free-slots';
import {
    chooseAccount,
    detailsVisible,
    displayedTitle,
    requireCapability,
    strictEmail,
    toolMetadata,
} from './tool-common';
import { type NewToolDeps } from './tool-types';
import { type ToolContext } from './toolbox';

const MAX_ATTENDEES = 60;

function targetOf(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    const handle = optionalString(args, 'event_id', 200);
    if (!handle) throw new McpToolError('invalid_argument', 'event_id is required');
    const target = deps.findEvent(handle, ctx);
    if (!target) throw new McpToolError('not_found', 'Event not found; list events again.');
    return { handle, target };
}

export async function eventDetails(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, ['event_id']);
    const { handle, target } = targetOf(args, ctx, deps);
    requireCapability(
        ctx,
        'allowDetails',
        'Reading attendees and descriptions is turned off in OWA Widget MCP settings.',
        target.accountId,
    );
    // Privacy mode hides meeting text entirely, including details of meetings whose id is known.
    if (!detailsVisible(target.event, ctx))
        throw new McpToolError('unavailable', 'Meeting details are hidden in privacy mode.');
    const details = await deps.details(target).catch((): EventDetails | undefined => undefined);
    const attendees = (details?.attendees ?? [])
        .slice(0, MAX_ATTENDEES)
        .map((attendee: EventAttendee) => ({
            name: oneLine(attendee.name, 120),
            email: attendee.email,
            kind: attendee.kind,
            response: attendee.response,
        }));
    return {
        ...deps.project(target.event, handle, ctx, true),
        attendees,
        description: details?.bodyText ? oneLine(details.bodyText, 4000) : undefined,
        metadata: toolMetadata(ctx),
    };
}

export async function findPeople(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, ['query', 'limit', 'account_id']);
    const query = optionalString(args, 'query', 100)?.trim();
    if (!query || query.length < 2)
        throw new McpToolError('invalid_argument', 'query must be 2 to 100 characters');
    const limit = optionalInt(args, 'limit', 1, 20) ?? 8;
    const requested = optionalString(args, 'account_id', 100);
    const accountId = chooseAccount(
        ctx,
        'allowPeople',
        'Address book search is turned off in OWA Widget MCP settings.',
        requested,
    );
    const people = await deps.resolvePeople(query, accountId);
    return {
        people: people.slice(0, limit).map((person) => ({
            name: oneLine(person.name, 120),
            email: person.email,
        })),
        metadata: toolMetadata(ctx),
    };
}

export async function findFreeSlotsTool(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, ['emails', 'from', 'to', 'duration_minutes', 'account_id']);
    const rawEmails = stringList(args, 'emails', 20);
    if (!rawEmails.length) throw new McpToolError('invalid_argument', 'emails is required');
    const uniqueEmails = [
        ...new Set(
            rawEmails.map((raw) => {
                if (!isEmail(raw))
                    throw new McpToolError('invalid_argument', 'emails must be valid addresses');
                return normalizeEmail(raw);
            }),
        ),
    ];
    const duration = optionalInt(args, 'duration_minutes', 5, 480) ?? 30;
    const requested = optionalString(args, 'account_id', 100);
    const accountId = chooseAccount(
        ctx,
        'allowAvailability',
        'Free/busy lookups are turned off in OWA Widget MCP settings.',
        requested,
    );
    const now = deps.now().getTime();
    const period = periodRange(args, upcomingWeek(now), 14 * 86_400_000);
    if (Math.abs(period.from - now) > 3 * 366 * 86_400_000)
        throw new McpToolError('invalid_argument', 'The period is too far from today');
    const availability = await deps.availability(
        { emails: uniqueEmails, start: gridStart(period.from), end: period.end },
        accountId,
    );
    // No calendar behind the account is not "everybody is free".
    if (!availability) throw new McpToolError('unavailable', 'Account is not configured.');
    return {
        slots: findFreeSlots(availability, Math.max(period.from, now), period.to, duration),
        people: availability.people.map((person) => ({
            email: person.email,
            failed: person.failed === true,
            error: person.failed ? person.error : undefined,
        })),
        metadata: toolMetadata(ctx),
    };
}

export async function orgChart(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    checkKeys(args, ['email', 'account_id']);
    const requested = optionalString(args, 'account_id', 100);
    const accountId = chooseAccount(
        ctx,
        'allowPeople',
        'Address book lookups are turned off in OWA Widget MCP settings.',
        requested,
    );
    const email =
        strictEmail(optionalString(args, 'email', 256)?.trim()) ?? (await deps.ownEmail(accountId));
    if (!email) throw new McpToolError('invalid_argument', 'email is required');
    const hierarchy = await deps.org(email, accountId);
    if (!hierarchy) return { in_directory: false, metadata: toolMetadata(ctx) };
    return {
        in_directory: true,
        manager: hierarchy.manager,
        management_chain: hierarchy.managementChain,
        peers: hierarchy.peers,
        direct_reports: hierarchy.directReports,
        metadata: toolMetadata(ctx),
    };
}

export async function profileOf(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, ['email', 'account_id']);
    const email = strictEmail(optionalString(args, 'email', 256)?.trim());
    if (!email) throw new McpToolError('invalid_argument', 'email is required');
    const accountId = chooseAccount(
        ctx,
        'allowPeople',
        'Address book lookups are turned off in OWA Widget MCP settings.',
        optionalString(args, 'account_id', 100),
    );
    const profile = await deps.profile(email, accountId);
    return profile
        ? { ...profile, in_directory: true, metadata: toolMetadata(ctx) }
        : { in_directory: false, metadata: toolMetadata(ctx) };
}

function textMatches(text: string | undefined, needle: string, words: readonly string[]) {
    if (!text) return false;
    const hay = text.toLowerCase();
    return hay.includes(needle) || words.every((word) => hay.includes(word));
}
function eventOwnMatch(event: CalendarEvent, ctx: ToolContext, needle: string, words: string[]) {
    if (textMatches(displayedTitle(event, ctx), needle, words)) return 'title';
    return detailsVisible(event, ctx) && textMatches(event.organizer, needle, words)
        ? 'organizer'
        : '';
}

function attendeeMatch(details: EventDetails, needle: string, words: readonly string[]): boolean {
    return details.attendees.some(
        (attendee) =>
            textMatches(attendee.name, needle, words) || textMatches(attendee.email, needle, words),
    );
}

interface PersonMatch {
    event: CalendarEvent;
    distance: number;
    match: string;
}

async function collectPersonMatches(
    person: string,
    window: { from: number; to: number },
    includeCancelled: boolean,
    ctx: ToolContext,
    deps: NewToolDeps,
): Promise<PersonMatch[]> {
    const needle = person.toLowerCase();
    const words = needle.split(/\s+/).filter(Boolean);
    const now = deps.now().getTime();
    const matches: PersonMatch[] = [];
    for (const event of ctx.view.events) {
        if (!includeCancelled && (event.isCancelled || event.responseType === 'declined')) continue;
        const start = Date.parse(event.start);
        const end = Date.parse(event.end);
        if (end <= window.from || start >= window.to) continue;
        let kind = eventOwnMatch(event, ctx, needle, words);
        if (!kind && detailsVisible(event, ctx)) {
            try {
                const target = deps.findEvent(ctx.ids.idFor(event.id), ctx);
                // Sequential and capped at 200 events; attendee lookup is the only way to match a person.
                // eslint-disable-next-line no-await-in-loop
                if (target && attendeeMatch(await deps.details(target), needle, words))
                    kind = 'attendee';
            } catch {
                // Details unavailable for one meeting; skip it rather than failing the whole lookup.
            }
        }
        if (!kind) continue;
        matches.push({ event, distance: Math.abs(start - now), match: kind });
        if (matches.length >= 200) break;
    }
    return matches;
}

export async function findEventsWithPerson(
    args: Record<string, unknown>,
    ctx: ToolContext,
    deps: NewToolDeps,
) {
    checkKeys(args, [
        'person',
        'from',
        'to',
        'include_declined_and_cancelled',
        'limit',
        'account_id',
    ]);
    const person = optionalString(args, 'person', 256)?.trim();
    if (!person || person.length < 2)
        throw new McpToolError('invalid_argument', 'person must be 2 to 256 characters');
    const requested = optionalString(args, 'account_id', 100);
    const allowed = ctx.view.allowedAccounts;
    if (requested && allowed && !allowed.has(requested))
        throw new McpToolError('not_found', 'Account not available.');
    const includeCancelled = optionalBoolean(args, 'include_declined_and_cancelled') ?? false;
    const limit = optionalInt(args, 'limit', 1, 100) ?? 20;
    const now = deps.now().getTime();
    const period = periodRange(
        args,
        { from: now - 30 * 86_400_000, to: now + 30 * 86_400_000 },
        366 * 86_400_000,
    );
    const scopedEvents = ctx.view.events.filter((e) =>
        requested
            ? e.accountId === requested
            : !allowed || (e.accountId && allowed.has(e.accountId)),
    );
    const scoped = { ...ctx, view: { ...ctx.view, events: scopedEvents } };
    const matches = await collectPersonMatches(
        person,
        { from: period.from, to: period.to },
        includeCancelled,
        scoped,
        deps,
    );
    matches.sort((a, b) => a.distance - b.distance || a.event.start.localeCompare(b.event.start));
    return {
        person,
        range: { start: period.start, end: period.end },
        total: matches.length,
        truncated: matches.length > limit,
        matches: matches.slice(0, limit).map(({ event, match }) => ({
            ...deps.project(event, ctx.ids.idFor(event.id), ctx),
            match,
        })),
        metadata: toolMetadata(ctx),
    };
}
