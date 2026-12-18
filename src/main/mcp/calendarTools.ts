// New calendar MCP tools: pure orchestration over injected dependencies, unit-testable without Electron.
import { type McpAccess } from '../../shared/mcp';
import { argumentRecord, checkKeys, optionalBoolean, optionalInt, optionalString, periodRange, stringList } from '../../shared/mcpArgs';
import { meetingStats, type StatsWorkday } from '../../shared/stats';
import { oneLine } from '../../shared/text';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
    type CreateMeetingInput,
    type EventAttendee,
    type EventDetails,
    type PersonSuggestion,
    type RsvpAction,
} from '../../shared/types';
import { parseIsoInstant } from '../../shared/validate';

import {
    type CatalogEntry,
    catalogEntry,
    catalogMetadata,
    catalogTitle,
    type McpCalendarView,
} from './catalogProjection';
import { type Toolbox, type ToolContext } from './toolbox';

export type McpErrorCode =
    | 'setting_disabled'
    | 'invalid_argument'
    | 'not_found'
    | 'not_supported'
    | 'past_event'
    | 'exchange_error'
    | 'stale';

export class McpToolError extends Error {
    constructor(
        readonly code: McpErrorCode,
        message: string,
    ) {
        super(message);
    }
}

export interface McpEventTarget {
    event: CalendarEvent;
    accountId?: string;
    /** Account-local event id used for Exchange calls. */
    localId: string;
}

export interface NewToolDeps {
    /** The signed-in user's own address of the selected account when Exchange tells it. */
    ownEmail(accountId?: string): Promise<string | undefined>;
    now(): Date;
    /** Resolve an account-local event id to an event of the allowed calendars. */
    findEvent(handle: string, ctx: ToolContext): McpEventTarget | undefined;
    project(
        event: CalendarEvent,
        id: string,
        ctx: ToolContext,
        withDetails?: boolean,
    ): Record<string, unknown>;
    details(target: McpEventTarget): Promise<EventDetails>;
    resolvePeople(query: string, accountId?: string): Promise<PersonSuggestion[]>;
    org(email: string, accountId?: string): Promise<OrgHierarchy | undefined>;
    profile(email: string, accountId?: string): Promise<PersonProfile | undefined>;
    availability(req: AvailabilityRequest, accountId?: string): Promise<AvailabilityResult>;
    createMeeting(
        input: CreateMeetingInput,
        accountId?: string,
    ): Promise<{ status: 'created' | 'cancelled' }>;
    cancelMeeting(target: McpEventTarget): Promise<{ status: string }>;
    respond(target: McpEventTarget, action: RsvpAction, message?: string): Promise<void>;
}

export interface OrgPerson {
    name: string;
    email: string;
    title?: string;
}
export interface OrgHierarchy {
    manager?: OrgPerson;
    managementChain: OrgPerson[];
    peers: OrgPerson[];
    directReports: OrgPerson[];
    inDirectory: boolean;
}
export interface PersonProfile {
    name: string;
    email: string;
    title?: string;
    department?: string;
    office?: string;
    city?: string;
    company?: string;
    manager?: OrgPerson;
    directReportsCount?: number;
    isDistributionList?: boolean;
    inDirectory: boolean;
}

const MAX_ATTENDEES = 60;

function titlesAllowed(access: McpAccess, view: McpCalendarView): boolean {
    return access.allowTitles === true && !view.privacyMode;
}

function titleFor(event: CalendarEvent, ctx: ToolContext): string | undefined {
    const access = ctx.accessFor(event.accountId);
    if (!titlesAllowed(access, ctx.view)) return undefined;
    if (ctx.view.titleAccounts && event.accountId && !ctx.view.titleAccounts.has(event.accountId))
        return undefined;
    return catalogTitle(event);
}

export class NewCalendarTools implements Toolbox {
    constructor(private readonly deps: NewToolDeps) {}

    reset(): void {
        // The feed and opaque ids own their state; nothing else is cached here.
    }

