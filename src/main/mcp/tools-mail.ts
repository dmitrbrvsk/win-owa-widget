// Dispatcher for the mail MCP tools: read tools plus actions.
import { argumentRecord } from '../../shared/mcp-args';

import { mailMetadata, routeMail } from './mail-accounts';
import { MailDownloads } from './mail-downloads';
import { mailToolError } from './mail-errors';
import { MailHandles } from './mail-handles';
import { type MailToolDeps } from './mail-tool-types';
import { type Toolbox, type ToolContext } from './toolbox';
import { MailActionTools } from './tools-mail-actions';
import { MailReadTools } from './tools-mail-read';
import { WorkdayMail } from './tools-mail-workday';

export class MailTools implements Toolbox {
    private readonly workday: WorkdayMail;
    private readonly handles: MailHandles;
    private readonly downloads: MailDownloads;
    private readonly read: MailReadTools;
    private readonly actions: MailActionTools;

    constructor(deps: MailToolDeps) {
        this.handles = new MailHandles(deps.endSearch);
        this.downloads = new MailDownloads(deps, this.handles);
        this.workday = new WorkdayMail(deps, this.handles);
        this.read = new MailReadTools(deps, this.handles);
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
