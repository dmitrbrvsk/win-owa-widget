// Dispatcher for the mail MCP tools: read tools plus actions.
import { MailHandles } from './mailHandles';
import { type MailToolDeps } from './mailToolTypes';
import { type Toolbox, type ToolContext } from './toolbox';
import { MailActionTools } from './toolsMailActions';
import { MailReadTools } from './toolsMailRead';

export class MailTools implements Toolbox {
    private readonly handles = new MailHandles();
    private readonly read: MailReadTools;
    private readonly actions: MailActionTools;

    constructor(deps: MailToolDeps) {
        this.read = new MailReadTools(deps, this.handles);
        this.actions = new MailActionTools(deps, this.handles);
    }

    async handle(
        tool: string,
        raw: unknown,
        ctx: ToolContext,
    ): Promise<Record<string, unknown> | undefined> {
        const args = (raw ?? {}) as Record<string, unknown>;
        switch (tool) {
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
                return this.actions.getAttachment(args, ctx);
            default:
                return undefined;
        }
    }
}

export type { MailToolDeps };
