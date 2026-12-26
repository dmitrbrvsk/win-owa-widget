import { type McpAccess } from '../../shared/mcp';

import { type McpCalendarView } from './catalog-projection';
import { type ChangeFeed } from './change-feed';
import { type OpaqueIds } from './opaque-ids';

export interface ToolContext {
    view: McpCalendarView;
    access: McpAccess;
    ids: OpaqueIds;
    mailAccounts?: Map<string, string>;
    feed: ChangeFeed;
    /** Effective permission for one account; falls back to `access` for a single-account setup. */
    accessFor(accountId: string | undefined): McpAccess;
    /** Throws when the session that authorized this call was revoked or rotated. */
    assertActive(): void;
    onApproved?(): void;
}

/** Handles the tools beyond the original four read-only ones. */
export interface Toolbox {
    close?(): void;
    handle(
        tool: string,
        args: unknown,
        ctx: ToolContext,
    ): Promise<Record<string, unknown> | undefined>;
}
