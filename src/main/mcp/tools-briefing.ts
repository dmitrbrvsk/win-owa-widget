import { isEffectivelyCancelled, organizedByMe } from '../../shared/events';
import { checkKeys, optionalInt, optionalString, periodRange } from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';
import { oneLine } from '../../shared/text';
import { OwaError } from '../owa/errors';

import { type CatalogEntry } from './catalog-projection';
import { mailToolError } from './mail-errors';
import {
    catalogEntries,
    checkCalendarPrivacy,
    detailsVisible,
    displayedTitle,
    titleVisible,
    toolMetadata,
} from './tool-common';
import { type NewToolDeps } from './tool-types';
import { type ToolContext } from './toolbox';

type Args = Record<string, unknown>;

function meetings(ctx: ToolContext) {
    return catalogEntries(ctx).filter(
        ({ event: e }) => e.responseType !== 'declined' && !isEffectivelyCancelled(e),
    );
}

function reference({ event, start, end }: CatalogEntry, ctx: ToolContext) {
    return {
        event_id: ctx.ids.idFor(event.id),
        title: displayedTitle(event, ctx),
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
        response: event.responseType,
    };
}

function prepare(entry: CatalogEntry, previousEnd: number, nextStart: number, ctx: ToolContext) {
    const { event, start, end } = entry;
    const suggestions: string[] = [];
    const details = detailsVisible(event, ctx);
    if (organizedByMe(event)) suggestions.push('prepare_agenda');
    else if (event.responseType === 'notResponded' || event.responseType === 'tentative')
        suggestions.push('confirm_attendance');
    if (previousEnd > start || nextStart < end) suggestions.push('resolve_overlap');
    else if (start - previousEnd < 10 * 60_000) suggestions.push('prepare_before_previous_meeting');
    if (details && !event.joinUrl && !event.location) suggestions.push('check_call_link');
    const priority = suggestions.length;
    if (!priority) suggestions.push('review_agenda');
    return {
        entry,
        priority,
        suggestions,
        ...(details && event.bodyPreview && { agenda_preview: oneLine(event.bodyPreview, 400) }),
    };
}

export function morningBriefing(args: Args, ctx: ToolContext, deps: NewToolDeps) {
    checkKeys(args, ['limit']);
    const limit = optionalInt(args, 'limit', 1, 50) ?? 20;
    const now = deps.now();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const day = meetings(ctx)
        .filter(
            (e) =>
                e.event.showAs !== 'free' &&
                !e.event.isAllDay &&
                e.end > now.getTime() &&
                e.start < tomorrow.getTime(),
        )
        .toSorted((a, b) => a.start - b.start);
    // The latest previous end also covers meetings nested in a longer call.
    let previousEnd = -Infinity;
    const ranked = day
        .map((entry, i) => {
            const task = prepare(entry, previousEnd, day[i + 1]?.start ?? Infinity, ctx);
            previousEnd = Math.max(previousEnd, entry.end);
            return task;
        })
        .toSorted((a, b) => b.priority - a.priority);
    return {
        as_of: now.toISOString(),
        until: tomorrow.toISOString(),
        meetings: ranked
            .slice(0, limit)
            .map(({ entry, ...task }) => ({ ...reference(entry, ctx), ...task })),
        total: day.length,
        truncated: day.length > limit,
        metadata: toolMetadata(ctx),
    };
}

function keywords(query: string) {
    const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    return [
        ...new Set(
            words.filter(
                (w) =>
                    (w.length >= 2 || /\d/.test(w)) &&
                    !['на', 'по', 'об', 'the', 'of', 'to'].includes(w),
            ),
        ),
    ];
}

function termIndex(lower: string, term: string) {
    if (!/^\d+$/.test(term)) return lower.indexOf(term);
    return lower.search(new RegExp(`(?<![0-9])${term}(?![0-9])`));
}

function evidence(text: string | undefined, words: string[], source: string) {
    if (!text) return;
    const visible = oneLine(text, text.length);
    const lower = visible.toLowerCase();
    const starts = words.map((w) => termIndex(lower, w));
    if (starts.some((index) => index < 0)) return;
    const spans = starts
        .map((start, i) => ({ start, end: start + words[i].length }))
        .toSorted((a, b) => a.start - b.start);
    const padding = Math.floor((500 - words.join(' … ').length) / (2 * words.length));
    const pieces: string[] = [];
    let begin = Math.max(0, spans[0].start - padding);
    let end = spans[0].end + padding;
    for (const span of spans.slice(1)) {
        if (span.start - padding > end) {
            pieces.push(visible.slice(begin, end));
            begin = span.start - padding;
        }
        end = Math.max(end, span.end + padding);
    }
    pieces.push(visible.slice(begin, end));
    return { source, snippet: pieces.join(' … '), matched_terms: words };
}

async function match(entry: CatalogEntry, words: string[], ctx: ToolContext, deps: NewToolDeps) {
    const { event } = entry;
    const title = displayedTitle(event, ctx);
    const hit = evidence(title, words, 'title');
    if (hit || !detailsVisible(event, ctx)) return hit;
    const missing = words.filter((w) => termIndex(title?.toLowerCase() ?? '', w) < 0);
    const preview = evidence(event.bodyPreview, missing, 'preview');
    if (preview) return preview;
    const target = deps.findEvent(ctx.ids.idFor(event.id), ctx);
    if (!target) return null;
    ctx.assertActive();
    const details = await deps.details(target).catch((error: unknown) => {
        if (
            error instanceof OwaError &&
            (error.status === 429 || error.status === 503 || error.retryAt !== undefined)
        )
            throw mailToolError(error);
    });
    ctx.assertActive();
    if (!details) return null;
    return evidence(details.bodyText, missing, 'description');
}

export async function searchMeetingContext(args: Args, ctx: ToolContext, deps: NewToolDeps) {
    checkKeys(args, ['query', 'from', 'to', 'offset', 'limit']);
    checkCalendarPrivacy(ctx.view);
    if (!ctx.access.allowTitles && !ctx.access.allowDetails)
        throw new McpToolError('setting_disabled', 'Enable titles or details.');
    const words = keywords(optionalString(args, 'query', 200) ?? '');
    if (!words.length) throw new McpToolError('invalid_argument', 'Provide topic keywords.');
    const now = deps.now().getTime();
    const { from, to, start, end } = periodRange(args, { from: now - 7 * 86_400_000, to: now });
    const offset = optionalInt(args, 'offset', 0, 100_000) ?? 0;
    const limit = optionalInt(args, 'limit', 1, 10) ?? 8;
    const candidates = meetings(ctx)
        .filter(
            (e) =>
                e.start < to &&
                e.end > from &&
                (titleVisible(e.event, ctx) || detailsVisible(e.event, ctx)),
        )
        .toSorted((a, b) => b.start - a.start);
    const page = candidates.slice(offset, offset + limit);
    const matches = [];
    let unavailable = 0;
    for (const entry of page) {
        // eslint-disable-next-line no-await-in-loop -- Keep detail requests sequential and bounded.
        const hit = await match(entry, words, ctx, deps);
        if (hit === null) unavailable += 1;
        if (hit) matches.push({ ...reference(entry, ctx), ...hit });
    }
    const next = offset + page.length;
    return {
        matches,
        start,
        end,
        checked: page.length,
        unavailable,
        ...(next < candidates.length && { next_offset: next }),
        metadata: toolMetadata(ctx),
    };
}
