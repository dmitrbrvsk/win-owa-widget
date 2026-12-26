import { checkKeys, optionalInt, optionalString } from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';

import { type MailHandles } from './mail-handles';
import { type MailToolDeps } from './mail-tool-types';
import { chooseAccount } from './tool-common';
import { type ToolContext } from './toolbox';

/** A multiple of three so base64 parts concatenate without padding. */
const ATTACHMENT_PIECE = 150_000;

export class MailDownloads {
    // At most two unfinished files (50 MiB total). Share concurrent reads of a file.
    private readonly pending = new Map<string, Promise<Buffer>>();
    constructor(
        private readonly deps: MailToolDeps,
        private readonly handles: MailHandles,
    ) {}

    private load(handle: string, id: string, accountId?: string) {
        const cached = this.pending.get(handle);
        if (cached) return cached;
        if (this.pending.size >= 2) this.pending.delete(this.pending.keys().next().value!);
        const download = this.deps.attachment(id, accountId);
        this.pending.set(handle, download);
        void download.catch(() => {
            if (this.pending.get(handle) === download) this.pending.delete(handle);
        });
        return download;
    }

    close() {
        this.pending.clear();
    }

    async getAttachment(args: Record<string, unknown>, ctx: ToolContext) {
        checkKeys(args, ['attachment_id', 'offset', 'account_id']);
        const accountId = chooseAccount(
            ctx,
            'allowMailAttachments',
            'Downloading attachments is turned off in OWA Widget MCP settings.',
            optionalString(args, 'account_id', 100),
        );
        const handle = optionalString(args, 'attachment_id', 400) ?? '';
        const id = this.handles.get(accountId, 'attachment', handle);
        const offset = optionalInt(args, 'offset', 0, Number.MAX_SAFE_INTEGER) ?? 0;
        const data = await this.load(handle, id, accountId);
        ctx.assertActive();
        if (offset > data.length || (offset > 0 && offset === data.length))
            throw new McpToolError('invalid_argument', 'Invalid attachment offset.');
        const piece = data.subarray(offset, offset + ATTACHMENT_PIECE);
        const next = offset + piece.length;
        const truncated = next < data.length;
        if (!truncated) this.pending.delete(handle);
        return {
            attachment_id: handle,
            size: data.length,
            offset,
            content_base64: piece.toString('base64'),
            truncated,
            ...(truncated ? { next_offset: next } : {}),
        };
    }
}
