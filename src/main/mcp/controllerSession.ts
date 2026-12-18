// One authorized MCP session: owns the opaque ids, the change feed, the toolbox and the bridge.
import { type McpAccess } from '../../shared/mcp';
import { McpToolError, toolErrorPayload } from '../../shared/mcpErrors';

import { type ReadBridge, startReadBridge } from './bridge';
import { type McpCalendarView, McpCatalog } from './catalog';
import { ChangeFeed } from './changeFeed';
import { OpaqueIds } from './opaqueIds';
import { type Toolbox, type ToolContext } from './toolbox';

const LEGACY_TOOLS = new Set(['get_status', 'list_meetings', 'get_meeting', 'search_meetings']);

export interface SessionOptions {
    view: () => McpCalendarView;
    access: () => McpAccess;
    accessFor: (accountId: string | undefined) => McpAccess;
    isActive: () => boolean;
    getTools?: (context: ToolContext) => Toolbox | Promise<Toolbox>;
}

export class McpSession {
    private readonly feed = new ChangeFeed();
    private readonly ids = new OpaqueIds((rawId, id) => this.feed.rememberId(rawId, id));
    private readonly catalog = new McpCatalog(this.ids);
    private toolbox?: Toolbox;
    private feedAccount = '';
    private feedRevision = -1;

    constructor(private readonly options: SessionOptions) {}

    async open(): Promise<ReadBridge> {
        const { getTools } = this.options;
        this.toolbox = getTools ? await getTools(this.context(this.options.view())) : undefined;
        return startReadBridge((tool, args) => this.call(tool, args));
    }

    private assertActive(): void {
        if (!this.options.isActive()) throw new Error('MCP access revoked');
    }

    private context(view: McpCalendarView): ToolContext {
        return {
            view,
            access: this.options.access(),
            ids: this.ids,
            feed: this.feed,
            accessFor: (accountId) => this.options.accessFor(accountId),
            assertActive: () => this.assertActive(),
        };
    }

    private async call(tool: string, args: unknown): Promise<Record<string, unknown>> {
        this.assertActive();
        if (!this.options.access().enabled) throw new Error('MCP access disabled');
        // A fresh snapshot each call: account switches, privacy mode and sync are seen immediately.
        const view = this.options.view();
        if (this.feedAccount !== view.account || this.feedRevision !== view.revision) {
            this.feedAccount = view.account;
            this.feedRevision = view.revision;
            this.feed.reset();
        }
        this.ids.reconcile(view.account, view.revision, new Set(view.events.map((e) => e.id)));
        this.feed.observe(view.events);
        if (LEGACY_TOOLS.has(tool))
            return this.catalog.read(tool, args, view, this.options.access());
        if (!this.toolbox) throw new Error('Invalid MCP operation');
        try {
            const handled = await this.toolbox.handle(tool, args, this.context(view));
            if (handled !== undefined) return handled;
            throw new Error('Invalid MCP operation');
        } catch (error) {
            // A tool failure becomes a safe coded payload for the client; anything else stays hidden.
            if (error instanceof McpToolError) return toolErrorPayload(error);
            throw error;
        }
    }
}
