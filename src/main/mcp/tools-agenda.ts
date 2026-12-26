// Read-only agenda tools: changes, current/next, list, match and statistics.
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
import { type CalendarEvent } from '../../shared/types';
import { parseIsoInstant } from '../../shared/validate';

import { type CatalogEntry, catalogEntry } from './catalog-projection';
import {
    catalogEntries,
    detailsVisible,
    displayedTitle,
    matchesWords,
    selectAccount,
    toolMetadata,
    visibleText,
} from './tool-common';
import { type NewToolDeps } from './tool-types';
import { type ToolContext } from './toolbox';

export function getChanges(args: Record<string, unknown>, ctx: ToolContext) {
    checkKeys(args, ['since_cursor', 'limit']);
    const since = optionalString(args, 'since_cursor', 100);
    const limit = optionalInt(args, 'limit', 1, 200) ?? 50;
    const result = ctx.feed.read(since, limit);
    return {
        ...result,
        changes: result.changes.map((change) => {
            const event = change.event ?? change.was;
            const eventId =
                change.type === 'event_removed'
                    ? (ctx.feed.publicIdOf(change.eventId) ?? ctx.ids.idFor(change.eventId))
                    : ctx.ids.idFor(change.eventId);
            return {
                seq: change.seq,
                at: change.at,
                type: change.type,
                event_id: eventId,
                ...(event && change.type !== 'event_removed'
                    ? {
                          title: displayedTitle(event, ctx),
                          start: event.start,
                          end: event.end,
                      }
                    : {}),
                changed: change.changed,
            };
        }),
        metadata: toolMetadata(ctx),
    };
}

function projectMeetingFor(event: CalendarEvent, ctx: ToolContext, deps: NewToolDeps) {
    return deps.project(event, ctx.ids.idFor(event.id), ctx);
}

export function currentAndNext(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    checkKeys(args, ['account_id']);
    const requested = selectAccount(ctx, optionalString(args, 'account_id', 100));
    const now = deps.now().getTime();
    const entries = catalogEntries(ctx)
        .filter((e) => !requested || e.event.accountId === requested)
        .filter((e) => e.event.responseType !== 'declined' && !e.event.isCancelled);
    const current = entries
        .filter((e) => e.start <= now && e.end > now && !e.event.isAllDay)
        .map((e) => projectMeetingFor(e.event, ctx, deps));
    const upcoming = entries
        .filter((e) => e.start > now)
        .toSorted((a, b) => a.start - b.start || a.end - b.end);
    const nextStart = upcoming[0]?.start;
    const next = upcoming
        .filter((e) => nextStart !== undefined && e.start <= nextStart + 5 * 60_000)
        .map((e) => projectMeetingFor(e.event, ctx, deps));
    const clock = new Date(now);
    const dayStart = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate()).getTime();
    const dayEnd = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() + 1).getTime();
    const allDay = entries
        .filter((e) => e.event.isAllDay && e.start < dayEnd && e.end > dayStart)
        .map((e) => projectMeetingFor(e.event, ctx, deps));
    let freeUntil: string | null = null;
    if (!current.length) {
        const nextTimed = upcoming.find((e) => !e.event.isAllDay);
        if (nextTimed) freeUntil = new Date(nextTimed.start).toISOString();
    }
    return {
        now: new Date(now).toISOString(),
        current,
        next,
        all_day: allDay,
        free_until: freeUntil,
        metadata: toolMetadata(ctx),
    };
}

const LIST_KEYS = [
    'from',
    'to',
    'account_id',
    'query',
    'response',
    'include_cancelled',
    'include_all_day',
    'limit',
];

function eventInList(
    event: CalendarEvent,
    filter: {
        requested?: string;
        includeCancelled: boolean;
        includeAllDay: boolean;
        response: ReadonlySet<string>;
        from: number;
        to: number;
        query?: string;
        ctx: ToolContext;
    },
): boolean {
    if (filter.requested && event.accountId !== filter.requested) return false;
    if (!filter.includeCancelled && event.isCancelled) return false;
    if (!filter.includeAllDay && event.isAllDay) return false;
    if (filter.response.size && !filter.response.has(event.responseType)) return false;
    const entry = catalogEntry(event);
    if (!entry || entry.end <= filter.from || entry.start >= filter.to) return false;
    if (filter.query && !matchesWords(visibleText(event, filter.ctx), filter.query)) return false;
    return true;
}

