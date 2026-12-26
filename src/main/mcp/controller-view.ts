// Builds the calendar view an MCP call may see: scoped by allowed accounts and their grants.
import { MCP_CAPABILITIES, type McpAccess, NO_MCP_CAPABILITIES } from '../../shared/mcp';
import { type SyncState } from '../../shared/types';

import { accountBinding } from './access-store';
import { type McpCalendarView } from './catalog-projection';

export interface McpSource {
    id: string;
    owner: string;
    label: string;
    revision: number;
    sync: SyncState;
}

export function sourceBinding(source: McpSource) {
    return accountBinding(JSON.stringify([source.id, source.owner]), false);
}

/** One permission per account for a multi-account setup, merged for the dashboard. */
export function mergeScopes(scopes: ReadonlyMap<string, McpAccess>): McpAccess {
    const merged: McpAccess = {
        enabled: scopes.size > 0,
        allowTitles: false,
        ...NO_MCP_CAPABILITIES,
    };
    const grants = Array.from(scopes.values());
    for (const name of MCP_CAPABILITIES)
        if (name !== 'allowTitles') merged[name] = grants.some((access) => access[name] === true);
    merged.allowTitles = grants.some((access) => access.allowTitles === true);
    return merged;
}

function scopedSync(allowed: readonly McpSource[]): SyncState {
    const error = allowed.find((source) => source.sync.phase === 'error');
    const last = allowed
        .map(({ sync }) => sync.lastSuccess)
        .filter((value): value is string => typeof value === 'string' && value.length > 0);
    let phase: SyncState['phase'] = 'idle';
    if (error) phase = 'error';
    else if (allowed.some(({ sync }) => sync.phase === 'syncing')) phase = 'syncing';
    else if (allowed.length && allowed.every(({ sync }) => sync.phase === 'ok')) phase = 'ok';
    return {
        phase,
        lastSuccess:
            last.length === allowed.length
                ? last.toSorted((a, b) => a.localeCompare(b))[0]
                : undefined,
        errorKind: error?.sync.errorKind,
    };
}

/** Restricts the view to accounts with a stored grant and attaches per-account titles. */
export function scopedView(
    view: McpCalendarView,
    sources: readonly McpSource[],
    scopes: ReadonlyMap<string, McpAccess>,
): McpCalendarView {
    const allowed = sources.filter((source) => scopes.has(sourceBinding(source)));
    const ids = new Set(allowed.map((entry) => entry.id));
    const titleAccounts = new Set(
        allowed
            .filter((source) => scopes.get(sourceBinding(source))?.allowTitles)
            .map((entry) => entry.id),
    );
    return {
        ...view,
        events: view.events.filter((event) => event.accountId && ids.has(event.accountId)),
        titleAccounts,
        allowedAccounts: ids,
        sync: scopedSync(allowed),
    };
}
