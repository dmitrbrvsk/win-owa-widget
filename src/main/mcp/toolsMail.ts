import { WorkReports } from './workReports';
import { OutboxTools } from './toolsOutbox';
import { workflowInput } from '../../shared/mcpWorkflows';
// Dispatcher for the mail MCP tools: read tools plus actions.
import { argumentRecord } from '../../shared/mcpArgs';

import { mailMetadata, routeMail } from './mailAccounts';
import { MailDownloads } from './mailDownloads';
import { mailToolError } from './mailErrors';
import { MailHandles } from './mailHandles';
import { type MailToolDeps } from './mailToolTypes';
import { type Toolbox, type ToolContext } from './toolbox';
import { MailActionTools } from './toolsMailActions';
import { MailReadTools } from './toolsMailRead';
import { WorkdayMail } from './toolsMailWorkday';

export class MailTools implements Toolbox {
    private readonly reports: WorkReports;
    private readonly workday: WorkdayMail;
    private readonly handles: MailHandles;
    private readonly downloads: MailDownloads;
    private readonly read: MailReadTools;
    private readonly outbox: OutboxTools;
    private readonly actions: MailActionTools;

    constructor(deps: MailToolDeps) {
        this.handles = new MailHandles(deps.endSearch);
        this.downloads = new MailDownloads(deps, this.handles);
        this.reports = new WorkReports(deps, this.handles);
        this.workday = new WorkdayMail(deps, this.handles);
        this.read = new MailReadTools(deps, this.handles);
        this.outbox = new OutboxTools(deps, this.handles);
        this.actions = new MailActionTools(deps, this.handles);
    }

    close() {
        this.handles.close();
        this.downloads.close();
    }

    async handle(
        tool: string,
        raw: unknown,
        ctx: ToolContext,
    ): Promise<Record<string, unknown> | undefined> {
        const input = argumentRecord(raw ?? {});
        const id = routeMail(tool, input, ctx, this.handles);
        const args = id ? { ...input, account_id: id } : input;
        try {
            if (tool === 'prepare_meeting') return await this.workday.prepare(args, ctx);
            const result = await this.dispatch(tool, args, ctx);
            return result && { ...result, ...mailMetadata(ctx, id) };
        } catch (error) {
            throw mailToolError(error);
        }
    }

    private async dispatch(
        tool: string,
        args: Record<string, unknown>,
        ctx: ToolContext,
    ): Promise<Record<string, unknown> | undefined> {
        switch (tool) {
            case 'get_weekly_review':
                return this.reports.weekly(args, ctx, this.workday);
            case 'catch_up':
                return this.reports.catchUp(args, ctx);
            case 'find_unanswered_requests':
                return this.workday.unanswered(args, ctx);
            case 'find_commitments':
                return this.workday.commitments(args, ctx);
            case 'list_mail_folders':
                return this.read.listFolders(args, ctx);
            case 'list_mail':
                return this.read.listMail(args, ctx);
            case 'get_mail_thread':
                return this.read.getThread(args, ctx);
            case 'get_mail_message':
                return this.read.getMessage(args, ctx);
            case 'search_mail':
                return this.read.searchMail(args, ctx);
            case 'get_mail_digest':
                return this.read.digest(args, ctx);
            case 'set_mail_read':
                return this.actions.setRead(args, ctx);
            case 'set_mail_flag':
                return this.actions.setFlag(args, ctx);
            case 'move_mail':
                return this.actions.moveMail(args, ctx);
            case 'create_meeting_from_mail':
                return this.workday.invite(args, ctx);
            case 'get_outbox':
                return this.outbox.list(args, ctx);
            case 'cancel_scheduled_mail':
                return this.outbox.cancel(args, ctx);
            case 'schedule_mail':
                return this.outbox.schedule(args, ctx);
            case 'save_mail_draft': {
                const draft = workflowInput('save_mail_draft', args);
                return this.actions.prepareMail({ ...draft, kind: draft.kind ?? 'new' }, ctx, true);
            }
            case 'prepare_mail':
                return this.actions.prepareMail(args, ctx);
            case 'get_mail_attachment':
                return this.downloads.getAttachment(args, ctx);
            default:
                return undefined;
        }
    }
}

export type { MailToolDeps };