export function listEvents(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    checkKeys(args, LIST_KEYS);
    const clock = deps.now();
    const period = periodRange(args, {
        from: new Date(clock.getFullYear(), clock.getMonth(), clock.getDate()).getTime(),
        to: new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() + 1).getTime(),
    });
    const filter = {
        requested: selectAccount(ctx, optionalString(args, 'account_id', 100)),
        query: optionalString(args, 'query', 200),
        response: new Set(stringList(args, 'response', 10)),
        includeCancelled: optionalBoolean(args, 'include_cancelled') ?? false,
        includeAllDay: optionalBoolean(args, 'include_all_day') ?? true,
        from: period.from,
        to: period.to,
        ctx,
    };
    const limit = optionalInt(args, 'limit', 1, 300) ?? 100;
    const matches = ctx.view.events
        .filter((event) => eventInList(event, filter))
        .toSorted((a, b) => a.start.localeCompare(b.start));
    return {
        range: { start: period.start, end: period.end },
        total: matches.length,
        truncated: matches.length > limit,
        meetings: matches.slice(0, limit).map((e) => projectMeetingFor(e, ctx, deps)),
        metadata: toolMetadata(ctx),
    };
}

interface MatchCandidate {
    entry: CatalogEntry;
    overlap: number;
    startOffset: number;
    score: number;
}

function scoreCandidate(
    entry: CatalogEntry,
    window: { startMs: number; endMs: number },
    hint: string | undefined,
    participants: string[],
    ctx: ToolContext,
): MatchCandidate {
    const startOffset = (entry.start - window.startMs) / 60_000;
    const overlap = Math.max(
        0,
        Math.min(entry.end, window.endMs) - Math.max(entry.start, window.startMs),
    );
    let score = overlap / (window.endMs - window.startMs || 1);
    score += Math.max(0, 1 - Math.abs(startOffset) / 60) * 0.3;
    const title = displayedTitle(entry.event, ctx);
    if (hint && title?.toLowerCase().includes(hint.toLowerCase())) score += 0.2;
    if (participants.length && detailsVisible(entry.event, ctx)) {
        const organizer = entry.event.organizer ? oneLine(entry.event.organizer, 120) : '';
        const hay = `${organizer} ${title ?? ''}`.toLowerCase();
        const matched = participants.filter((p) => hay.includes(p.toLowerCase()));
        score += (matched.length / participants.length) * 0.3;
    }
    return { entry, overlap, startOffset, score };
}

function matchWindow(args: Record<string, unknown>): { startMs: number; endMs: number } {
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
    return { startMs, endMs };
}

function confidenceOf(top: readonly MatchCandidate[]): 'none' | 'high' | 'medium' | 'low' {
    if (!top.length) return 'none';
    if (top[0].score >= 0.75) return 'high';
    return top[0].score >= 0.45 ? 'medium' : 'low';
}

export function matchEvent(args: Record<string, unknown>, ctx: ToolContext, deps: NewToolDeps) {
    checkKeys(args, ['start', 'end', 'duration_minutes', 'title_hint', 'participants', 'limit']);
    const window = matchWindow(args);
    const hint = optionalString(args, 'title_hint', 200);
    const participants = stringList(args, 'participants', 20);
    const limit = optionalInt(args, 'limit', 1, 10) ?? 3;
    const slack = 2 * 3_600_000;
    const candidates = catalogEntries(ctx)
        .filter((e) => e.start < window.endMs + slack && e.end > window.startMs - slack)
        .map((entry) => scoreCandidate(entry, window, hint, participants, ctx))
        .filter(({ score }) => score > 0)
        .toSorted((a, b) => b.score - a.score || a.entry.start - b.entry.start);
    const top = candidates.slice(0, limit);
    const ambiguous = top.length > 1 && top[0].score - top[1].score < 0.05;
    return {
        interval: {
            start: new Date(window.startMs).toISOString(),
            end: new Date(window.endMs).toISOString(),
        },
        candidates: top.map(({ entry, overlap, startOffset, score }) => ({
            ...projectMeetingFor(entry.event, ctx, deps),
            score: Math.round(score * 100) / 100,
            overlap_minutes: Math.round(overlap / 60_000),
            start_offset_minutes: Math.round(startOffset),
        })),
        total_candidates: candidates.length,
        confidence: confidenceOf(top),
        ambiguous,
        now: deps.now().toISOString(),
        metadata: toolMetadata(ctx),
    };
}
