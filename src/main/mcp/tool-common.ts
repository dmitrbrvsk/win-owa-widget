// Shared helpers for the calendar MCP tools: permission and visibility checks stay in one place.
import { isEmail, normalizeEmail } from '../../shared/email';
import { type McpAccess } from '../../shared/mcp';
import { McpToolError } from '../../shared/mcp-errors';
import { oneLine } from '../../shared/text';
import { type CalendarEvent } from '../../shared/types';

import {
    type CatalogEntry,
    catalogEntry,
    catalogMetadata,
    catalogTitle,
    type McpCalendarView,
} from './catalog-projection';
import { type ToolContext } from './toolbox';

export function strictEmail(raw: string | undefined): string | undefined {
    if (raw === undefined) return undefined;
    if (!isEmail(raw)) throw new McpToolError('invalid_argument', 'email must be a valid address');
    return normalizeEmail(raw);
}

export function titlesAllowed(access: McpAccess, view: McpCalendarView): boolean {
    return access.allowTitles === true && !view.privacyMode;
}

export function titleVisible(event: CalendarEvent, ctx: ToolContext): boolean {
    const access = ctx.accessFor(event.accountId);
    if (!titlesAllowed(access, ctx.view)) return false;
    if (ctx.view.titleAccounts && event.accountId && !ctx.view.titleAccounts.has(event.accountId))
        return false;
    return true;
}

export function displayedTitle(event: CalendarEvent, ctx: ToolContext): string | undefined {
    return titleVisible(event, ctx) ? catalogTitle(event) : undefined;
}

/** Attendees, descriptions, locations and organizer: only with details allowed and privacy off. */
export function detailsVisible(event: CalendarEvent, ctx: ToolContext): boolean {
    return !ctx.view.privacyMode && ctx.accessFor(event.accountId).allowDetails === true;
}

/** Fields a query may match and that the caller is allowed to see; never raw hidden text. */
export function visibleText(event: CalendarEvent, ctx: ToolContext): string {
    const parts: string[] = [];
    const title = displayedTitle(event, ctx);
    if (title) parts.push(title);
    if (detailsVisible(event, ctx)) {
        if (event.location) parts.push(oneLine(event.location, 300));
        if (event.organizer) parts.push(oneLine(event.organizer, 120));
    }
    return parts.join(' ').toLowerCase();
}

export function matchesWords(text: string, query: string): boolean {
    if (!text) return false;
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length > 0 && words.every((word) => text.includes(word));
}

export function toolMetadata(ctx: ToolContext) {
    return catalogMetadata(ctx.view, titlesAllowed(ctx.access, ctx.view));
}

export function requireCapability(
    ctx: ToolContext,
    capability: keyof McpAccess,
    message: string,
    accountId?: string,
): void {
    if (ctx.accessFor(accountId)[capability] !== true)
        throw new McpToolError('setting_disabled', message);
}

export function checkCalendarPrivacy(view: McpCalendarView) {
    if (view.privacyMode)
        throw new McpToolError('unavailable', 'Meeting text is hidden in privacy mode.');
}

export function loadedEvent(ctx: ToolContext, id: string) {
    const raw = ctx.ids.rawIdOf(id);
    if (!raw) return;
    const event = ctx.view.events.find((e) => e.id === raw);
    const allowed = ctx.view.allowedAccounts;
    if (allowed && (!event?.accountId || !allowed.has(event.accountId))) return;
    return event;
}

export function catalogEntries(ctx: ToolContext): CatalogEntry[] {
    const out: CatalogEntry[] = [];
    for (const event of ctx.view.events) {
        const entry = catalogEntry(event);
        if (entry) out.push(entry);
    }
    return out;
}

/**
 * Picks the account a tool acts for. In a multi-account setup it must be allowed and carry the
 * capability; in a single-account setup the account id is not part of the permission. Without a
 * request, reads use the primary account and creating a meeting asks for a choice.
 */
export function chooseAccount(
    ctx: ToolContext,
    capability: keyof McpAccess,
    deniedMessage: string,
    requested?: string,
): string | undefined {
    const allowed = ctx.view.allowedAccounts;
    if (!allowed) {
        requireCapability(ctx, capability, deniedMessage, requested);
        return requested ?? ctx.view.events[0]?.accountId;
    }
    if (requested && !allowed.has(requested))
        throw new McpToolError('not_found', 'Account not available.');
    const choices = (requested ? [requested] : [...allowed]).filter(
        (id) => ctx.accessFor(id)[capability] === true,
    );
    if (!choices.length) throw new McpToolError('setting_disabled', deniedMessage);
    const primary = ctx.view.primaryAccountId;
    const directory = capability === 'allowPeople' || capability === 'allowAvailability';
    if (!requested && directory && primary && choices.includes(primary)) return primary;
    // Never send a query to a secondary directory without an explicit choice.
    if ((!requested && directory) || (capability === 'allowCreate' && choices.length > 1))
        throw new McpToolError(
            'invalid_argument',
            'Select account_id from get_status.calendar_accounts.',
        );
    return primary && choices.includes(primary) ? primary : choices[0];
}

/** Filters out a requested account that is not in the allowed set for scoped views. */
export function selectAccount(ctx: ToolContext, requested?: string): string | undefined {
    if (!requested) return undefined;
    const allowed = ctx.view.allowedAccounts;
    if (allowed && !allowed.has(requested))
        throw new McpToolError('not_found', 'Account not available.');
    return requested;
}
