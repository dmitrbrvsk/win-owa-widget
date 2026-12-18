// Builds the calendar view an MCP call may see: scoped by allowed accounts and their grants.
import { type McpAccess } from '../../shared/mcp';
import { type SyncState } from '../../shared/types';

import { accountBinding } from './accessStore';
import { type McpCalendarView } from './catalogProjection';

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
    const merged: McpAccess = { enabled: scopes.size > 0, allowTitles: false };
    for (const access of scopes.values()) {
        if (access.allowTitles) merged.allowTitles = true;
        merged.allowDetails = (merged.allowDetails ?? false) || access.allowDetails === true;
        merged.allowPeople = (merged.allowPeople ?? false) || access.allowPeople === true;
        merged.allowAvailability =
            (merged.allowAvailability ?? false) || access.allowAvailability === true;
        merged.allowCreate = (merged.allowCreate ?? false) || access.allowCreate === true;
        merged.allowCancel = (merged.allowCancel ?? false) || access.allowCancel === true;
        merged.allowRespond = (merged.allowRespond ?? false) || access.allowRespond === true;
    }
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