    async handle(
        tool: string,
        raw: unknown,
        ctx: ToolContext,
    ): Promise<Record<string, unknown> | undefined> {
        const args = argumentRecord(raw);
        const time = this.deps.now();
        switch (tool) {
            case 'get_changes':
                return this.getChanges(args, ctx);
            case 'get_current_and_next':
                return this.currentAndNext(args, ctx, time);
            case 'list_events':
                return this.listEvents(args, ctx, time);
            case 'get_event_details':
                return this.eventDetails(args, ctx);
            case 'find_people':
                return this.findPeople(args, ctx);
            case 'find_free_slots':
                return this.findFreeSlots(args, ctx, time);
            case 'match_event':
                return this.matchEvent(args, ctx, time);
            case 'get_schedule_stats':
                return this.scheduleStats(args, ctx, time);
            case 'find_events_with_person':
                return this.findEventsWithPerson(args, ctx, time);
            case 'get_my_org':
                return this.orgChart(args, ctx);
            case 'get_person_profile':
                return this.profileOf(args, ctx);
            case 'create_meeting':
                return this.createMeeting(args, ctx, time);
            case 'cancel_meeting':
                return this.cancelMeeting(args, ctx, time);
            case 'respond_to_meeting':
                return this.respondToMeeting(args, ctx, time);
            default:
                return undefined;
        }
    }

    private metadata(ctx: ToolContext) {
        return catalogMetadata(ctx.view, titlesAllowed(ctx.access, ctx.view));
    }

    private requireCapability(
        ctx: ToolContext,
        name: keyof McpAccess,
        message: string,
        accountId?: string,
    ): void {
        if (ctx.accessFor(accountId)[name] !== true)
            throw new McpToolError('setting_disabled', message);
    }

    /** The account a tool acts for: the requested one if allowed, otherwise the first allowed. */
    private accountFor(ctx: ToolContext, requested?: string): string | undefined {
        if (!ctx.view.allowedAccounts) return requested ?? ctx.view.events[0]?.accountId;
        if (requested) return ctx.view.allowedAccounts.has(requested) ? requested : undefined;
        return [...ctx.view.allowedAccounts][0];
    }

    private entry(event: CalendarEvent): CatalogEntry | null {
        return catalogEntry(event);
    }

    private entries(ctx: ToolContext): CatalogEntry[] {
        const out: CatalogEntry[] = [];
        for (const event of ctx.view.events) {
            const entry = this.entry(event);
            if (entry) out.push(entry);
        }
        return out;
    }

