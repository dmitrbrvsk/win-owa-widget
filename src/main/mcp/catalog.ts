// Reads a snapshot only: no Exchange client, network access or calendar write operations.
import { type McpAccess, NO_MCP_CAPABILITIES } from '../../shared/mcp';

import { type CatalogRequest, catalogRequest } from './catalog-arguments';
import {
    type CatalogEntry,
    catalogEntry,
    catalogMetadata,
    catalogTitle,
    type McpCalendarView,
    type McpPayload,
    projectMeeting,
} from './catalog-projection';
import { OpaqueIds } from './opaque-ids';

export { type McpCalendarView, type McpPayload } from './catalog-projection';

const DISABLED: McpAccess = { enabled: false, allowTitles: false, ...NO_MCP_CAPABILITIES };
type ListRequest = Extract<CatalogRequest, { period: unknown }>;

export class McpCatalog {
    constructor(private readonly ids: OpaqueIds = new OpaqueIds()) {}

    clear(): void {
        this.ids.clear();
    }

    read(
        tool: string,
        args: unknown,
        view: McpCalendarView,
        access: McpAccess = DISABLED,
    ): McpPayload {
        if (access.enabled !== true) {
            this.ids.clear();
            throw new Error('MCP access is disabled');
        }
        const titles = access.allowTitles === true && !view.privacyMode;
        const canReadTitle = (event: CatalogEntry['event']) =>
            titles &&
            (!view.titleAccounts || (!!event.accountId && view.titleAccounts.has(event.accountId)));
        this.ids.reconcile(view.account, view.revision, new Set(view.events.map((e) => e.id)));
        const request = catalogRequest(tool, args, titles);
        const metadata = catalogMetadata(view, titles);
        switch (request.tool) {
            case 'get_status':
                return { metadata, loadedMeetings: view.events.length };
            case 'get_meeting':
                return { metadata, meeting: this.meeting(request.id, view, canReadTitle) };
            default:
                return { metadata, ...this.list(request, view, canReadTitle) };
        }
    }

    private opaqueId(rawId: string): string {
        return this.ids.idFor(rawId);
    }

    private meeting(
        id: string,
        view: McpCalendarView,
        canReadTitle: (event: CatalogEntry['event']) => boolean,
    ): McpPayload {
        const rawId = this.ids.rawIdOf(id);
        const event =
            rawId === undefined ? undefined : view.events.find((item) => item.id === rawId);
        const entry = event ? catalogEntry(event) : null;
        if (!entry) throw new Error('Meeting unavailable; list meetings again');
        return projectMeeting(entry, id, canReadTitle(entry.event));
    }

    private list(
        request: ListRequest,
        view: McpCalendarView,
        canReadTitle: (event: CatalogEntry['event']) => boolean,
    ): McpPayload {
        const matches: CatalogEntry[] = [];
        for (const event of view.events) {
            const entry = catalogEntry(event);
            if (!entry || entry.start >= request.period.to || entry.end <= request.period.from)
                continue;
            // Search only the subject that can be returned, never hidden or truncated text.
            if (
                request.query &&
                (!canReadTitle(event) || !catalogTitle(event).toLowerCase().includes(request.query))
            )
                continue;
            matches.push(entry);
        }
        matches.sort((a, b) => a.start - b.start || a.end - b.end);
        return {
            requestedPeriod: { start: request.period.start, end: request.period.end },
            meetings: matches
                .slice(0, request.limit)
                .map((entry) =>
                    projectMeeting(entry, this.opaqueId(entry.event.id), canReadTitle(entry.event)),
                ),
            hasMore: matches.length > request.limit,
        };
    }
}