    private getChanges(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['since_cursor', 'limit']);
        const since = optionalString(args, 'since_cursor', 100);
        const limit = optionalInt(args, 'limit', 1, 200) ?? 50;
        const result = ctx.feed.read(since, limit);
        return {
            ...result,
            changes: result.changes.map((change) => {
                const event = change.event ?? change.was;
                return {
                    seq: change.seq,
                    at: change.at,
                    type: change.type,
                    ...(event && change.type !== 'event_removed'
                        ? {
                              event_id: ctx.ids.idFor(event.id),
                              title: titleFor(event, ctx),
                              start: event.start,
                              end: event.end,
                          }
                        : {}),
                    changed: change.changed,
                };
            }),
            metadata: this.metadata(ctx),
        };
    }

    private currentAndNext(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, ['account_id']);
        const accountId = optionalString(args, 'account_id', 100);
        const entries = this.entries(ctx)
            .filter((e) => !accountId || e.event.accountId === accountId)
            .filter((e) => e.event.responseType !== 'declined' && !e.event.isCancelled);
        const project = (e: CalendarEvent) => this.deps.project(e, ctx.ids.idFor(e.id), ctx);
        const current = entries
            .filter((e) => e.start <= now.getTime() && e.end > now.getTime() && !e.event.isAllDay)
            .map((e) => project(e.event));
        const upcoming = entries
            .filter((e) => e.start > now.getTime())
            .toSorted((a, b) => a.start - b.start || a.end - b.end);
        const nextStart = upcoming[0]?.start;
        const next = upcoming
            .filter((e) => nextStart !== undefined && e.start <= nextStart + 5 * 60_000)
            .map((e) => project(e.event));
        const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
        const allDay = entries
            .filter((e) => e.event.isAllDay && e.start < dayEnd && e.end > dayStart)
            .map((e) => project(e.event));
        let freeUntil: string | null = null;
        if (!current.length) {
            const nextTimed = upcoming.find((e) => !e.event.isAllDay);
            if (nextTimed) freeUntil = new Date(nextTimed.start).toISOString();
        }
        return {
            now: now.toISOString(),
            current,
            next,
            all_day: allDay,
            free_until: freeUntil,
            metadata: this.metadata(ctx),
        };
    }

    private listEvents(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, [
            'from',
            'to',
            'account_id',
            'query',
            'response',
            'include_cancelled',
            'include_all_day',
            'limit',
        ]);
        const accountId = optionalString(args, 'account_id', 100);
        const query = optionalString(args, 'query', 200)?.toLowerCase();
        const responseFilter = new Set(stringList(args, 'response', 10));
        const includeCancelled = optionalBoolean(args, 'include_cancelled') ?? false;
        const includeAllDay = optionalBoolean(args, 'include_all_day') ?? true;
        const limit = optionalInt(args, 'limit', 1, 300) ?? 100;
        const period = periodRange(args, {
            from: new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(),
            to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime(),
        });
        const matches: CalendarEvent[] = [];
        for (const event of ctx.view.events) {
            if (accountId && event.accountId !== accountId) continue;
            if (!includeCancelled && event.isCancelled) continue;
            if (!includeAllDay && event.isAllDay) continue;
            if (responseFilter.size && !responseFilter.has(event.responseType)) continue;
            const entry = this.entry(event);
            if (!entry || entry.end <= period.from || entry.start >= period.to) continue;
            if (query) {
                const hay = `${event.title} ${event.location ?? ''} ${event.organizer ?? ''}`.toLowerCase();
                if (!query.split(/\s+/).every((word) => hay.includes(word))) continue;
            }
            matches.push(event);
        }
        matches.sort((a, b) => a.start.localeCompare(b.start));
        return {
            range: { start: period.start, end: period.end },
            total: matches.length,
            truncated: matches.length > limit,
            meetings: matches
                .slice(0, limit)
                .map((e) => this.deps.project(e, ctx.ids.idFor(e.id), ctx)),
            metadata: this.metadata(ctx),
        };
    }

    private async eventDetails(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['event_id']);
        this.requireCapability(
            ctx,
            'allowDetails',
            'Reading attendees and descriptions is turned off in OWA Widget MCP settings.',
        );
        const handle = optionalString(args, 'event_id', 200);
        if (!handle) throw new McpToolError('invalid_argument', 'event_id is required');
        const target = this.deps.findEvent(handle, ctx);
        if (!target) throw new McpToolError('not_found', 'Event not found; list events again.');
        let details: EventDetails | undefined;
        try {
            details = await this.deps.details(target);
        } catch {
            details = undefined;
        }
        const attendees = (details?.attendees ?? [])
            .slice(0, MAX_ATTENDEES)
            .map((attendee: EventAttendee) => ({
                name: oneLine(attendee.name, 120),
                email: attendee.email,
                kind: attendee.kind,
                response: attendee.response,
            }));
        return {
            ...this.deps.project(target.event, handle, ctx, true),
            attendees,
            description: details?.bodyText ? oneLine(details.bodyText, 4000) : undefined,
            metadata: this.metadata(ctx),
        };
    }

    private async findPeople(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['query', 'limit']);
        this.requireCapability(ctx, 'allowPeople', 'Address book search is turned off in OWA Widget MCP settings.');
        const query = optionalString(args, 'query', 100)?.trim();
        if (!query || query.length < 2)
            throw new McpToolError('invalid_argument', 'query must be 2 to 100 characters');
        const limit = optionalInt(args, 'limit', 1, 20) ?? 8;
        const accountId = this.accountFor(ctx);
        this.requireCapability(
            ctx,
            'allowPeople',
            'Address book search is turned off in OWA Widget MCP settings.',
            accountId,
        );
        const people = await this.deps.resolvePeople(query, accountId);
        return {
            people: people.slice(0, limit).map((person) => ({
                name: oneLine(person.name, 120),
                email: person.email,
            })),
            metadata: this.metadata(ctx),
        };
    }

    private async findFreeSlots(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, ['emails', 'from', 'to', 'duration_minutes']);
        this.requireCapability(ctx, 'allowAvailability', 'Free/busy lookups are turned off in OWA Widget MCP settings.');
        const emails = stringList(args, 'emails', 20);
        if (!emails.length) throw new McpToolError('invalid_argument', 'emails is required');
        const duration = optionalInt(args, 'duration_minutes', 5, 480) ?? 30;
        const period = periodRange(
            args,
            { from: now.getTime(), to: now.getTime() + 7 * 86_400_000 },
            14 * 86_400_000,
        );
        const availability = await this.deps.availability(
            { emails, start: period.start, end: period.end },
            this.accountFor(ctx),
        );
        return {
            slots: findFreeSlots(availability, period.from, period.to, duration),
            people: availability.people.map((person) => ({
                email: person.email,
                failed: person.failed === true,
                error: person.failed ? person.error : undefined,
            })),
            metadata: this.metadata(ctx),
        };
    }

    private matchEvent(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, ['start', 'end', 'duration_minutes', 'title_hint', 'participants', 'limit']);
        const start = optionalString(args, 'start', 40);
        if (!start) throw new McpToolError('invalid_argument', 'start is required');
        const startMs = parseIsoInstant(start);
        if (startMs === null) throw new McpToolError('invalid_argument', 'Invalid start');
        const endRaw = optionalString(args, 'end', 40);
        const duration = optionalInt(args, 'duration_minutes', 1, 1440);
        let endMs = startMs;
        if (endRaw !== undefined) {
            if (duration !== undefined)
                throw new McpToolError('invalid_argument', 'Pass end or duration_minutes, not both');
            const parsed = parseIsoInstant(endRaw);
            if (parsed === null || parsed <= startMs)
                throw new McpToolError('invalid_argument', 'end must be later than start');
            if (parsed - startMs > 24 * 3_600_000)
                throw new McpToolError('invalid_argument', 'The interval can be at most 24 hours');
            endMs = parsed;
        } else if (duration !== undefined) endMs = startMs + duration * 60_000;
        const hint = optionalString(args, 'title_hint', 200);
        const participants = stringList(args, 'participants', 20);
        const limit = optionalInt(args, 'limit', 1, 10) ?? 3;
        const slack = 2 * 3_600_000;
        const candidates = this.entries(ctx)
            .filter((e) => e.start < endMs + slack && e.end > startMs - slack)
            .map((entry) => {
                const overlap = Math.max(
                    0,
                    Math.min(entry.end, endMs) - Math.max(entry.start, startMs),
                );
                const startOffset = (entry.start - startMs) / 60_000;
                let score = overlap / (endMs - startMs || 1);
                score += Math.max(0, 1 - Math.abs(startOffset) / 60) * 0.3;
                if (hint && entry.event.title.toLowerCase().includes(hint.toLowerCase()))
                    score += 0.2;
                if (participants.length) {
                    const hay = `${entry.event.organizer ?? ''} ${entry.event.title}`.toLowerCase();
                    const matched = participants.filter((p) => hay.includes(p.toLowerCase()));
                    score += (matched.length / participants.length) * 0.3;
                }
                return { entry, overlap, startOffset, score };
            })
            .filter(({ score }) => score > 0)
            .toSorted((a, b) => b.score - a.score || a.entry.start - b.entry.start);
        const top = candidates.slice(0, limit);
        const ambiguous = top.length > 1 && top[0].score - top[1].score < 0.05;
        const confidence = !top.length
            ? 'none'
            : top[0].score >= 0.75
              ? 'high'
              : top[0].score >= 0.45
                ? 'medium'
                : 'low';
        return {
            interval: {
                start: new Date(startMs).toISOString(),
                end: new Date(endMs).toISOString(),
            },
            candidates: top.map(({ entry, overlap, startOffset, score }) => ({
                ...this.deps.project(entry.event, ctx.ids.idFor(entry.event.id), ctx),
                score: Math.round(score * 100) / 100,
                overlap_minutes: Math.round(overlap / 60_000),
                start_offset_minutes: Math.round(startOffset),
            })),
            total_candidates: candidates.length,
            confidence,
            ambiguous,
            now: now.toISOString(),
            metadata: this.metadata(ctx),
        };
    }

    private scheduleStats(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, ['from', 'to', 'work_start', 'work_end']);
        const period = periodRange(
            args,
            {
                from: new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(),
                to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7).getTime(),
            },
            60 * 86_400_000,
        );
        const workStart = optionalInt(args, 'work_start', 0, 23) ?? 9;
        const workEnd = optionalInt(args, 'work_end', 1, 24) ?? 18;
        if (workEnd <= workStart)
            throw new McpToolError('invalid_argument', 'work_end must be later than work_start');
        const workday: StatsWorkday = {
            workdayStartHour: workStart,
            workdayEndHour: workEnd,
        };
        const stats = meetingStats(
            ctx.view.events as CalendarEvent[],
            { kind: 'thisWeek', start: period.from, end: period.to },
            workday,
        );
        return {
            totals: {
                meetings: stats.meetings,
                meeting_hours: round(stats.hours, 2),
                busy_hours: round(stats.busyHours, 2),
                work_hours: round(stats.workHours, 2),
                busy_work_hours: round(stats.busyWorkHours, 2),
                meeting_share_of_work_time: round(stats.shareOfWork, 2),
                free_work_hours: round(stats.freeWorkHours, 2),
                avg_meeting_minutes: round(stats.avgMinutes, 1),
                back_to_back: stats.backToBack,
                all_day_meetings: stats.allDayMeetings,
            },
            longest_day: stats.longestDay
                ? {
                      date: new Date(stats.longestDay.date).toISOString(),
                      hours: round(stats.longestDay.hours, 2),
                      meetings: stats.longestDay.meetings,
                  }
                : null,
            people: stats.people.slice(0, 10).map((p) => ({
                name: oneLine(p.name, 120),
                hours: round(p.hours, 2),
                meetings: p.meetings,
            })),
            platforms: stats.platforms.map((p) => ({
                platform: p.platform,
                hours: round(p.hours, 2),
                meetings: p.meetings,
            })),
            metadata: this.metadata(ctx),
        };
    }

    private async findEventsWithPerson(
        args: Record<string, unknown>,
        ctx: ToolContext,
        now: Date,
    ) {
        checkKeys(args, ['person', 'from', 'to', 'include_declined_and_cancelled', 'limit']);
        const person = optionalString(args, 'person', 256)?.trim();
        if (!person || person.length < 2)
            throw new McpToolError('invalid_argument', 'person must be 2 to 256 characters');
        const includeCancelled = optionalBoolean(args, 'include_declined_and_cancelled') ?? false;
        const limit = optionalInt(args, 'limit', 1, 100) ?? 20;
        const needle = person.toLowerCase();
        const words = needle.split(/\s+/).filter(Boolean);
        const periods = periodRange(
            args,
            { from: now.getTime() - 30 * 86_400_000, to: now.getTime() + 30 * 86_400_000 },
            366 * 86_400_000,
        );
        const canSeeDetails = ctx.access.allowDetails === true;
        const out: Array<Record<string, unknown>> = [];
        const matches: Array<{ event: CalendarEvent; distance: number; match: string }> = [];
        for (const event of ctx.view.events) {
            if (!includeCancelled && (event.isCancelled || event.responseType === 'declined'))
                continue;
            const start = Date.parse(event.start);
            const end = Date.parse(event.end);
            if (end <= periods.from || start >= periods.to) continue;
            const fields = [event.organizer ?? '', event.title, event.location ?? '', event.bodyPreview ?? '']
                .join(' ')
                .toLowerCase();
            const titleMatch = fields.includes(needle) || words.every((word) => fields.includes(word));
            let matched = titleMatch;
            let matchType = titleMatch ? 'title_or_organizer' : '';
            if (!matched && canSeeDetails) {
                try {
                    const target = this.deps.findEvent(ctx.ids.idFor(event.id), ctx);
                    if (!target) continue;
                    // eslint-disable-next-line no-await-in-loop -- Attendee lookup is sequential and bounded by the candidate filters below.
                    const details = await this.deps.details(target);
                    const attendees = details.attendees
                        .map((a) => `${a.name} ${a.email ?? ''}`.toLowerCase())
                        .join(' ');
                    if (attendees.includes(needle) || words.every((word) => attendees.includes(word))) {
                        matched = true;
                        matchType = 'attendee';
                    }
                } catch {
                    // Details unavailable for one meeting; skip it rather than failing the whole lookup.
                }
            }
            if (!matched) continue;
            matches.push({
                event,
                distance: Math.abs(start - now.getTime()),
                match: event.isOrganizer ? 'organizer' : matchType,
            });
            if (matches.length >= 200) break;
        }
        matches.sort((a, b) => a.distance - b.distance || a.event.start.localeCompare(b.event.start));
        for (const { event, match } of matches.slice(0, limit)) {
            out.push({
                ...this.deps.project(event, ctx.ids.idFor(event.id), ctx),
                match,
                title: titleFor(event, ctx),
            });
        }
        return {
            person,
            range: { start: periods.start, end: periods.end },
            total: matches.length,
            truncated: matches.length > limit,
            matches: out,
            metadata: this.metadata(ctx),
        };
    }

    private async orgChart(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['email']);
        this.requireCapability(ctx, 'allowPeople', 'Address book lookups are turned off in OWA Widget MCP settings.');
        const accountId = this.accountFor(ctx);
        const email =
            optionalString(args, 'email', 256)?.trim() ??
            (await this.deps.ownEmail(accountId));
        if (!email) throw new McpToolError('invalid_argument', 'email is required');
        const hierarchy = await this.deps.org(email, accountId);
        if (!hierarchy) return { in_directory: false, metadata: this.metadata(ctx) };
        return {
            in_directory: true,
            manager: hierarchy.manager,
            management_chain: hierarchy.managementChain,
            peers: hierarchy.peers,
            direct_reports: hierarchy.directReports,
            metadata: this.metadata(ctx),
        };
    }

    private async profileOf(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['email']);
        this.requireCapability(ctx, 'allowPeople', 'Address book lookups are turned off in OWA Widget MCP settings.');
        const email = optionalString(args, 'email', 256)?.trim();
        if (!email) throw new McpToolError('invalid_argument', 'email is required');
        const profile = await this.deps.profile(email, this.accountFor(ctx));
        if (!profile) return { in_directory: false, metadata: this.metadata(ctx) };
        return { ...profile, in_directory: true, metadata: this.metadata(ctx) };
    }

    private async createMeeting(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, [
            'title',
            'start',
            'end',
            'required',
            'optional',
            'location',
            'agenda',
            'is_all_day',
            'show_as',
        ]);
        this.requireCapability(ctx, 'allowCreate', 'Creating meetings is turned off in OWA Widget MCP settings.');
        const title = optionalString(args, 'title', 500)?.trim();
        if (!title) throw new McpToolError('invalid_argument', 'title is required');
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
        if (startMs <= now.getTime())
            throw new McpToolError('past_event', 'start is in the past');
        if (optionalBoolean(args, 'is_all_day') === true)
            throw new McpToolError('invalid_argument', 'All-day creation is not supported here');
        const required = normalizeEmails(stringList(args, 'required', 100));
        const optional = normalizeEmails(stringList(args, 'optional', 100)).filter(
            (email) => !required.includes(email),
        );
        const showAs = optionalString(args, 'show_as', 20);
        const input: CreateMeetingInput = {
            title,
            start: new Date(startMs).toISOString(),
            end: new Date(endMs).toISOString(),
            requiredAttendees: required,
            optionalAttendees: optional,
            location: optionalString(args, 'location', 500)?.trim() ?? '',
            body: optionalString(args, 'agenda', 20_000) ?? '',
            recurrence: { kind: 'none' },
            isAllDay: false,
            ...(showAs === 'free' || showAs === 'tentative' || showAs === 'busy' || showAs === 'oof'
                ? { showAs }
                : {}),
        };
        const result = await this.deps.createMeeting(input, this.accountFor(ctx));
        return {
            created: result.status === 'created',
            invited: required.length + optional.length,
            title,
            start: input.start,
            end: input.end,
            metadata: this.metadata(ctx),
        };
    }

    private async cancelMeeting(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, ['event_id']);
        this.requireCapability(ctx, 'allowCancel', 'Cancelling meetings is turned off in OWA Widget MCP settings.');
        const handle = optionalString(args, 'event_id', 200);
        if (!handle) throw new McpToolError('invalid_argument', 'event_id is required');
        const target = this.deps.findEvent(handle, ctx);
        if (!target) throw new McpToolError('not_found', 'Event not found; list events again.');
        const event = target.event;
        if (!event.isOrganizer)
            throw new McpToolError('not_supported', 'Only meetings you organize can be cancelled here.');
        if (Date.parse(event.end) <= now.getTime())
            throw new McpToolError('past_event', 'This meeting is already over.');
        const result = await this.deps.cancelMeeting(target);
        return {
            removed: result.status !== 'cancelled',
            title: titleFor(event, ctx),
            start: event.start,
            end: event.end,
            metadata: this.metadata(ctx),
        };
    }

    private async respondToMeeting(args: Record<string, unknown>, ctx: ToolContext, now: Date) {
        checkKeys(args, ['event_id', 'action', 'comment']);
        this.requireCapability(ctx, 'allowRespond', 'Answering invitations is turned off in OWA Widget MCP settings.');
        const handle = optionalString(args, 'event_id', 200);
        const actionRaw = optionalString(args, 'action', 20);
        if (!handle || !actionRaw)
            throw new McpToolError('invalid_argument', 'event_id and action are required');
        const action = (
            { accept: 'accept', tentative: 'tentative', decline: 'decline' } as const
        )[actionRaw as 'accept' | 'tentative' | 'decline'];
        if (!action)
            throw new McpToolError('invalid_argument', 'action must be accept, tentative or decline');
        const comment = optionalString(args, 'comment', 2000);
        const lookup = this.deps.findEvent(handle, ctx);
        if (!lookup) throw new McpToolError('not_found', 'Event not found; list events again.');
        const event = lookup.event;
        if (event.isOrganizer)
            throw new McpToolError('not_supported', 'Meetings you organize are not invitations.');
        if (event.isCancelled) throw new McpToolError('past_event', 'This meeting is cancelled.');
        if (Date.parse(event.end) <= now.getTime())
            throw new McpToolError('past_event', 'This meeting is already over.');
        const target = (
            { accept: 'accepted', tentative: 'tentative', decline: 'declined' } as const
        )[action];
        if (event.responseType === target && !comment?.trim()) {
            return {
                responded: false,
                unchanged: true,
                my_response: target,
                metadata: this.metadata(ctx),
            };
        }
        await this.deps.respond(lookup, action, comment);
        return {
            responded: true,
            my_response: target,
            comment_sent: !!comment?.trim(),
            title: titleFor(event, ctx),
            start: event.start,
            end: event.end,
            metadata: this.metadata(ctx),
        };
    }
}

function normalizeEmails(list: string[]): string[] {
    const out: string[] = [];
    for (const item of list) {
        const email = item.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            throw new McpToolError('invalid_argument', 'Invalid attendee address');
        if (!out.includes(email)) out.push(email);
    }
    return out;
}

function round(value: number, digits: number): number {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}

export interface SlotResult {
    start: string;
    end: string;
}

/** First free slots from the merged free/busy digits of the availability answer (Mon-Fri, 09:00-18:00). */
export function findFreeSlots(
    result: AvailabilityResult,
    windowStart: number,
    windowEnd: number,
    durationMinutes: number,
    limit = 20,
): SlotResult[] {
    const slotMs = result.slotMinutes * 60_000;
    const start = Date.parse(result.start);
    const end = Date.parse(result.end);
    const count = Math.ceil((end - start) / slotMs);
    const need = Math.ceil(durationMinutes / result.slotMinutes);
    const busy = new Uint8Array(count);
    for (const person of [result.self, ...result.people]) {
        if (!person) continue;
        for (let i = 0; i < count && i < person.digits.length; i++) {
            if (person.digits[i] !== '0') busy[i] = 1;
        }
    }
    const slots: SlotResult[] = [];
    for (let i = 0; i + need <= count && slots.length < limit; i++) {
        const s = start + i * slotMs;
        const e = s + durationMinutes * 60_000;
        if (s < windowStart || e > windowEnd || !inBusinessHours(s)) continue;
        let ok = true;
        for (let k = 0; k < need; k++) if (busy[i + k]) ok = false;
        if (!ok) continue;
        slots.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString() });
    }
    return slots;
}

function inBusinessHours(ms: number): boolean {
    const date = new Date(ms);
    const weekday = date.getDay();
    if (weekday === 0 || weekday === 6) return false;
    const minutes = date.getHours() * 60 + date.getMinutes();
    return minutes >= 9 * 60 && minutes < 18 * 60;
}
